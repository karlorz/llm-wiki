import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLogEvents, writeLogEvent, type SkillwikiLogEventV1 } from "../../src/utils/log-events.js";
import {
  COMPILE_CLAIM_TTL_MS,
  applyPublicationHoldReconciliation,
  applySourceCompileClaim,
  applySourceCompilePublished,
  applySourceCompileRelease,
  applySourceReview,
  effectiveCompileState,
  listSourceReviews,
  planPublicationHoldReconciliation,
  planSourceCompileClaim,
  planSourceCompilePublished,
  planSourceCompileRelease,
  planSourceReview,
  projectSourceCompileEvents,
  type ReviewStatus,
} from "../../src/utils/source-compile.js";
import { completeSha256 } from "../../src/utils/source-dispositions.js";
import { applySourceDisposition, planSourceDisposition } from "../../src/utils/source-dispositions.js";
import { operationId } from "../../src/utils/operation-id.js";
import { ok } from "@skillwiki/shared";
import { runManagedWriteTransaction } from "../../src/utils/managed-write-preflight.js";
import { runPublicationHoldReconciliation, runSourceReview } from "../../src/commands/source-compile.js";
import { decodeSourceActionApproval, encodeSourceActionApproval } from "../../src/utils/source-action-approval.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function vault(body = "Body\n"): { root: string; rawPath: string; text: string } {
  const root = mkdtempSync(join(tmpdir(), "sw-compile-"));
  dirs.push(root);
  writeFileSync(join(root, "SCHEMA.md"), "# schema\n");
  mkdirSync(join(root, "raw", "articles"), { recursive: true });
  const rawPath = "raw/articles/source.md";
  const text = `---\ntitle: Source\nsource_url: https://example.com\ningested: 2026-08-02\n---\n${body}`;
  writeFileSync(join(root, rawPath), text);
  return { root, rawPath, text };
}

function event(partial: Partial<SkillwikiLogEventV1> & Pick<SkillwikiLogEventV1, "kind" | "target" | "metadata">): SkillwikiLogEventV1 {
  return {
    schema: "skillwiki-log-event/v1",
    operation_id: (partial.operation_id ?? "a".repeat(64)),
    occurred_at: partial.occurred_at ?? "2026-08-17T00:00:00.000Z",
    host_id: partial.host_id ?? "test-host",
    actor: partial.actor ?? "tester",
    note: partial.note ?? "test",
    kind: partial.kind,
    target: partial.target,
    metadata: partial.metadata,
  };
}

function writeTypedPage(root: string, target: string, body = "Body\n"): string {
  mkdirSync(join(root, ...target.split("/").slice(0, -1)), { recursive: true });
  const text = `---\ntitle: Held Page\ncreated: 2026-08-17\nupdated: 2026-08-17\ntype: query\ntags: [tooling]\nsources: []\n---\n${body}`;
  writeFileSync(join(root, target), text);
  return text;
}

async function writeHoldReview(
  root: string,
  target: string,
  completeHash: string,
  opts: { occurredAt?: string; status?: ReviewStatus; holdOrigin?: boolean; turnId?: string } = {},
): Promise<string> {
  const occurredAt = opts.occurredAt ?? "2026-08-17T00:00:00.000Z";
  const turnId = opts.turnId ?? operationId("publication-hold-turn", [target, completeHash, occurredAt]);
  const opId = operationId("source-review-open", [target, turnId, occurredAt]);
  const status = opts.status ?? "open";
  const written = await writeLogEvent(root, {
    schema: "skillwiki-log-event/v1",
    operation_id: opId,
    occurred_at: occurredAt,
    host_id: "test-host",
    actor: "tester",
    kind: "source-review",
    target,
    note: "Publication held for review: schema-invalid",
    metadata: {
      raw_path: target,
      complete_sha256: completeHash,
      turn_id: turnId,
      status,
      typed_paths: [target],
      reason: "Publication held for review: schema-invalid",
      ...(opts.holdOrigin === false ? {} : { hold_origin: "publication-hold" }),
      hold_reasons: ["schema-invalid"],
    },
  });
  if (!written.ok) throw new Error(`hold event failed: ${written.error}`);
  return opId;
}

describe("source compile projection", () => {
  it("treats an unexpired claim as compiling", () => {
    const projected = projectSourceCompileEvents([
      event({
        kind: "source-compile-claimed",
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          complete_sha256: "b".repeat(64),
          expires_at: "2026-08-17T02:00:00.000Z",
          session_kind: "interactive",
          reason: "compile",
          turn_id: "c".repeat(64),
        },
      }),
    ]);
    expect(projected.ok).toBe(true);
    if (!projected.ok) return;
    const state = effectiveCompileState({
      events: projected.data,
      rawPath: "raw/articles/source.md",
      completeSha256: "b".repeat(64),
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(state).toMatchObject({ status: "compiling", identityMismatch: false });
  });

  it("expires a claim after the 2h TTL", () => {
    const claimedAt = "2026-08-17T00:00:00.000Z";
    const expires = new Date(Date.parse(claimedAt) + COMPILE_CLAIM_TTL_MS).toISOString();
    const projected = projectSourceCompileEvents([
      event({
        kind: "source-compile-claimed",
        occurred_at: claimedAt,
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          complete_sha256: "b".repeat(64),
          expires_at: expires,
          session_kind: "interactive",
          reason: "compile",
          turn_id: "c".repeat(64),
        },
      }),
    ]);
    expect(projected.ok).toBe(true);
    if (!projected.ok) return;
    const state = effectiveCompileState({
      events: projected.data,
      rawPath: "raw/articles/source.md",
      completeSha256: "b".repeat(64),
      now: "2026-08-17T02:00:00.001Z",
    });
    expect(state.status).toBe("none");
  });

  it("clears compiling after release", () => {
    const projected = projectSourceCompileEvents([
      event({
        kind: "source-compile-claimed",
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          complete_sha256: "b".repeat(64),
          expires_at: "2026-08-17T02:00:00.000Z",
          session_kind: "interactive",
          reason: "compile",
          turn_id: "c".repeat(64),
        },
      }),
      event({
        operation_id: "d".repeat(64),
        occurred_at: "2026-08-17T00:10:00.000Z",
        kind: "source-compile-released",
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          complete_sha256: "b".repeat(64),
          reason: "stop",
        },
      }),
    ]);
    expect(projected.ok).toBe(true);
    if (!projected.ok) return;
    expect(effectiveCompileState({
      events: projected.data,
      rawPath: "raw/articles/source.md",
      completeSha256: "b".repeat(64),
      now: "2026-08-17T00:11:00.000Z",
    }).status).toBe("none");
  });

  it("projects published plus open review as review-open", () => {
    const projected = projectSourceCompileEvents([
      event({
        kind: "source-compile-published",
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          complete_sha256: "b".repeat(64),
          typed_paths: ["concepts/example.md"],
          turn_id: "c".repeat(64),
        },
      }),
      event({
        operation_id: "e".repeat(64),
        occurred_at: "2026-08-17T00:01:00.000Z",
        kind: "source-review",
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          turn_id: "c".repeat(64),
          status: "open",
          typed_paths: ["concepts/example.md"],
          reason: "opened",
        },
      }),
    ]);
    expect(projected.ok).toBe(true);
    if (!projected.ok) return;
    expect(effectiveCompileState({
      events: projected.data,
      rawPath: "raw/articles/source.md",
      completeSha256: "b".repeat(64),
      now: "2026-08-17T00:02:00.000Z",
    }).status).toBe("review-open");
  });

  it("closes review on accepted and flags sha mismatch", () => {
    const projected = projectSourceCompileEvents([
      event({
        kind: "source-review",
        target: "raw/articles/source.md",
        metadata: {
          raw_path: "raw/articles/source.md",
          complete_sha256: "b".repeat(64),
          turn_id: "c".repeat(64),
          status: "accepted",
          reason: "ok",
        },
      }),
    ]);
    expect(projected.ok).toBe(true);
    if (!projected.ok) return;
    expect(effectiveCompileState({
      events: projected.data,
      rawPath: "raw/articles/source.md",
      completeSha256: "b".repeat(64),
      now: "2026-08-17T00:02:00.000Z",
    }).status).toBe("review-closed");
    expect(effectiveCompileState({
      events: projected.data,
      rawPath: "raw/articles/source.md",
      completeSha256: "f".repeat(64),
      now: "2026-08-17T00:02:00.000Z",
    }).identityMismatch).toBe(true);
  });

  it("keeps old hold events valid and parses evidence-needed plus hold metadata", () => {
    const projected = projectSourceCompileEvents([
      event({
        kind: "source-review",
        target: "queries/old-hold.md",
        metadata: {
          raw_path: "queries/old-hold.md",
          complete_sha256: "b".repeat(64),
          turn_id: "c".repeat(64),
          status: "open",
          reason: "held",
          hold_reasons: ["broken-wikilink"],
        },
      }),
      event({
        operation_id: "d".repeat(64),
        occurred_at: "2026-08-17T00:05:00.000Z",
        kind: "source-review",
        target: "queries/reconciled.md",
        metadata: {
          raw_path: "queries/reconciled.md",
          complete_sha256: "e".repeat(64),
          turn_id: "f".repeat(64),
          status: "evidence-needed",
          reason: "need evidence",
          hold_origin: "publication-hold",
          reconciles_operation_id: "a".repeat(64),
          mapped_raw_path: "queries/mapped.md",
          target_missing: false,
        },
      }),
    ]);
    expect(projected.ok).toBe(true);
    if (!projected.ok) return;
    expect(projected.data[0]).toMatchObject({ hold_reasons: ["broken-wikilink"] });
    expect(projected.data[0].hold_origin).toBeUndefined();
    expect(projected.data[1]).toMatchObject({
      status: "evidence-needed",
      hold_origin: "publication-hold",
      reconciles_operation_id: "a".repeat(64),
      mapped_raw_path: "queries/mapped.md",
      target_missing: false,
    });
  });
});

describe("source compile plan/apply", () => {
  it("claims a pending article and expires after 2h so another actor can claim", async () => {
    const { root, rawPath, text } = vault();
    const now = "2026-08-17T00:00:00.000Z";
    const plan = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start compile",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data.expires_at).toBe(new Date(Date.parse(now) + COMPILE_CLAIM_TTL_MS).toISOString());
    const applied = await applySourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start compile",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: plan.data.approval_token,
    });
    expect(applied.ok).toBe(true);

    const blocked = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Steal",
      sessionKind: "interactive",
      actor: "bob",
      hostId: "host-b",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(blocked.ok).toBe(false);

    const afterTtl = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Retry",
      sessionKind: "interactive",
      actor: "bob",
      hostId: "host-b",
      now: "2026-08-17T02:00:00.001Z",
    });
    expect(afterTtl.ok).toBe(true);
    expect(completeSha256(text)).toHaveLength(64);
  });

  it("lets the same actor renew and rejects non-interactive sessions", async () => {
    const { root, rawPath } = vault();
    const first = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:00:00.000Z",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    await applySourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: first.data.approval_token,
    });
    const renew = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Renew",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:30:00.000Z",
    });
    expect(renew.ok).toBe(true);
    const headless = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Headless",
      sessionKind: "headless",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:31:00.000Z",
    });
    expect(headless.ok).toBe(false);
  });

  it("releases a claim so another actor can claim", async () => {
    const { root, rawPath } = vault();
    const claim = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:00:00.000Z",
    });
    if (!claim.ok) throw new Error("claim plan failed");
    await applySourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: claim.data.approval_token,
    });
    const release = await planSourceCompileRelease({
      vault: root,
      rawPath,
      reason: "Stop",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:05:00.000Z",
    });
    expect(release.ok).toBe(true);
    if (!release.ok) return;
    await applySourceCompileRelease({
      vault: root,
      rawPath,
      reason: "Stop",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: release.data.approval_token,
    });
    const next = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Take over",
      sessionKind: "interactive",
      actor: "bob",
      hostId: "host-b",
      now: "2026-08-17T00:06:00.000Z",
    });
    expect(next.ok).toBe(true);
  });

  it("rejects transcripts and non-pending dispositions", async () => {
    const { root } = vault();
    mkdirSync(join(root, "raw", "transcripts"), { recursive: true });
    writeFileSync(join(root, "raw", "transcripts", "note.md"), "---\ntitle: Note\nsource_url: null\ningested: 2026-08-02\n---\nHi\n");
    const transcript = await planSourceCompileClaim({
      vault: root,
      rawPath: "raw/transcripts/note.md",
      reason: "nope",
      sessionKind: "interactive",
    });
    expect(transcript.ok).toBe(false);

    const disp = await planSourceDisposition({
      vault: root,
      rawPath: "raw/articles/source.md",
      status: "out-of-scope",
      reason: "Skip",
      now: "2026-08-17T00:00:00.000Z",
    });
    if (!disp.ok) throw new Error("disposition plan failed");
    await applySourceDisposition({
      vault: root,
      rawPath: "raw/articles/source.md",
      status: "out-of-scope",
      reason: "Skip",
      approve: disp.data.approval_token,
    });
    const blocked = await planSourceCompileClaim({
      vault: root,
      rawPath: "raw/articles/source.md",
      reason: "after disposition",
      sessionKind: "interactive",
    });
    expect(blocked.ok).toBe(false);
  });

  it("records published pages and an open review without writing a disposition", async () => {
    const { root, rawPath } = vault();
    const claim = await planSourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:00:00.000Z",
    });
    if (!claim.ok) throw new Error("claim failed");
    await applySourceCompileClaim({
      vault: root,
      rawPath,
      reason: "Start",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: claim.data.approval_token,
    });
    mkdirSync(join(root, "concepts"), { recursive: true });
    writeFileSync(join(root, "concepts", "example.md"), "---\ntitle: Example\ncreated: 2026-08-17\nupdated: 2026-08-17\ntype: concept\ntags: [tooling]\nsources: [raw/articles/source.md]\n---\nBody\n");
    const published = await planSourceCompilePublished({
      vault: root,
      rawPath,
      pages: ["concepts/example.md"],
      reason: "Published",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:10:00.000Z",
    });
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    const applied = await applySourceCompilePublished({
      vault: root,
      rawPath,
      pages: ["concepts/example.md"],
      reason: "Published",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: published.data.approval_token,
    });
    expect(applied.ok).toBe(true);
    const review = await planSourceReview({
      vault: root,
      rawPath,
      status: "accepted",
      reason: "Looks good",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T00:20:00.000Z",
    });
    expect(review.ok).toBe(true);
    if (!review.ok) return;
    const reviewed = await applySourceReview({
      vault: root,
      rawPath,
      status: "accepted",
      reason: "Looks good",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: review.data.approval_token,
    });
    expect(reviewed.ok).toBe(true);
  });

  it("rejects empty or invalid typed pages", async () => {
    const { root, rawPath } = vault();
    const empty = await planSourceCompilePublished({
      vault: root,
      rawPath,
      pages: [],
      reason: "none",
      sessionKind: "interactive",
    });
    expect(empty.ok).toBe(false);
    const bad = await planSourceCompilePublished({
      vault: root,
      rawPath,
      pages: ["raw/articles/source.md"],
      reason: "not typed",
      sessionKind: "interactive",
    });
    expect(bad.ok).toBe(false);
  });
});

describe("managed review concurrency", () => {
  it.each(["hold", "ordinary"] as const)("excludes a concurrent %s writer and rejects its stale approval on retry", async (kind) => {
    const { root, rawPath, text } = vault();
    const target = kind === "hold" ? "queries/concurrent.md" : rawPath;
    const body = kind === "hold" ? writeTypedPage(root, target) : text;
    const originalOp = await writeHoldReview(root, target, completeSha256(body));
    const common = { vault: root, sessionKind: "interactive" as const };
    const firstInput = { ...common, originalOperationId: originalOp, rawPath: target, status: "evidence-needed" as const, reason: "First writer" };
    const secondInput = { ...firstInput, status: "accepted" as const, reason: "Second writer" };
    const planner = kind === "hold" ? planPublicationHoldReconciliation : planSourceReview;
    const firstPlan = await planner({ ...firstInput, now: "2026-08-17T01:00:00.000Z" });
    const secondPlan = await planner({ ...secondInput, now: "2026-08-17T02:00:00.000Z" });
    if (!firstPlan.ok || !secondPlan.ok) throw new Error("preview failed");
    const run = kind === "hold" ? runPublicationHoldReconciliation : runSourceReview;
    const command = kind === "hold" ? "sources hold-reconcile" : "sources review";
    const preflight = async () => ({ exitCode: 0, result: ok({ mode: "standalone" as const, mutation_vault: root, git_vault: null, base_oid: null, converged: false, convergence_source: "single-path" as const }) });
    const deps = {
      converge: async () => { throw new Error("unexpected convergence"); },
      syncPeers: () => ({ exitCode: 0, result: ok({ locks: [], stashes: [], stash_audit: [], managed_writers: { count: 0, kinds: [], blocking: false }, blocking: false, humanHint: "no peers" }) }),
    };
    let release!: () => void;
    let entered!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const ready = new Promise<void>((resolve) => { entered = resolve; });
    let secondEntered = false;
    const first = runManagedWriteTransaction({ vault: root, command, allowImmutableRecord: true, preflight, mutate: async () => {
      entered();
      await blocked;
      return run({ ...firstInput, write: true, approve: firstPlan.data.approval_token });
    } }, deps);
    await ready;
    let second;
    try {
      second = await runManagedWriteTransaction({ vault: root, command, allowImmutableRecord: true, preflight, mutate: async () => {
        secondEntered = true;
        return run({ ...secondInput, write: true, approve: secondPlan.data.approval_token });
      } }, deps);
    } finally {
      release();
    }
    const firstResult = await first;
    expect(firstResult.result.ok).toBe(true);
    expect(second.result).toMatchObject({ ok: false, error: "SYNC_LOCK_HELD" });
    expect(secondEntered).toBe(false);
    const retry = await runManagedWriteTransaction({ vault: root, command, allowImmutableRecord: true, preflight, mutate: async () => run({ ...secondInput, write: true, approve: secondPlan.data.approval_token }) }, deps);
    expect(retry.result).toMatchObject({ ok: false, error: kind === "hold" ? "SOURCE_HOLD_RECONCILE_DRIFT" : "APPROVAL_INVALID" });
    const events = await readLogEvents(root);
    expect(events.ok && events.data).toHaveLength(2);
    const listed = await listSourceReviews({ vault: root });
    expect(listed.ok && listed.data.items[0]?.status).toBe("evidence-needed");
  });
});

describe("ordinary review approval safety", () => {
  it("requires a fresh preview for legacy v1 approval tokens", async () => {
    const { root, rawPath, text } = vault();
    const predecessor = await writeHoldReview(root, rawPath, completeSha256(text));
    const input = { vault: root, rawPath, status: "accepted" as const, reason: "Verified", sessionKind: "interactive" as const };
    const plan = await planSourceReview({ ...input, now: "2026-08-17T01:00:00.000Z" });
    if (!plan.ok) throw new Error(plan.error);
    const decoded = decodeSourceActionApproval(plan.data.approval_token);
    if (!decoded.ok) throw new Error(decoded.error);
    expect(decoded.data).toMatchObject({ contract: "source-review/v2", predecessor_operation_id: predecessor });
    const { predecessor_operation_id: _predecessor, ...legacy } = decoded.data;
    const rejected = await applySourceReview({ ...input, approve: encodeSourceActionApproval({ ...legacy, contract: "source-review/v1" }) });
    expect(rejected).toMatchObject({ ok: false, error: "APPROVAL_INVALID" });
    const events = await readLogEvents(root);
    expect(events.ok && events.data).toHaveLength(1);
  });

  it("rejects an approval after a competing review on the same turn", async () => {
    const { root, rawPath, text } = vault();
    await writeHoldReview(root, rawPath, completeSha256(text));
    const input = { vault: root, rawPath, status: "accepted" as const, reason: "Verified", sessionKind: "interactive" as const };
    const stale = await planSourceReview({ ...input, now: "2026-08-17T02:00:00.000Z" });
    if (!stale.ok) throw new Error(stale.error);
    const competing = { ...input, status: "needs-fix" as const, reason: "Corrections needed" };
    const plan = await planSourceReview({ ...competing, now: "2026-08-17T01:00:00.000Z" });
    if (!plan.ok) throw new Error(plan.error);
    const applied = await applySourceReview({ ...competing, approve: plan.data.approval_token });
    if (!applied.ok) throw new Error(applied.error);
    const rejected = await applySourceReview({ ...input, approve: stale.data.approval_token });
    expect(rejected).toMatchObject({ ok: false, error: "APPROVAL_INVALID" });
    const events = await readLogEvents(root);
    expect(events.ok && events.data).toHaveLength(2);
  });

  it.each(["2026-08-16T23:59:59.000Z", "2026-08-17T00:00:00.000Z"])("rejects a review dated %s before or at its predecessor", async (now) => {
    const { root, rawPath, text } = vault();
    await writeHoldReview(root, rawPath, completeSha256(text));
    const plan = await planSourceReview({ vault: root, rawPath, status: "accepted", reason: "Verified", sessionKind: "interactive", now });
    expect(plan).toMatchObject({ ok: false, error: "SOURCE_COMPILE_REVIEW_DRIFT", detail: { occurred_at: "2026-08-17T00:00:00.000Z" } });
  });

  it("replays the latest review idempotently and rejects replay after a successor", async () => {
    const { root, rawPath, text } = vault();
    await writeHoldReview(root, rawPath, completeSha256(text));
    const input = { vault: root, rawPath, status: "evidence-needed" as const, reason: "Pending", sessionKind: "interactive" as const };
    const plan = await planSourceReview({ ...input, now: "2026-08-17T01:00:00.000Z" });
    if (!plan.ok) throw new Error(plan.error);
    const first = await applySourceReview({ ...input, approve: plan.data.approval_token });
    expect(first.ok && first.data.created).toBe(true);
    const replay = await applySourceReview({ ...input, approve: plan.data.approval_token });
    expect(replay.ok && replay.data.created).toBe(false);
    const next = { ...input, status: "accepted" as const, reason: "Resolved" };
    const nextPlan = await planSourceReview({ ...next, now: "2026-08-17T02:00:00.000Z" });
    if (!nextPlan.ok) throw new Error(nextPlan.error);
    const applied = await applySourceReview({ ...next, approve: nextPlan.data.approval_token });
    expect(applied.ok).toBe(true);
    const oldReplay = await applySourceReview({ ...input, approve: plan.data.approval_token });
    expect(oldReplay).toMatchObject({ ok: false, error: "SOURCE_COMPILE_REVIEW_DRIFT" });
  });
});

describe("publication hold reconciliation", () => {
  it("reconciles a held typed page to evidence-needed", async () => {
    const { root } = vault();
    const target = "queries/held.md";
    const text = writeTypedPage(root, target);
    const holdHash = completeSha256(text);
    const originalOp = await writeHoldReview(root, target, holdHash);

    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Need more evidence",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data.raw_path).toBe(target);
    expect(plan.data.original_operation_id).toBe(originalOp);
    expect(plan.data.complete_sha256).toBe(holdHash);

    const applied = await applyPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Need more evidence",
      sessionKind: "interactive",
      actor: "alice",
      hostId: "host-a",
      approve: plan.data.approval_token,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.data.created).toBe(true);

    const events = await readLogEvents(root);
    expect(events.ok).toBe(true);
    if (!events.ok) return;
    const reconciliation = events.data.find((entry) => entry.operation_id === applied.data.operation_id);
    expect(reconciliation?.kind).toBe("source-review");
    expect(reconciliation?.target).toBe(target);
    expect(reconciliation?.metadata).toMatchObject({
      raw_path: target,
      turn_id: plan.data.turn_id,
      status: "evidence-needed",
      hold_origin: "publication-hold",
      reconciles_operation_id: originalOp,
      original_complete_sha256: holdHash,
      complete_sha256: holdHash,
      hold_reasons: ["schema-invalid"],
    });
    expect(events.data.filter((entry) => entry.kind === "source-review")).toHaveLength(2);

    const listed = await listSourceReviews({ vault: root });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.data.items).toHaveLength(1);
    expect(listed.data.items[0]).toMatchObject({
      raw_path: target,
      status: "evidence-needed",
      hold_origin: "publication-hold",
      target_missing: false,
      identity_drift: false,
      reconciles_operation_id: originalOp,
    });
  });

  it.each(["open", "needs-fix", "accepted", "dismissed"] as const)("transitions evidence-needed to %s using the latest reconciliation identity", async (status) => {
    const { root } = vault();
    const target = "queries/lifecycle-original.md";
    const mappedTarget = "queries/lifecycle-current.md";
    const text = writeTypedPage(root, mappedTarget);
    const originalOp = await writeHoldReview(root, target, "a".repeat(64));
    const firstInput = {
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed" as const,
      reason: "Target mapped; evidence pending",
      sessionKind: "interactive" as const,
      mappedTarget,
    };
    const firstPlan = await planPublicationHoldReconciliation({ ...firstInput, now: "2026-08-17T01:00:00.000Z" });
    if (!firstPlan.ok) throw new Error(firstPlan.error);
    const first = await applyPublicationHoldReconciliation({ ...firstInput, approve: firstPlan.data.approval_token });
    if (!first.ok) throw new Error(first.error);

    const nextInput = {
      ...firstInput,
      originalOperationId: first.data.operation_id,
      status,
      reason: "Evidence reviewed",
    };
    const nextPlan = await planPublicationHoldReconciliation({ ...nextInput, now: "2026-08-17T02:00:00.000Z" });
    expect(nextPlan.ok).toBe(true);
    if (!nextPlan.ok) return;
    expect(nextPlan.data.turn_id).toBe(firstPlan.data.turn_id);
    const next = await applyPublicationHoldReconciliation({ ...nextInput, approve: nextPlan.data.approval_token });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const replay = await applyPublicationHoldReconciliation({ ...nextInput, approve: nextPlan.data.approval_token });
    expect(replay.ok && replay.data.created).toBe(false);

    const oldReplay = await applyPublicationHoldReconciliation({ ...firstInput, approve: firstPlan.data.approval_token });
    expect(oldReplay.ok).toBe(false);
    if (!oldReplay.ok) expect(oldReplay.error).toBe("SOURCE_HOLD_RECONCILE_DRIFT");

    const events = await readLogEvents(root);
    if (!events.ok) throw new Error(events.error);
    expect(events.data).toHaveLength(3);
    expect(events.data.find((entry) => entry.operation_id === next.data.operation_id)?.metadata).toMatchObject({
      reconciles_operation_id: first.data.operation_id,
      turn_id: firstPlan.data.turn_id,
      mapped_raw_path: mappedTarget,
      complete_sha256: completeSha256(text),
      status,
    });
    const listed = await listSourceReviews({ vault: root });
    if (!listed.ok) throw new Error(listed.error);
    if (status === "accepted" || status === "dismissed") {
      expect(listed.data.items).toEqual([]);
    } else {
      expect(listed.data.items).toEqual([expect.objectContaining({ status, target_missing: false, identity_drift: false })]);
    }
  });

  it.each(["2026-08-16T23:59:59.000Z", "2026-08-17T00:00:00.000Z"])("rejects a transition timestamp %s that does not follow its predecessor", async (now) => {
    const { root } = vault();
    const target = "queries/chronology.md";
    const text = writeTypedPage(root, target);
    const originalOp = await writeHoldReview(root, target, completeSha256(text));
    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "accepted",
      reason: "Verified",
      sessionKind: "interactive",
      now,
    });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toBe("SOURCE_HOLD_RECONCILE_DRIFT");
    const events = await readLogEvents(root);
    expect(events.ok && events.data).toHaveLength(1);
  });

  it("rejects an approval superseded by another review at the predecessor timestamp", async () => {
    const { root } = vault();
    const target = "queries/equal-timestamp.md";
    const text = writeTypedPage(root, target);
    const originalOp = await writeHoldReview(root, target, completeSha256(text));
    const input = { vault: root, originalOperationId: originalOp, status: "accepted" as const, reason: "Verified", sessionKind: "interactive" as const };
    const plan = await planPublicationHoldReconciliation({ ...input, now: "2026-08-17T01:00:00.000Z" });
    if (!plan.ok) throw new Error(plan.error);
    const competing = await writeLogEvent(root, event({
      operation_id: "f".repeat(64),
      kind: "source-review",
      target,
      metadata: {
        raw_path: target,
        complete_sha256: completeSha256(text),
        turn_id: plan.data.turn_id,
        status: "needs-fix",
        reason: "Competing correction",
        hold_origin: "publication-hold",
      },
    }));
    if (!competing.ok) throw new Error(competing.error);
    const applied = await applyPublicationHoldReconciliation({ ...input, approve: plan.data.approval_token });
    expect(applied.ok).toBe(false);
    if (!applied.ok) expect(applied.error).toBe("SOURCE_HOLD_RECONCILE_DRIFT");
    const events = await readLogEvents(root);
    expect(events.ok && events.data).toHaveLength(2);
  });

  it("rejects a stale transition approval after a competing reconciliation", async () => {
    const { root } = vault();
    const target = "queries/competing.md";
    const text = writeTypedPage(root, target);
    const originalOp = await writeHoldReview(root, target, completeSha256(text));
    const input = { vault: root, originalOperationId: originalOp, status: "evidence-needed" as const, reason: "Pending", sessionKind: "interactive" as const };
    const pending = await planPublicationHoldReconciliation({ ...input, now: "2026-08-17T01:00:00.000Z" });
    if (!pending.ok) throw new Error(pending.error);
    const first = await applyPublicationHoldReconciliation({ ...input, approve: pending.data.approval_token });
    if (!first.ok) throw new Error(first.error);
    const transition = { ...input, originalOperationId: first.data.operation_id, status: "accepted" as const, reason: "Verified" };
    const stale = await planPublicationHoldReconciliation({ ...transition, now: "2026-08-17T02:00:00.000Z" });
    if (!stale.ok) throw new Error(stale.error);
    const competing = { ...transition, status: "needs-fix" as const, reason: "Further corrections" };
    const competingPlan = await planPublicationHoldReconciliation({ ...competing, now: "2026-08-17T01:30:00.000Z" });
    if (!competingPlan.ok) throw new Error(competingPlan.error);
    const applied = await applyPublicationHoldReconciliation({ ...competing, approve: competingPlan.data.approval_token });
    if (!applied.ok) throw new Error(applied.error);
    const rejected = await applyPublicationHoldReconciliation({ ...transition, approve: stale.data.approval_token });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toBe("SOURCE_HOLD_RECONCILE_DRIFT");
    const listed = await listSourceReviews({ vault: root });
    expect(listed.ok && listed.data.items[0]?.status).toBe("needs-fix");
  });

  it("reports hash drift before reconciliation and clears it after binding the current hash", async () => {
    const { root } = vault();
    const target = "queries/drift-hash.md";
    const firstText = writeTypedPage(root, target, "First\n");
    const holdHash = completeSha256(firstText);
    const originalOp = await writeHoldReview(root, target, holdHash);

    const secondText = writeTypedPage(root, target, "Second\n");
    const before = await listSourceReviews({ vault: root });
    expect(before.ok).toBe(true);
    if (!before.ok) return;
    expect(before.data.items[0]).toMatchObject({ identity_drift: true, target_missing: false });

    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Rebind current page",
      sessionKind: "interactive",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data.complete_sha256).toBe(completeSha256(secondText));
    await applyPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Rebind current page",
      sessionKind: "interactive",
      approve: plan.data.approval_token,
    });

    const after = await listSourceReviews({ vault: root });
    expect(after.ok).toBe(true);
    if (!after.ok) return;
    expect(after.data.items[0]).toMatchObject({
      identity_drift: false,
      reconciles_operation_id: originalOp,
    });
  });

  it("reconciles a missing hold target through an explicit mapped typed page", async () => {
    const { root } = vault();
    const target = "queries/original.md";
    const mapped = "queries/mapped.md";
    const mappedText = writeTypedPage(root, mapped);
    const originalOp = await writeHoldReview(root, target, "a".repeat(64));

    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Target moved",
      sessionKind: "interactive",
      mappedTarget: mapped,
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data.mapped_raw_path).toBe(mapped);
    expect(plan.data.complete_sha256).toBe(completeSha256(mappedText));

    const applied = await applyPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Target moved",
      sessionKind: "interactive",
      mappedTarget: mapped,
      approve: plan.data.approval_token,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const events = await readLogEvents(root);
    expect(events.ok).toBe(true);
    if (!events.ok) return;
    const reconciliation = events.data.find((entry) => entry.operation_id === applied.data.operation_id);
    expect(reconciliation?.metadata).toMatchObject({
      raw_path: target,
      mapped_raw_path: mapped,
      complete_sha256: completeSha256(mappedText),
    });
    expect(reconciliation?.metadata.target_missing).toBeUndefined();

    const listed = await listSourceReviews({ vault: root });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.data.items[0]).toMatchObject({
      raw_path: target,
      mapped_raw_path: mapped,
      target_missing: false,
      identity_drift: false,
    });
  });

  it("requires an explicit missing-target acknowledgement when the hold target is gone", async () => {
    const { root } = vault();
    const target = "queries/missing.md";
    const originalOp = await writeHoldReview(root, target, "a".repeat(64), { holdOrigin: false });

    const rejected = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Missing target",
      sessionKind: "interactive",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toBe("SOURCE_HOLD_RECONCILE_TARGET_MISSING");

    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Missing target acknowledged",
      sessionKind: "interactive",
      targetMissing: true,
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.data.target_missing).toBe(true);
    expect(plan.data.complete_sha256).toBeUndefined();

    const applied = await applyPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Missing target acknowledged",
      sessionKind: "interactive",
      targetMissing: true,
      approve: plan.data.approval_token,
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const events = await readLogEvents(root);
    expect(events.ok).toBe(true);
    if (!events.ok) return;
    const reconciliation = events.data.find((entry) => entry.operation_id === applied.data.operation_id);
    expect(reconciliation?.metadata.target_missing).toBe(true);
    expect(reconciliation?.metadata.complete_sha256).toBeUndefined();

    const listed = await listSourceReviews({ vault: root });
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.data.items[0]).toMatchObject({
      raw_path: target,
      hold_origin: "publication-hold",
      target_missing: true,
      identity_drift: false,
    });
  });

  it("rejects a stale approval after the page hash changes", async () => {
    const { root } = vault();
    const target = "queries/stale.md";
    const firstText = writeTypedPage(root, target, "First\n");
    const originalOp = await writeHoldReview(root, target, completeSha256(firstText));
    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Bind first",
      sessionKind: "interactive",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    writeTypedPage(root, target, "Second\n");
    const applied = await applyPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Bind first",
      sessionKind: "interactive",
      approve: plan.data.approval_token,
    });
    expect(applied.ok).toBe(false);
    if (!applied.ok) expect(applied.error).toBe("APPROVAL_INVALID");
  });

  it("rejects reconciling an original operation after a later different review", async () => {
    const { root } = vault();
    const target = "queries/superseded.md";
    const holdHash = "a".repeat(64);
    const originalOp = await writeHoldReview(root, target, holdHash);
    await writeHoldReview(root, target, holdHash, {
      occurredAt: "2026-08-17T00:30:00.000Z",
      status: "needs-fix",
    });

    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Late reconciliation",
      sessionKind: "interactive",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toBe("SOURCE_HOLD_RECONCILE_DRIFT");
  });

  it("rejects non-hold and unknown operations", async () => {
    const { root, rawPath } = vault();
    const claimOp = operationId("source-compile-claimed", ["claim"]);
    const claimEvent = await writeLogEvent(root, {
      schema: "skillwiki-log-event/v1",
      operation_id: claimOp,
      occurred_at: "2026-08-17T00:00:00.000Z",
      host_id: "test-host",
      actor: "tester",
      kind: "source-compile-claimed",
      target: rawPath,
      note: "claim",
      metadata: {
        raw_path: rawPath,
        complete_sha256: "b".repeat(64),
        expires_at: "2026-08-17T02:00:00.000Z",
        turn_id: "c".repeat(64),
        reason: "claim",
      },
    });
    expect(claimEvent.ok).toBe(true);
    const claimPlan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: claimOp,
      status: "evidence-needed",
      reason: "not a hold",
      sessionKind: "interactive",
    });
    expect(claimPlan.ok).toBe(false);
    if (!claimPlan.ok) expect(claimPlan.error).toBe("SOURCE_HOLD_RECONCILE_NOT_HOLD");

    const plainOp = operationId("source-review", ["plain"]);
    const plainEvent = await writeLogEvent(root, {
      schema: "skillwiki-log-event/v1",
      operation_id: plainOp,
      occurred_at: "2026-08-17T00:05:00.000Z",
      host_id: "test-host",
      actor: "tester",
      kind: "source-review",
      target: "queries/plain.md",
      note: "plain review",
      metadata: {
        raw_path: "queries/plain.md",
        turn_id: "d".repeat(64),
        status: "open",
        reason: "plain review",
      },
    });
    expect(plainEvent.ok).toBe(true);
    const plainPlan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: plainOp,
      status: "evidence-needed",
      reason: "not a hold",
      sessionKind: "interactive",
    });
    expect(plainPlan.ok).toBe(false);
    if (!plainPlan.ok) expect(plainPlan.error).toBe("SOURCE_HOLD_RECONCILE_NOT_HOLD");

    const unknownPlan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: "e".repeat(64),
      status: "evidence-needed",
      reason: "unknown",
      sessionKind: "interactive",
    });
    expect(unknownPlan.ok).toBe(false);
    if (!unknownPlan.ok) expect(unknownPlan.error).toBe("SOURCE_HOLD_RECONCILE_NOT_FOUND");
  });

  it("replays idempotently without creating a second reconciliation event", async () => {
    const { root } = vault();
    const target = "queries/replay.md";
    const text = writeTypedPage(root, target);
    const originalOp = await writeHoldReview(root, target, completeSha256(text));
    const plan = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "Replay",
      sessionKind: "interactive",
      now: "2026-08-17T01:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const input = {
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed" as const,
      reason: "Replay",
      sessionKind: "interactive" as const,
      approve: plan.data.approval_token,
    };
    const first = await applyPublicationHoldReconciliation(input);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.created).toBe(true);
    const second = await applyPublicationHoldReconciliation(input);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.data.created).toBe(false);
    expect(second.data.operation_id).toBe(first.data.operation_id);
    expect(second.data.event_path).toBe(first.data.event_path);

    const events = await readLogEvents(root);
    expect(events.ok).toBe(true);
    if (!events.ok) return;
    expect(events.data.filter((entry) => entry.kind === "source-review")).toHaveLength(2);
  });

  it("requires an interactive session and a reason", async () => {
    const { root } = vault();
    const target = "queries/session.md";
    const text = writeTypedPage(root, target);
    const originalOp = await writeHoldReview(root, target, completeSha256(text));
    const headless = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "headless",
      sessionKind: "headless",
    });
    expect(headless.ok).toBe(false);
    if (!headless.ok) expect(headless.error).toBe("SOURCE_COMPILE_SESSION_KIND");
    const noReason = await planPublicationHoldReconciliation({
      vault: root,
      originalOperationId: originalOp,
      status: "evidence-needed",
      reason: "   ",
      sessionKind: "interactive",
    });
    expect(noReason.ok).toBe(false);
    if (!noReason.ok) expect(noReason.error).toBe("SOURCE_COMPILE_INVALID");
  });

  it("still rejects planSourceReview for typed-page paths", async () => {
    const { root } = vault();
    const review = await planSourceReview({
      vault: root,
      rawPath: "queries/held.md",
      status: "accepted",
      reason: "typed pages need hold reconciliation",
      sessionKind: "interactive",
    });
    expect(review.ok).toBe(false);
    if (!review.ok) expect(review.error).toBe("RAW_PATH_OUTSIDE_LAYER");
  });
});
