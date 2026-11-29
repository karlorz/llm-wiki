import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { gitStrict } from "./git.js";
import { readLogEvents, type SkillwikiLogEventV1 } from "./log-events.js";
import {
  renderLogEventBody,
  renderLogEventMarker,
  renderLogProjection,
} from "./log-projection.js";
import { scanVault } from "./vault.js";
import { isGitPromotablePath } from "./git-promotion.js";

const GIT_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const GIT_BLOB_MAX_BUFFER = 32 * 1024 * 1024;
const GIT_TREE_MAX_BUFFER = 64 * 1024 * 1024;
const SNAPSHOT_SUCCESS_OUTCOMES = new Set(["pushed", "no-change"]);

export type SnapshotFreshnessState = "fresh" | "warn" | "error" | "unknown";

export interface SnapshotFreshnessRecord {
  state: SnapshotFreshnessState;
  observed_at?: string;
  age_minutes?: number;
  warn_after_minutes: number;
  error_after_minutes: number;
  head?: string;
  origin?: string;
  outcome?: string;
  detail?: string;
}

export interface LiveDriftMeasurement {
  content?: number;
  ledger?: number;
  unknown?: boolean;
  detail?: string;
  projectionHead?: string;
}

function gitBlobOid(bytes: Buffer, algorithm: "sha1" | "sha256"): string {
  const header = Buffer.from(`blob ${bytes.length}\0`);
  return createHash(algorithm).update(header).update(bytes).digest("hex");
}

function treeBlobs(output: string): Map<string, string> {
  const blobs = new Map<string, string>();
  for (const entry of output.split("\0")) {
    if (!entry) continue;
    const match = entry.match(/^\d+\s+blob\s+((?:[0-9a-f]{40}|[0-9a-f]{64}))\t(.+)$/s);
    if (match) blobs.set(match[2]!, match[1]!);
  }
  return blobs;
}

function gitBlobText(cwd: string, spec: string): string {
  // cat-file returns the exact blob; git show could apply textconv attributes.
  return execFileSync("git", ["cat-file", "blob", spec], {
    cwd,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: GIT_BLOB_MAX_BUFFER,
  });
}

function gitTreeText(cwd: string, oid: string): string {
  // Untrimmed NUL output keeps filenames byte-exact.
  return execFileSync("git", ["ls-tree", "-rz", "-r", oid], {
    cwd,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: GIT_TREE_MAX_BUFFER,
  });
}

function markerPositions(logMd: string): Map<string, number[]> {
  const positions = new Map<string, number[]>();
  const pattern = /<!-- skillwiki-log-event:([0-9a-f]{64}) -->/g;
  for (const match of logMd.matchAll(pattern)) {
    const at = match.index;
    if (at === undefined) continue;
    const operationId = match[1]!;
    const existing = positions.get(operationId);
    if (existing) existing.push(at);
    else positions.set(operationId, [at]);
  }
  return positions;
}

function projectedEventBlock(event: SkillwikiLogEventV1, emptyProjection: string): string {
  const single = renderLogProjection([event]);
  const prefix = `${emptyProjection}\n`;
  if (!single.startsWith(prefix) || !single.endsWith("\n")) {
    throw new Error("unexpected log projection framing");
  }
  const block = single.slice(prefix.length, -1);
  const body = renderLogEventBody(event).trimEnd();
  if (body.length > 0 && !block.includes(body)) {
    throw new Error("projected event block is missing its body");
  }
  return block;
}

/** Immutable event JSON is intentionally absent from Git; compare rendered event blocks instead. */
function countUnprojectedEvents(events: readonly SkillwikiLogEventV1[], logMd: string): number {
  const emptyProjection = renderLogProjection([]);
  const positions = markerPositions(logMd);
  let unprojected = 0;
  for (const event of events) {
    const block = projectedEventBlock(event, emptyProjection);
    const marker = renderLogEventMarker(event);
    const markerStarts = positions.get(event.operation_id) ?? [];
    const markerOffset = block.lastIndexOf(marker);
    const represented = markerOffset >= 0 && markerStarts.some((markerStart) => {
      const start = markerStart - markerOffset;
      const blockEnd = start + block.length;
      const before = start === 0 || logMd[start - 1] === "\n";
      const after = blockEnd === logMd.length || logMd[blockEnd] === "\n";
      return start >= 0 && before && after && logMd.slice(start, blockEnd) === block;
    });
    if (!represented) unprojected += 1;
  }
  return unprojected;
}

export function snapshotFreshnessThresholds(cadenceMinutes?: number): {
  warn_after_minutes: number;
  error_after_minutes: number;
} {
  const cadence =
    typeof cadenceMinutes === "number" && Number.isFinite(cadenceMinutes) && cadenceMinutes > 0
      ? Math.max(1, Math.floor(cadenceMinutes))
      : 30;
  return { warn_after_minutes: cadence * 2 + 15, error_after_minutes: cadence * 4 + 15 };
}

function snapshotFields(line: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const match of line.matchAll(/(?:^|\s)([a-z_]+)=(\S+)/g)) {
    fields.set(match[1]!, match[2]!);
  }
  return fields;
}

/**
 * Measure last-copy success from the canonical snapshot record, never commit age.
 *
 * The record only proves a copy when its `head` and `origin` both equal the
 * projection HEAD pinned by this measurement. The caller supplies the
 * configured projection and platform log path; this function never discovers
 * a repository.
 */
export function measureSnapshotFreshness(input: {
  logPath?: string;
  projectionHead?: string;
  nowMs: number;
  cadenceMinutes?: number;
}): SnapshotFreshnessRecord {
  const base: SnapshotFreshnessRecord = {
    state: "unknown",
    ...snapshotFreshnessThresholds(input.cadenceMinutes),
  };
  if (!input.logPath) return { ...base, detail: "snapshot log path unavailable" };
  if (!input.projectionHead) return { ...base, detail: "projection HEAD unverified" };

  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(input.logPath);
  } catch {
    return { ...base, detail: "snapshot log not found" };
  }
  if (stats.isSymbolicLink()) return { ...base, detail: "snapshot log is a symlink" };
  if (!stats.isFile()) return { ...base, detail: "snapshot log is not a regular file" };

  let text: string;
  try {
    text = readFileSync(input.logPath, "utf8");
  } catch {
    return { ...base, detail: "snapshot log unreadable" };
  }

  let record: string | undefined;
  for (const line of text.split(/\r?\n/).reverse()) {
    if (/(?:^|\s)SNAPSHOT_COMPLETE(?:\s|$)/.test(line)) {
      record = line;
      break;
    }
  }
  if (!record) return { ...base, detail: "no canonical SNAPSHOT_COMPLETE record" };

  const fields = snapshotFields(record);
  const head = fields.get("head");
  const origin = fields.get("origin");
  const ts = fields.get("ts");
  const outcome = fields.get("outcome");
  const observed: SnapshotFreshnessRecord = {
    ...base,
    ...(head ? { head } : {}),
    ...(origin ? { origin } : {}),
    ...(outcome ? { outcome } : {}),
    ...(ts ? { observed_at: ts } : {}),
  };

  if (fields.get("schema") !== "v1") {
    return { ...observed, detail: "canonical record schema is not v1" };
  }
  if (fields.get("result") !== "success") {
    return { ...observed, detail: "canonical record is not result=success" };
  }
  if (!outcome || !SNAPSHOT_SUCCESS_OUTCOMES.has(outcome)) {
    return { ...observed, detail: `unsupported snapshot outcome: ${outcome ?? "missing"}` };
  }
  if (!ts) return { ...observed, detail: "canonical record has no timestamp" };
  const tsMs = Date.parse(ts);
  if (!Number.isFinite(tsMs)) return { ...observed, detail: "snapshot timestamp is unparseable" };
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  if (tsMs > nowMs) return { ...observed, detail: "snapshot timestamp is in the future" };
  if (!head) return { ...observed, detail: "canonical record has no head" };
  if (!origin) return { ...observed, detail: "canonical record has no origin" };
  if (head !== input.projectionHead) {
    return {
      ...observed,
      detail: `snapshot head ${head} does not match projection HEAD ${input.projectionHead}`,
    };
  }
  if (origin !== input.projectionHead) {
    return {
      ...observed,
      detail: `snapshot origin ${origin} does not match projection HEAD ${input.projectionHead}`,
    };
  }

  const ageMinutes = Math.floor((nowMs - tsMs) / 60000);
  const state: SnapshotFreshnessState =
    ageMinutes <= base.warn_after_minutes
      ? "fresh"
      : ageMinutes <= base.error_after_minutes
        ? "warn"
        : "error";
  const detail =
    state === "fresh"
      ? `snapshot completed ${ageMinutes}m ago (outcome=${outcome}, <=${base.warn_after_minutes}m)`
      : state === "warn"
        ? `snapshot completed ${ageMinutes}m ago (outcome=${outcome}, >${base.warn_after_minutes}m)`
        : `snapshot completed ${ageMinutes}m ago (outcome=${outcome}, >${base.error_after_minutes}m)`;
  return { ...observed, state, age_minutes: ageMinutes, detail };
}

export async function measureAuthoritativeLiveDrift(
  liveVault: string,
  projection: string,
): Promise<LiveDriftMeasurement> {
  // Pin HEAD once so the tree, log.md, and freshness checks share one snapshot.
  let head: string;
  try {
    head = gitStrict(projection, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    return { unknown: true, detail: "projection HEAD unreadable" };
  }
  if (!GIT_OID.test(head)) return { unknown: true, detail: "projection HEAD unreadable" };

  let tree: string;
  try {
    tree = gitTreeText(projection, head);
  } catch {
    return { unknown: true, projectionHead: head, detail: "projection HEAD tree unreadable" };
  }
  const projectionBlobs = treeBlobs(tree);

  let scan: Awaited<ReturnType<typeof scanVault>>;
  try {
    scan = await scanVault(liveVault);
  } catch {
    return { unknown: true, projectionHead: head, detail: "live Markdown inventory unavailable" };
  }
  if (!scan.ok) {
    return { unknown: true, projectionHead: head, detail: "live Markdown inventory unavailable" };
  }

  let content = 0;
  const livePromotable = new Set<string>();
  for (const page of scan.data.allMarkdown) {
    const rel = relative(liveVault, page.absPath).split(sep).join("/");
    if (!isGitPromotablePath(rel)) continue;
    livePromotable.add(rel);
    let bytes: Buffer;
    try {
      // lstat rejects a symlink substituted between the walk and the read.
      const info = await lstat(page.absPath);
      if (!info.isFile()) {
        return {
          unknown: true,
          projectionHead: head,
          detail: `live Markdown is not a regular file: ${rel}`,
        };
      }
      bytes = await readFile(page.absPath);
    } catch {
      return { unknown: true, projectionHead: head, detail: `live Markdown unreadable: ${rel}` };
    }
    if (projectionBlobs.get(rel) !== gitBlobOid(bytes, head.length === 64 ? "sha256" : "sha1")) content += 1;
  }
  for (const rel of projectionBlobs.keys()) {
    if (rel.endsWith(".md") && isGitPromotablePath(rel) && !livePromotable.has(rel)) content += 1;
  }

  let events: Awaited<ReturnType<typeof readLogEvents>>;
  try {
    const ledgerRoot = join(liveVault, "meta", "log-events");
    try {
      const info = await lstat(ledgerRoot);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("invalid ledger root");
      await readdir(ledgerRoot);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    events = await readLogEvents(liveVault);
  } catch {
    return { unknown: true, projectionHead: head, detail: "live event ledger unreadable" };
  }
  if (!events.ok) {
    return { unknown: true, projectionHead: head, detail: "live event ledger unreadable" };
  }

  let logMd = "";
  if (projectionBlobs.has("log.md")) {
    try {
      logMd = gitBlobText(projection, `${head}:log.md`);
    } catch {
      return { unknown: true, projectionHead: head, detail: "projection log.md unreadable at HEAD" };
    }
  }

  let ledger: number;
  try {
    ledger = countUnprojectedEvents(events.data, logMd);
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      unknown: true,
      projectionHead: head,
      detail: `projection log.md comparison failed: ${reason}`,
    };
  }

  return {
    content,
    ledger,
    projectionHead: head,
    detail:
      content > 0 || ledger > 0 ? "authoritative live data ahead of GitHub" : undefined,
  };
}
