/**
 * VaultCopyStatus — one interface for the vault copies plus live drift.
 *
 * live:             S3/MCP (HTTP MCP writes)
 * github:           sg01 wiki-snapshot HEAD
 * local_git:        authoritative live-vault Git tree, including why pull skipped
 * fetch_projection: configured fetch clone HEAD plus canonical snapshot freshness
 *
 * Callers must not collapse these planes. humanHint names the three copy planes
 * and live_drift; fetch_projection is added whenever a projection probe was supplied.
 */

import type { SnapshotFreshnessRecord } from "../utils/live-drift.js";

export type PlaneState = "ok" | "stale" | "unknown" | "blocked";

export interface PlaneRecord {
  state: PlaneState;
  oid?: string;
  behind?: number;
  age_hours?: number;
  reachable?: boolean;
  writable?: boolean;
  blocked_reason?: string;
  dirty?: number;
  untracked?: number;
  ledger_untracked?: number;
  content_untracked?: number;
  detail?: string;
}

export interface FetchProjectionRecord extends SnapshotFreshnessRecord {
  oid?: string;
  measured_at?: string;
}

export interface CopyStatus {
  live: PlaneRecord;
  github: PlaneRecord;
  local_git: PlaneRecord;
  fetch_projection: FetchProjectionRecord;
  live_drift: LiveDriftRecord;
  humanHint: string;
}

export type LiveDriftState = "clean" | "drifted" | "unknown";
export type LiveDriftReasonCode =
  | "fetch_projection_not_configured"
  | "fetch_projection_invalid"
  | "fetch_projection_conflicts_with_live_vault"
  | "live_drift_unmeasured";

export interface LiveDriftRecord {
  state: LiveDriftState;
  content?: number;
  ledger?: number;
  reason_code?: LiveDriftReasonCode;
  detail?: string;
}

export interface LiveDriftProbe {
  content?: number;
  ledger?: number;
  unknown?: boolean;
  reason_code?: LiveDriftReasonCode;
  detail?: string;
  projectionHead?: string;
  measuredAt?: string;
  snapshot?: SnapshotFreshnessRecord;
}

export interface LiveProbe {
  reachable?: boolean;
  writable?: boolean;
  unknown?: boolean;
  detail?: string;
}

export interface GithubProbe {
  oid?: string;
  ageHours?: number;
  unknown?: boolean;
  detail?: string;
}

export interface LocalGitProbe {
  head?: string;
  behind?: number;
  blockedReason?: string;
  dirty?: number;
  untracked?: number;
  ledger_untracked?: number;
  content_untracked?: number;
  unknown?: boolean;
  detail?: string;
}

export interface CopyStatusDeps {
  probeLive(): Promise<LiveProbe> | LiveProbe;
  probeGithub(): Promise<GithubProbe> | GithubProbe;
  probeLocalGit(): Promise<LocalGitProbe> | LocalGitProbe;
  probeLiveDrift?(): Promise<LiveDriftProbe> | LiveDriftProbe;
}

function liveRecord(p: LiveProbe): PlaneRecord {
  if (p.writable === false) {
    return {
      state: "blocked",
      reachable: p.reachable,
      writable: false,
      blocked_reason: "s3_write_probe_failed",
      detail: p.detail ?? "S3 write probe failed",
    };
  }
  if (p.unknown || p.reachable === undefined) {
    return { state: "unknown", reachable: p.reachable, detail: p.detail ?? "S3/MCP unmeasured" };
  }
  if (p.reachable) {
    return { state: "ok", reachable: true, ...(p.writable === true ? { writable: true } : {}), detail: p.detail ?? "S3 reachable" };
  }
  return { state: "unknown", reachable: false, detail: p.detail ?? "S3 unreachable" };
}

function githubRecord(p: GithubProbe): PlaneRecord {
  if (p.unknown || !p.oid) {
    return { state: "unknown", age_hours: p.ageHours, detail: p.detail ?? "GitHub HEAD unmeasured" };
  }
  const rec: PlaneRecord = { state: "ok", oid: p.oid, detail: p.detail ?? "ls-remote origin main" };
  if (p.ageHours !== undefined) rec.age_hours = p.ageHours;
  return rec;
}

function withDirty(rec: PlaneRecord, p: LocalGitProbe): PlaneRecord {
  if (p.dirty !== undefined) rec.dirty = p.dirty;
  if (p.untracked !== undefined) rec.untracked = p.untracked;
  if (p.ledger_untracked !== undefined) rec.ledger_untracked = p.ledger_untracked;
  if (p.content_untracked !== undefined) rec.content_untracked = p.content_untracked;
  return rec;
}

function localRecord(p: LocalGitProbe, githubOid?: string): PlaneRecord {
  if (p.blockedReason) {
    return withDirty(
      {
        state: "blocked",
        oid: p.head,
        behind: p.behind,
        blocked_reason: p.blockedReason,
        detail: p.detail ?? p.blockedReason,
      },
      p,
    );
  }
  if (p.head && githubOid && p.head === githubOid && (p.behind === undefined || p.behind === 0)) {
    return withDirty(
      {
        state: "ok",
        oid: p.head,
        behind: p.behind,
        detail: p.detail ?? "HEAD matches GitHub",
      },
      p,
    );
  }
  if (p.behind !== undefined && p.behind > 0) {
    return withDirty(
      {
        state: "stale",
        oid: p.head,
        behind: p.behind,
        detail: p.detail ?? `behind origin/main by ${p.behind}`,
      },
      p,
    );
  }
  if (p.head && githubOid && p.head !== githubOid) {
    return withDirty(
      {
        state: "stale",
        oid: p.head,
        behind: p.behind,
        detail: p.detail ?? "HEAD differs from GitHub",
      },
      p,
    );
  }
  if (p.head) {
    return withDirty(
      {
        state: "ok",
        oid: p.head,
        behind: p.behind,
        detail: p.detail ?? "HEAD present",
      },
      p,
    );
  }
  return withDirty({ state: "unknown", detail: p.detail ?? "live-vault Git unmeasured" }, p);
}

// 30m cadence default when composeCopyStatus is called without a live probe.
const DEFAULT_SNAPSHOT_THRESHOLDS = { warn_after_minutes: 75, error_after_minutes: 135 };

function fetchProjectionRecord(p: LiveDriftProbe | undefined): FetchProjectionRecord {
  const snapshot: SnapshotFreshnessRecord = p?.snapshot ?? {
    state: "unknown",
    ...DEFAULT_SNAPSHOT_THRESHOLDS,
    detail: "snapshot freshness unmeasured",
  };
  const detail = p?.snapshot?.detail ?? p?.detail;
  return {
    ...snapshot,
    state: p?.projectionHead ? snapshot.state : "unknown",
    ...(detail ? { detail } : {}),
    ...(p?.projectionHead ? { oid: p.projectionHead } : {}),
    ...(p?.measuredAt ? { measured_at: p.measuredAt } : {}),
  };
}

function liveDriftRecord(p: LiveDriftProbe | undefined): LiveDriftRecord {
  if (!p || p.unknown || (p.content === undefined && p.ledger === undefined)) {
    return {
      state: "unknown",
      reason_code: p?.reason_code ?? "live_drift_unmeasured",
      detail: p?.detail ?? "live drift unmeasured",
    };
  }
  const content = p.content ?? 0;
  const ledger = p.ledger ?? 0;
  const rec: LiveDriftRecord = {
    state: content > 0 || ledger > 0 ? "drifted" : "clean",
  };
  if (p.content !== undefined) rec.content = content;
  if (p.ledger !== undefined) rec.ledger = ledger;
  if (p.detail) rec.detail = p.detail;
  return rec;
}

function formatLiveDrift(rec: LiveDriftRecord): string {
  const parts = [`live_drift: ${rec.state}`];
  if (rec.content !== undefined) parts.push(`content=${rec.content}`);
  if (rec.ledger !== undefined) parts.push(`ledger=${rec.ledger}`);
  if (rec.reason_code) parts.push(`reason_code=${rec.reason_code}`);
  if (rec.detail) parts.push(rec.detail);
  return parts.join(" ");
}

function formatFetchProjection(rec: FetchProjectionRecord): string {
  const parts = [`fetch_projection: ${rec.state}`];
  if (rec.oid) parts.push(`oid=${rec.oid.slice(0, 12)}`);
  if (rec.observed_at) parts.push(`observed_at=${rec.observed_at}`);
  if (rec.age_minutes !== undefined) parts.push(`age_minutes=${rec.age_minutes}`);
  parts.push(`warn_after=${rec.warn_after_minutes}m`);
  parts.push(`error_after=${rec.error_after_minutes}m`);
  if (rec.detail) parts.push(rec.detail);
  return parts.join(" ");
}

function formatPlane(name: string, rec: PlaneRecord): string {
  const parts = [`${name}: ${rec.state}`];
  if (rec.oid) parts.push(`oid=${rec.oid.slice(0, 12)}`);
  if (rec.behind !== undefined) parts.push(`behind=${rec.behind}`);
  if (rec.age_hours !== undefined) parts.push(`age_hours=${rec.age_hours}`);
  if (rec.ledger_untracked !== undefined) parts.push(`ledger_untracked=${rec.ledger_untracked}`);
  if (rec.content_untracked !== undefined) parts.push(`content_untracked=${rec.content_untracked}`);
  if (rec.ledger_untracked === undefined && rec.dirty !== undefined) parts.push(`dirty=${rec.dirty}`);
  if (rec.ledger_untracked === undefined && rec.untracked !== undefined) parts.push(`untracked=${rec.untracked}`);
  if (rec.blocked_reason) parts.push(rec.blocked_reason);
  if (rec.detail && rec.detail !== rec.blocked_reason) parts.push(rec.detail);
  return parts.join(" ");
}

export function composeCopyStatus(input: {
  live: LiveProbe;
  github: GithubProbe;
  local: LocalGitProbe;
  liveDrift?: LiveDriftProbe;
}): CopyStatus {
  const live = liveRecord(input.live);
  const github = githubRecord(input.github);
  const local_git = localRecord(input.local, input.github.oid);
  const fetch_projection = fetchProjectionRecord(input.liveDrift);
  const live_drift = liveDriftRecord(input.liveDrift);
  const lines = [
    formatPlane("live", live),
    formatPlane("github", github),
    formatPlane("local_git", local_git),
  ];
  if (input.liveDrift !== undefined) lines.push(formatFetchProjection(fetch_projection));
  lines.push(formatLiveDrift(live_drift));
  const humanHint = lines.join("\n");
  return { live, github, local_git, fetch_projection, live_drift, humanHint };
}

export async function runCopyStatus(deps: CopyStatusDeps): Promise<CopyStatus> {
  const [live, github, local, liveDrift] = await Promise.all([
    deps.probeLive(),
    deps.probeGithub(),
    deps.probeLocalGit(),
    deps.probeLiveDrift?.(),
  ]);
  return composeCopyStatus({ live, github, local, liveDrift });
}
