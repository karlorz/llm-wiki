import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  defaultCopyStatusDeps,
  resolveSnapshotCadenceMinutes,
  runCopyStatusCommand,
} from "../../src/commands/copy-status.js";
import { composeCopyStatus, runCopyStatus } from "../../src/copy-status/copy-status.js";
import type { SkillwikiLogEventV1 } from "../../src/utils/log-events.js";
import { renderLogProjection } from "../../src/utils/log-projection.js";

const temporaryRoots: string[] = [];
function tempDir(prefix: string): string {
  const root = mkdtempSync(prefix);
  temporaryRoots.push(root);
  return root;
}
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
}

function event(): SkillwikiLogEventV1 {
  return {
    schema: "skillwiki-log-event/v1",
    operation_id: "2".repeat(64),
    occurred_at: "2026-09-15T00:00:00.000Z",
    host_id: "test-host",
    actor: "test",
    kind: "log-entry",
    target: "log.md",
    note: "entry",
    metadata: {},
  };
}

const NOW = Date.parse("2026-09-15T12:00:00.000Z");
const OTHER = "b".repeat(40);

function isoNoMs(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function snapshotLogPath(home: string): string {
  return process.platform === "darwin"
    ? join(home, "Library", "Logs", "wiki-snapshot.log")
    : join(home, ".local", "state", "vault-sync", "log", "wiki-snapshot.log");
}

function snapshotLine(head: string, ts: string, outcome = "no-change"): string {
  return `2026-09-15T12:00:00Z SNAPSHOT_COMPLETE schema=v1 outcome=${outcome} result=success ts=${ts} head=${head} origin=${head}`;
}

function writeSnapshot(home: string, line: string): void {
  const path = snapshotLogPath(home);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${line}\n`);
}

interface CopyFixture {
  root: string;
  home: string;
  live: string;
  projection: string;
  head: string;
}

function copyFixture(): CopyFixture {
  const root = tempDir(join(tmpdir(), "copy-status-fetch-"));
  const home = join(root, "home");
  const live = join(root, "wiki");
  const projection = join(root, "wiki-fetch");
  mkdirSync(join(home, ".skillwiki"), { recursive: true });
  mkdirSync(live, { recursive: true });
  mkdirSync(projection, { recursive: true });

  const entry = event();
  writeFileSync(join(live, "SCHEMA.md"), "# schema\n");
  writeFileSync(join(live, "log.md"), renderLogProjection([entry]));
  const eventDir = join(live, "meta", "log-events", entry.occurred_at.slice(0, 10));
  mkdirSync(eventDir, { recursive: true });
  writeFileSync(join(eventDir, `${entry.operation_id}.json`), `${JSON.stringify(entry)}\n`);

  git(projection, "init", "-b", "main");
  git(projection, "config", "user.name", "test");
  git(projection, "config", "user.email", "test@example.com");
  writeFileSync(join(projection, "SCHEMA.md"), "# schema\n");
  writeFileSync(join(projection, "log.md"), renderLogProjection([entry]));
  git(projection, "add", "-A");
  git(projection, "commit", "-m", "init");

  const head = git(projection, "rev-parse", "HEAD");
  writeFileSync(
    join(home, ".skillwiki", ".env"),
    `vault_sync.fetch_projection=${projection}\n`,
  );
  return { root, home, live, projection, head };
}

describe("copy-status fetch projection", () => {
  it("reports a fresh canonical snapshot matched to the configured projection HEAD", async () => {
    const fixture = copyFixture();
    const ts = isoNoMs(NOW - 10 * 60_000);
    writeSnapshot(fixture.home, snapshotLine(fixture.head, ts));

    const deps = defaultCopyStatusDeps({
      vault: fixture.live,
      home: fixture.home,
      s3Ok: true,
      nowMs: NOW,
      cadenceMinutes: 30,
    });
    await expect(deps.probeLiveDrift?.()).resolves.toMatchObject({
      content: 0,
      ledger: 0,
      projectionHead: fixture.head,
      measuredAt: new Date(NOW).toISOString(),
      snapshot: {
        state: "fresh",
        observed_at: ts,
        age_minutes: 10,
        warn_after_minutes: 75,
        error_after_minutes: 135,
        head: fixture.head,
        origin: fixture.head,
        outcome: "no-change",
      },
    });

    const output = await runCopyStatusCommand({
      vault: fixture.live,
      home: fixture.home,
      s3Ok: true,
      nowMs: NOW,
      cadenceMinutes: 30,
    });
    expect(output.result).toMatchObject({
      ok: true,
      data: {
        fetch_projection: {
          state: "fresh",
          oid: fixture.head,
          observed_at: ts,
          age_minutes: 10,
          warn_after_minutes: 75,
          error_after_minutes: 135,
          head: fixture.head,
          origin: fixture.head,
          measured_at: new Date(NOW).toISOString(),
        },
        live_drift: { state: "clean", content: 0, ledger: 0 },
      },
    });
    if (output.result.ok) {
      expect(output.result.data.humanHint).toContain(
        `fetch_projection: fresh oid=${fixture.head.slice(0, 12)}`,
      );
      expect(output.result.data.humanHint).toContain("snapshot completed 10m ago");
      expect(output.result.data.humanHint).toContain("warn_after=75m");
      expect(output.result.data.humanHint).toContain("error_after=135m");
    }
  });

  it("keeps live_drift clean while snapshot freshness is unknown for another HEAD", async () => {
    const fixture = copyFixture();
    writeSnapshot(fixture.home, snapshotLine(OTHER, isoNoMs(NOW - 10 * 60_000)));

    const output = await runCopyStatusCommand({
      vault: fixture.live,
      home: fixture.home,
      s3Ok: true,
      nowMs: NOW,
      cadenceMinutes: 30,
    });
    expect(output.result).toMatchObject({
      ok: true,
      data: {
        fetch_projection: {
          state: "unknown",
          oid: fixture.head,
          head: OTHER,
          origin: OTHER,
        },
        live_drift: { state: "clean", content: 0, ledger: 0 },
      },
    });
    if (output.result.ok) {
      expect(output.result.data.fetch_projection.detail).toContain(
        "does not match projection HEAD",
      );
    }
  });

  it("leaves the projection unknown without configuration and never writes config", async () => {
    const fixture = copyFixture();
    const envPath = join(fixture.home, ".skillwiki", ".env");
    writeFileSync(envPath, "WIKI_PATH=/unused\n");
    const before = readFileSync(envPath, "utf8");

    const output = await runCopyStatusCommand({
      vault: fixture.live,
      home: fixture.home,
      s3Ok: true,
      nowMs: NOW,
    });
    expect(output.result).toMatchObject({
      ok: true,
      data: {
        fetch_projection: {
          state: "unknown",
          warn_after_minutes: 75,
          error_after_minutes: 135,
        },
        live_drift: {
          state: "unknown",
          reason_code: "fetch_projection_not_configured",
        },
      },
    });
    if (output.result.ok) {
      expect(output.result.data.fetch_projection.oid).toBeUndefined();
      expect(output.result.data.humanHint).toContain("fetch_projection: unknown");
    }
    expect(readFileSync(envPath, "utf8")).toBe(before);
  });

  it("leaves the projection unknown when the configured path is missing", async () => {
    const fixture = copyFixture();
    writeFileSync(
      join(fixture.home, ".skillwiki", ".env"),
      `vault_sync.fetch_projection=${join(fixture.root, "missing")}\n`,
    );

    const output = await runCopyStatusCommand({
      vault: fixture.live,
      home: fixture.home,
      s3Ok: true,
      nowMs: NOW,
    });
    expect(output.result).toMatchObject({
      ok: true,
      data: {
        fetch_projection: { state: "unknown" },
        live_drift: {
          state: "unknown",
          reason_code: "fetch_projection_invalid",
        },
      },
    });
  });

  it("uses committed projection HEAD when the worktree is dirty", async () => {
    const fixture = copyFixture();
    writeFileSync(join(fixture.projection, "log.md"), renderLogProjection([]));
    expect(git(fixture.projection, "status", "--porcelain")).toContain("log.md");
    const ts = isoNoMs(NOW - 5 * 60_000);
    writeSnapshot(fixture.home, snapshotLine(fixture.head, ts));

    const deps = defaultCopyStatusDeps({
      vault: fixture.live,
      home: fixture.home,
      s3Ok: true,
      nowMs: NOW,
      cadenceMinutes: 30,
    });
    await expect(deps.probeLiveDrift?.()).resolves.toMatchObject({
      content: 0,
      ledger: 0,
      projectionHead: fixture.head,
      snapshot: {
        state: "fresh",
        head: fixture.head,
        origin: fixture.head,
        observed_at: ts,
      },
    });
  });

  it("parameterizes VS_SNAPSHOT_CADENCE_MINUTES safely", () => {
    expect(resolveSnapshotCadenceMinutes({})).toBe(30);
    expect(resolveSnapshotCadenceMinutes({ VS_SNAPSHOT_CADENCE_MINUTES: "60" })).toBe(60);
    expect(resolveSnapshotCadenceMinutes({ VS_SNAPSHOT_CADENCE_MINUTES: "30m" })).toBe(30);
    expect(resolveSnapshotCadenceMinutes({ VS_SNAPSHOT_CADENCE_MINUTES: "nope" })).toBe(30);
    expect(resolveSnapshotCadenceMinutes({ VS_SNAPSHOT_CADENCE_MINUTES: "-5" })).toBe(30);
    expect(resolveSnapshotCadenceMinutes({ VS_SNAPSHOT_CADENCE_MINUTES: "0" })).toBe(30);
  });
});

describe("composeCopyStatus fetch_projection labelling", () => {
  const HEAD = "a".repeat(40);

  it("adds a fifth labelled line only when a projection probe was supplied", () => {
    const withoutProbe = composeCopyStatus({
      live: { reachable: true },
      github: { oid: HEAD },
      local: { head: HEAD, behind: 0 },
    });
    expect(withoutProbe.fetch_projection).toMatchObject({
      state: "unknown",
      warn_after_minutes: 75,
      error_after_minutes: 135,
    });
    expect(withoutProbe.humanHint.split("\n")).toHaveLength(4);

    const withProbe = composeCopyStatus({
      live: { reachable: true },
      github: { oid: HEAD },
      local: { head: HEAD, behind: 0 },
      liveDrift: {
        content: 0,
        ledger: 0,
        projectionHead: HEAD,
        measuredAt: "2026-09-15T12:00:00.000Z",
        snapshot: {
          state: "fresh",
          observed_at: "2026-09-15T11:50:00Z",
          age_minutes: 10,
          warn_after_minutes: 75,
          error_after_minutes: 135,
          head: HEAD,
          origin: HEAD,
          outcome: "pushed",
        },
      },
    });
    expect(withProbe.fetch_projection).toMatchObject({
      state: "fresh",
      oid: HEAD,
      measured_at: "2026-09-15T12:00:00.000Z",
      observed_at: "2026-09-15T11:50:00Z",
      age_minutes: 10,
      warn_after_minutes: 75,
      error_after_minutes: 135,
      head: HEAD,
      origin: HEAD,
      outcome: "pushed",
    });
    expect(withProbe.humanHint.split("\n")).toHaveLength(5);
    expect(withProbe.humanHint).toContain(
      `fetch_projection: fresh oid=${HEAD.slice(0, 12)}`,
    );
    expect(withProbe.humanHint).toContain("warn_after=75m");
    expect(withProbe.humanHint).toContain("error_after=135m");
  });

  it("keeps fetch_projection unknown when the probe has no snapshot", () => {
    const out = composeCopyStatus({
      live: { reachable: true },
      github: { oid: HEAD },
      local: { head: HEAD, behind: 0 },
      liveDrift: {
        unknown: true,
        reason_code: "fetch_projection_not_configured",
        detail: "live drift requires a configured fetch projection",
      },
    });
    expect(out.fetch_projection).toMatchObject({
      state: "unknown",
      warn_after_minutes: 75,
      error_after_minutes: 135,
      detail: "live drift requires a configured fetch projection",
    });
    expect(out.fetch_projection.oid).toBeUndefined();
  });

  it("uses the optional live-drift adapter for fetch_projection", async () => {
    const out = await runCopyStatus({
      probeLive: () => ({ reachable: true }),
      probeGithub: () => ({ oid: HEAD }),
      probeLocalGit: () => ({ head: HEAD, behind: 0 }),
      probeLiveDrift: () => ({
        content: 0,
        ledger: 0,
        projectionHead: HEAD,
        measuredAt: "2026-09-15T12:00:00.000Z",
        snapshot: {
          state: "warn",
          observed_at: "2026-09-15T10:00:00Z",
          age_minutes: 120,
          warn_after_minutes: 75,
          error_after_minutes: 135,
        },
      }),
    });
    expect(out.fetch_projection).toMatchObject({ state: "warn", oid: HEAD });
    expect(out.humanHint.split("\n")).toHaveLength(5);
  });
});
