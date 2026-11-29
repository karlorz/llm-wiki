import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { SkillwikiLogEventV1 } from "../../src/utils/log-events.js";
import { renderLogProjection } from "../../src/utils/log-projection.js";
import {
  measureAuthoritativeLiveDrift,
  measureSnapshotFreshness,
  snapshotFreshnessThresholds,
} from "../../src/utils/live-drift.js";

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

function event(partial: Partial<SkillwikiLogEventV1> = {}): SkillwikiLogEventV1 {
  return {
    schema: "skillwiki-log-event/v1",
    operation_id: "1".repeat(64),
    occurred_at: "2026-09-15T00:00:00.000Z",
    host_id: "test-host",
    actor: "test",
    kind: "log-entry",
    target: "log.md",
    note: "entry",
    metadata: {},
    ...partial,
  };
}

interface DriftFixture {
  root: string;
  live: string;
  projection: string;
  head: string;
}

function driftFixture(input: {
  liveEvents: SkillwikiLogEventV1[];
  projectionEvents: SkillwikiLogEventV1[];
}): DriftFixture {
  const root = tempDir(join(tmpdir(), "live-drift-"));
  const live = join(root, "wiki");
  const projection = join(root, "wiki-fetch");
  mkdirSync(live, { recursive: true });
  mkdirSync(projection, { recursive: true });

  writeFileSync(join(live, "SCHEMA.md"), "# schema\n");
  writeFileSync(join(live, "log.md"), renderLogProjection(input.liveEvents));
  for (const entry of input.liveEvents) {
    const dir = join(live, "meta", "log-events", entry.occurred_at.slice(0, 10));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${entry.operation_id}.json`), `${JSON.stringify(entry)}\n`);
  }

  git(projection, "init", "-b", "main");
  git(projection, "config", "user.name", "test");
  git(projection, "config", "user.email", "test@example.com");
  writeFileSync(join(projection, "SCHEMA.md"), "# schema\n");
  writeFileSync(join(projection, "log.md"), renderLogProjection(input.projectionEvents));
  git(projection, "add", "-A");
  git(projection, "commit", "-m", "init");

  return { root, live, projection, head: git(projection, "rev-parse", "HEAD") };
}

describe("measureAuthoritativeLiveDrift ledger projection", () => {
  it("counts an event already present in projection HEAD log.md as zero", async () => {
    const entry = event();
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [entry] });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ content: 0, ledger: 0, projectionHead: fixture.head });
  });

  it("counts a pending event as one", async () => {
    const entry = event();
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [] });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ ledger: 1, projectionHead: fixture.head });
  });

  it("counts a projected verbatim log-append event as zero", async () => {
    const entry = event({
      kind: "log-append",
      metadata: { appended_markdown: "- Note: verbatim body" },
    });
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [entry] });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ content: 0, ledger: 0, projectionHead: fixture.head });
  });

  it("recognizes a verbatim body whose marker appears before its final line", async () => {
    const entry = event({
      kind: "log-append",
      metadata: { appended_markdown: `- before\n<!-- skillwiki-log-event:${"1".repeat(64)} -->\n- after` },
    });
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [entry] });
    await expect(measureAuthoritativeLiveDrift(fixture.live, fixture.projection))
      .resolves.toMatchObject({ content: 0, ledger: 0 });
  });

  it("counts a same-marker changed verbatim body as one", async () => {
    const liveEvent = event({
      kind: "log-append",
      metadata: { appended_markdown: "- Note: new verbatim body" },
    });
    const projectedEvent = event({
      kind: "log-append",
      metadata: { appended_markdown: "- Note: old verbatim body" },
    });
    const fixture = driftFixture({
      liveEvents: [liveEvent],
      projectionEvents: [projectedEvent],
    });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ ledger: 1, projectionHead: fixture.head });
  });

  it("counts a mixed set of already projected event kinds as zero", async () => {
    const events = [
      event({
        operation_id: "3".repeat(64),
        kind: "page-publish",
        target: "concepts/a.md",
        metadata: { taxonomy_added: ["concept"], project: "demo" },
      }),
      event({
        operation_id: "4".repeat(64),
        kind: "project-page-publish",
        target: "projects/demo/README.md",
        metadata: { taxonomy_added: [], project: "demo" },
      }),
      event({
        operation_id: "5".repeat(64),
        kind: "session-brief",
        target: "meta/brief.md",
      }),
      event({
        operation_id: "6".repeat(64),
        kind: "legacy-log-entry",
        target: "log.md",
        metadata: { legacy_markdown: "- legacy line" },
      }),
      event({
        operation_id: "7".repeat(64),
        kind: "append",
        target: "log.md",
        metadata: { note: "generic" },
      }),
    ];
    const fixture = driftFixture({ liveEvents: events, projectionEvents: events });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ content: 0, ledger: 0, projectionHead: fixture.head });
  });

  it("counts a same-marker changed body as one", async () => {
    const liveEvent = event({ note: "new body" });
    const projectedEvent = event({ note: "old body" });
    const fixture = driftFixture({
      liveEvents: [liveEvent],
      projectionEvents: [projectedEvent],
    });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ ledger: 1, projectionHead: fixture.head });
  });

  it("counts a marker-only projection entry as one", async () => {
    const entry = event();
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [] });
    writeFileSync(
      join(fixture.projection, "log.md"),
      `${renderLogProjection([])}<!-- skillwiki-log-event:${entry.operation_id} -->\n`,
    );
    git(fixture.projection, "add", "log.md");
    git(fixture.projection, "commit", "-m", "marker only");

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ ledger: 1 });
  });

  it("uses committed HEAD when the projection worktree is dirty", async () => {
    const entry = event();
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [entry] });
    writeFileSync(join(fixture.projection, "log.md"), renderLogProjection([]));
    expect(git(fixture.projection, "status", "--porcelain")).toContain("log.md");

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ content: 0, ledger: 0, projectionHead: fixture.head });
  });

  it("uses committed HEAD when only the worktree contains the event", async () => {
    const entry = event();
    const fixture = driftFixture({ liveEvents: [entry], projectionEvents: [] });
    writeFileSync(join(fixture.projection, "log.md"), renderLogProjection([entry]));

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, fixture.projection),
    ).resolves.toMatchObject({ ledger: 1, projectionHead: fixture.head });
  });

  it("returns unknown when the live ledger root is a file", async () => {
    const fixture = driftFixture({ liveEvents: [], projectionEvents: [] });
    mkdirSync(join(fixture.live, "meta"), { recursive: true });
    writeFileSync(join(fixture.live, "meta", "log-events"), "invalid ledger");
    await expect(measureAuthoritativeLiveDrift(fixture.live, fixture.projection))
      .resolves.toMatchObject({ unknown: true, detail: "live event ledger unreadable" });
  });

  it("returns unknown for a missing projection", async () => {
    const fixture = driftFixture({ liveEvents: [event()], projectionEvents: [] });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, join(fixture.root, "missing")),
    ).resolves.toMatchObject({ unknown: true, detail: "projection HEAD unreadable" });
  });

  it("returns unknown for a non-git projection directory", async () => {
    const fixture = driftFixture({ liveEvents: [event()], projectionEvents: [] });
    const plain = join(fixture.root, "plain");
    mkdirSync(plain, { recursive: true });

    await expect(
      measureAuthoritativeLiveDrift(fixture.live, plain),
    ).resolves.toMatchObject({ unknown: true, detail: "projection HEAD unreadable" });
  });
});

const NOW = Date.parse("2026-09-15T12:00:00.000Z");
const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);

function isoNoMs(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function snapshotLine(input: {
  ts?: string;
  head?: string;
  origin?: string;
  outcome?: string;
  result?: string;
} = {}): string {
  return [
    "2026-09-15T12:00:00Z SNAPSHOT_COMPLETE schema=v1",
    `outcome=${input.outcome ?? "no-change"}`,
    `result=${input.result ?? "success"}`,
    ...(input.ts !== undefined ? [`ts=${input.ts}`] : []),
    `head=${input.head ?? HEAD}`,
    `origin=${input.origin ?? HEAD}`,
  ].join(" ");
}

function writeSnapshotLog(text: string): string {
  const root = tempDir(join(tmpdir(), "snapshot-log-"));
  const path = join(root, "wiki-snapshot.log");
  writeFileSync(path, text);
  return path;
}

function measure(input: {
  logPath?: string;
  projectionHead?: string;
  nowMs?: number;
  cadenceMinutes?: number;
}) {
  return measureSnapshotFreshness({
    logPath: input.logPath,
    projectionHead: input.projectionHead ?? HEAD,
    nowMs: input.nowMs ?? NOW,
    cadenceMinutes: input.cadenceMinutes,
  });
}

describe("measureSnapshotFreshness", () => {
  it("reports a canonical snapshot matched to the projection HEAD", () => {
    const ts = isoNoMs(NOW - 10 * 60_000);
    const record = measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts })}\n`),
    });

    expect(record).toMatchObject({
      state: "fresh",
      observed_at: ts,
      age_minutes: 10,
      warn_after_minutes: 75,
      error_after_minutes: 135,
      head: HEAD,
      origin: HEAD,
      outcome: "no-change",
    });
    expect(record.detail).toContain("snapshot completed 10m ago");
  });

  it("accepts pushed and the current no-change spelling", () => {
    const ts = isoNoMs(NOW - 5 * 60_000);
    expect(measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts, outcome: "pushed" })}\n`),
    })).toMatchObject({ state: "fresh", outcome: "pushed" });
    expect(measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts, outcome: "no-change" })}\n`),
    })).toMatchObject({ state: "fresh", outcome: "no-change" });
  });

  it("requires result=success and a canonical outcome", () => {
    const ts = isoNoMs(NOW - 10 * 60_000);
    expect(measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts, result: "failure" })}\n`),
    })).toMatchObject({
      state: "unknown",
      detail: "canonical record is not result=success",
    });
    expect(measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts, outcome: "failed" })}\n`),
    })).toMatchObject({
      state: "unknown",
      detail: "unsupported snapshot outcome: failed",
    });
  });

  it("reports unknown when the snapshot head differs from the projection HEAD", () => {
    const ts = isoNoMs(NOW - 10 * 60_000);
    const record = measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts, head: OTHER, origin: OTHER })}\n`),
    });

    expect(record.state).toBe("unknown");
    expect(record.head).toBe(OTHER);
    expect(record.detail).toContain("does not match projection HEAD");
  });

  it("reports unknown when the snapshot origin differs from the projection HEAD", () => {
    const ts = isoNoMs(NOW - 10 * 60_000);
    const record = measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts, origin: OTHER })}\n`),
    });

    expect(record.state).toBe("unknown");
    expect(record.detail).toContain("does not match projection HEAD");
  });

  it("reports unknown for a future timestamp", () => {
    const ts = isoNoMs(NOW + 60_000);
    const record = measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts })}\n`),
    });

    expect(record.state).toBe("unknown");
    expect(record.observed_at).toBe(ts);
    expect(record.detail).toBe("snapshot timestamp is in the future");
  });

  it("reports unknown for missing or unparseable timestamps", () => {
    expect(measure({
      logPath: writeSnapshotLog(`${snapshotLine()}\n`),
    })).toMatchObject({ state: "unknown", detail: "canonical record has no timestamp" });
    expect(measure({
      logPath: writeSnapshotLog(`${snapshotLine({ ts: "not-a-date" })}\n`),
    })).toMatchObject({ state: "unknown", detail: "snapshot timestamp is unparseable" });
  });

  it("reports unknown without a canonical record or log file", () => {
    expect(measure({
      logPath: writeSnapshotLog("2026-09-15T12:00:00Z OK push\n"),
    })).toMatchObject({ state: "unknown", detail: "no canonical SNAPSHOT_COMPLETE record" });
    expect(measure({
      logPath: join(tmpdir(), "definitely-missing-wiki-snapshot.log"),
    })).toMatchObject({ state: "unknown", detail: "snapshot log not found" });
  });

  it("uses only the most recent canonical record", () => {
    const ts = isoNoMs(NOW - 5 * 60_000);
    const log = [
      snapshotLine({ ts, head: HEAD, origin: HEAD }),
      snapshotLine({ ts, head: OTHER, origin: OTHER }),
    ].join("\n");
    const record = measure({ logPath: writeSnapshotLog(`${log}\n`) });

    expect(record.state).toBe("unknown");
    expect(record.head).toBe(OTHER);
  });

  it("keeps a later unsupported schema unverified", () => {
    const ts = isoNoMs(NOW - 5 * 60_000);
    const log = `${snapshotLine({ ts })}\n${snapshotLine({ ts }).replace("schema=v1", "schema=v2")}\n`;
    expect(measure({ logPath: writeSnapshotLog(log) })).toMatchObject({
      state: "unknown", detail: "canonical record schema is not v1",
    });
  });

  it("classifies 75/135 minute boundaries at the default 30m cadence", () => {
    const cases: Array<[number, string]> = [
      [74, "fresh"],
      [75, "fresh"],
      [76, "warn"],
      [135, "warn"],
      [136, "error"],
    ];
    for (const [age, expected] of cases) {
      const ts = isoNoMs(NOW - age * 60_000);
      const record = measure({
        logPath: writeSnapshotLog(`${snapshotLine({ ts })}\n`),
        cadenceMinutes: 30,
      });
      expect(record.state).toBe(expected);
      expect(record.age_minutes).toBe(age);
      expect(record.warn_after_minutes).toBe(75);
      expect(record.error_after_minutes).toBe(135);
    }
  });

  it("derives thresholds from a parameterized cadence", () => {
    expect(snapshotFreshnessThresholds()).toEqual({
      warn_after_minutes: 75,
      error_after_minutes: 135,
    });
    expect(snapshotFreshnessThresholds(60)).toEqual({
      warn_after_minutes: 135,
      error_after_minutes: 255,
    });
    expect(snapshotFreshnessThresholds(0)).toEqual({
      warn_after_minutes: 75,
      error_after_minutes: 135,
    });
    expect(snapshotFreshnessThresholds(Number.NaN)).toEqual({
      warn_after_minutes: 75,
      error_after_minutes: 135,
    });
  });

  it.skipIf(process.platform === "win32")("refuses a symlinked snapshot log", () => {
    const root = tempDir(join(tmpdir(), "snapshot-symlink-"));
    const target = join(root, "target.log");
    const link = join(root, "wiki-snapshot.log");
    writeFileSync(target, `${snapshotLine({ ts: isoNoMs(NOW) })}\n`);
    symlinkSync(target, link);

    expect(measure({ logPath: link })).toMatchObject({
      state: "unknown",
      detail: "snapshot log is a symlink",
    });
  });
});
