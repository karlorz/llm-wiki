import { existsSync, realpathSync } from "node:fs";
import { platform } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { ok, err, ExitCode, type Result } from "@skillwiki/shared";
import { git } from "../utils/git.js";
import { listReviewRequiredOps } from "../utils/operation-journal.js";
import {
  probeS3Reachability,
  resolveWikiS3Remote,
  REMOTE_PROBE_TIMEOUT_MS,
} from "../utils/remote-health.js";
import { countEventLedgerFiles, measureDirtyVolume } from "../utils/vault-write-gates.js";
import { inspectConfiguredFetchProjection } from "../utils/fetch-projection.js";
import {
  measureAuthoritativeLiveDrift,
  measureSnapshotFreshness,
  snapshotFreshnessThresholds,
  type SnapshotFreshnessRecord,
} from "../utils/live-drift.js";
import {
  runCopyStatus as runCopyStatusCore,
  type CopyStatus,
  type CopyStatusDeps,
  type LiveDriftReasonCode,
} from "../copy-status/copy-status.js";

export interface CopyStatusInput {
  vault: string;
  home: string;
  s3Ok?: boolean;
  s3Writable?: boolean;
  s3WritableError?: string;
  /** Test seam for deterministic freshness; production uses the clock. */
  nowMs?: number;
  /** Test seam for the snapshot cadence; production reads VS_SNAPSHOT_CADENCE_MINUTES. */
  cadenceMinutes?: number;
  deps?: CopyStatusDeps;
}

export type CopyStatusOutput = CopyStatus;

function comparablePath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function pathsAreNested(left: string, right: string): boolean {
  const rel = relative(comparablePath(left), comparablePath(right));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export function resolveSnapshotCadenceMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.VS_SNAPSHOT_CADENCE_MINUTES;
  if (raw === undefined) return 30;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

/** Platform log directory used by doctor; do not discover a repo-local log. */
function snapshotLogPath(home: string): string | undefined {
  if (!home) return undefined;
  const dir =
    platform() === "darwin"
      ? join(home, "Library", "Logs")
      : join(home, ".local", "state", "vault-sync", "log");
  return join(dir, "wiki-snapshot.log");
}

function unknownSnapshot(detail: string, cadenceMinutes: number): SnapshotFreshnessRecord {
  return {
    state: "unknown",
    ...snapshotFreshnessThresholds(cadenceMinutes),
    detail,
  };
}

export function defaultCopyStatusDeps(input: CopyStatusInput): CopyStatusDeps {
  const selection = inspectConfiguredFetchProjection(input.home);
  const sameAsLive = selection.path !== undefined && comparablePath(selection.path) === comparablePath(input.vault);
  const nestedWithLive = selection.path !== undefined
    && (pathsAreNested(selection.path, input.vault) || pathsAreNested(input.vault, selection.path));
  const configuredProjection = sameAsLive || nestedWithLive ? undefined : selection.path;
  const projectionProblem = selection.invalidDetail
    ?? (sameAsLive
      ? "configured fetch projection must be distinct from live vault"
      : nestedWithLive
        ? "configured fetch projection and live vault must not be nested"
        : undefined);
  let unmeasuredLiveDriftReason: LiveDriftReasonCode = "fetch_projection_not_configured";
  if (selection.invalidDetail) unmeasuredLiveDriftReason = "fetch_projection_invalid";
  else if (projectionProblem) unmeasuredLiveDriftReason = "fetch_projection_conflicts_with_live_vault";
  const gitVault = input.vault;
  const projectionWarning = selection.configured
    ? `configured fetch projection ignored for Git status; using live vault${projectionProblem ? ` (${projectionProblem})` : ""}`
    : undefined;
  const invalidProjectionDetail = projectionProblem ?? "configured fetch projection is not a git repository";
  const gitRootProblem = (): string | undefined => {
    if (!existsSync(join(gitVault, ".git"))) {
      return "vault is not a git repository";
    }
    return undefined;
  };
  return {
    probeLive() {
      if (input.s3Writable === false) {
        return {
          reachable: input.s3Ok,
          writable: false,
          detail: `MCP S3 write probe failed${input.s3WritableError ? ` (${input.s3WritableError})` : ""}`,
        };
      }
      if (input.s3Ok === true && input.s3Writable === true) return { reachable: true, writable: true, detail: "MCP S3 readable and writable" };
      if (input.s3Ok === true) return { reachable: true, detail: "MCP S3 ok" };
      if (input.s3Ok === false) return { reachable: false, detail: "MCP S3 not ok" };
      const remote = resolveWikiS3Remote({ home: input.home });
      if (!remote) {
        return { unknown: true, detail: "Git worktree is not the live plane; S3 remote unconfigured" };
      }
      const reach = probeS3Reachability(remote);
      if (reach === "ok") return { reachable: true, detail: "S3 reachable" };
      if (reach === "unreachable") return { reachable: false, detail: "S3 unreachable" };
      return { unknown: true, detail: "S3 unmeasured" };
    },
    probeGithub() {
      const problem = gitRootProblem();
      if (problem) return { unknown: true, detail: problem };
      const ls = git(gitVault, ["ls-remote", "origin", "refs/heads/main"], {
        timeoutMs: REMOTE_PROBE_TIMEOUT_MS,
      });
      const oid = ls.split(/\s+/)[0];
      if (!oid) return { unknown: true, detail: "git ls-remote origin main failed" };
      const originMain = git(gitVault, ["rev-parse", "--verify", "origin/main"]);
      let ageHours: number | undefined;
      if (originMain && originMain === oid) {
        const ct = git(gitVault, ["log", "-1", "--format=%ct", "origin/main"]);
        const sec = Number.parseInt(ct, 10);
        if (Number.isFinite(sec) && sec > 0) {
          ageHours = Math.max(0, Math.round((Date.now() / 1000 - sec) / 3600));
        }
      }
      return { oid, ageHours, detail: "git ls-remote origin main" };
    },
    probeLocalGit() {
      const problem = gitRootProblem();
      if (problem) return { unknown: true, detail: problem };
      const head = git(gitVault, ["rev-parse", "HEAD"]);
      if (!head) return { unknown: true, detail: "HEAD unreadable" };
      const behindRaw = git(gitVault, ["rev-list", "--count", "HEAD..origin/main"]);
      const behind = behindRaw === "" ? undefined : Number.parseInt(behindRaw, 10);
      const review = listReviewRequiredOps(gitVault)[0];
      const blockedReason = review
        ? `review-required:${review.opId}`
        : undefined;
      const dirty = measureDirtyVolume(gitVault);
      const dirtyCount = dirty.is_git_repo ? dirty.expanded_files : undefined;
      const untrackedCount = dirty.is_git_repo ? dirty.untracked : undefined;
      const ledgerUntracked = dirty.is_git_repo ? countEventLedgerFiles(gitVault) : undefined;
      const contentUntracked = dirty.is_git_repo ? dirty.content_files : undefined;
      const dirtyHint =
        ledgerUntracked && ledgerUntracked > 0
          ? `event-ledger live-ahead of GitHub; do not git add`
          : dirtyCount && dirtyCount > 0
            ? `live-ahead of GitHub; do not git add`
          : undefined;
      const detail = [dirtyHint, blockedReason, projectionWarning].filter(Boolean).join("; ") || undefined;
      return {
        head,
        behind: Number.isFinite(behind) ? behind : undefined,
        blockedReason,
        dirty: dirtyCount,
        untracked: untrackedCount,
        ledger_untracked: ledgerUntracked && ledgerUntracked > 0 ? ledgerUntracked : undefined,
        content_untracked: contentUntracked && contentUntracked > 0 ? contentUntracked : undefined,
        detail,
      };
    },
    async probeLiveDrift() {
      const nowMs =
        typeof input.nowMs === "number" && Number.isFinite(input.nowMs)
          ? input.nowMs
          : Date.now();
      const measuredAt = new Date(nowMs).toISOString();
      const cadenceMinutes = input.cadenceMinutes ?? resolveSnapshotCadenceMinutes();
      if (!configuredProjection) {
        const detail = projectionProblem ?? "live drift requires a configured fetch projection";
        return {
          unknown: true,
          reason_code: unmeasuredLiveDriftReason,
          detail,
          measuredAt,
          snapshot: unknownSnapshot(
            projectionProblem ?? "fetch projection not configured",
            cadenceMinutes,
          ),
        };
      }
      if (!existsSync(join(configuredProjection, ".git"))) {
        return {
          unknown: true,
          reason_code: "fetch_projection_invalid",
          detail: invalidProjectionDetail,
          measuredAt,
          snapshot: unknownSnapshot(invalidProjectionDetail, cadenceMinutes),
        };
      }
      try {
        const measured = await measureAuthoritativeLiveDrift(input.vault, configuredProjection);
        return {
          ...measured,
          measuredAt,
          snapshot: measureSnapshotFreshness({
            logPath: snapshotLogPath(input.home),
            projectionHead: measured.projectionHead,
            nowMs,
            cadenceMinutes,
          }),
        };
      } catch (error: unknown) {
        const detail = `live drift measurement failed: ${error instanceof Error ? error.message : String(error)}`;
        return {
          unknown: true,
          reason_code: "live_drift_unmeasured",
          detail,
          measuredAt,
          snapshot: unknownSnapshot(detail, cadenceMinutes),
        };
      }
    },
  };
}

export async function runCopyStatusCommand(
  input: CopyStatusInput,
): Promise<{ exitCode: number; result: Result<CopyStatusOutput> }> {
  if (!existsSync(input.vault)) {
    return { exitCode: ExitCode.VAULT_PATH_INVALID, result: err("VAULT_PATH_INVALID", { vault: input.vault }) };
  }
  const data = await runCopyStatusCore(input.deps ?? defaultCopyStatusDeps(input));
  return { exitCode: ExitCode.OK, result: ok(data) };
}
