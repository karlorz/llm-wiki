import { frozenVaultWriteRefusal } from "./utils/frozen-vault-write.js";
import { resolveSkillwikiHome } from "./utils/home.js";
import { join } from "node:path";
import { Command } from "commander";
import type { Result, ErrResult } from "@skillwiki/shared";
import { ExitCode, err, ok, resolveSessionKind } from "@skillwiki/shared";
import { printJson, printHuman } from "./utils/output.js";
import { healthLintDetailHints, lintDetailHints } from "./utils/lint-detail-hints.js";
import { getDeprecatedWarnings } from "./utils/deprecation.js";
import { runHash } from "./commands/hash.js";
import { runFetchGuard } from "./commands/fetch-guard.js";
import { runValidate } from "./commands/validate.js";
import { runGraphBuild } from "./commands/graph.js";
import { runEval } from "./commands/eval.js";
import { runOverlap } from "./commands/overlap.js";
import { runOrphans } from "./commands/orphans.js";
import { runAudit } from "./commands/audit.js";
import { runInstall } from "./commands/install.js";
import { runPath } from "./commands/path.js";
import { runLang } from "./commands/lang.js";
import { runInit } from "./commands/init.js";
import { runLinks } from "./commands/links.js";
import { runTagAudit } from "./commands/tag-audit.js";
import { runIndexCheck } from "./commands/index-check.js";
import { runIndexRebuild } from "./commands/index-rebuild.js";
import { runDerivedConflictResolution } from "./commands/derived-conflicts.js";
import { runLogMaterialize } from "./commands/log-materialize.js";
import { runLogMigrateLegacy } from "./commands/log-migrate-legacy.js";
import { runProjectionsMaterialize } from "./commands/projections-materialize.js";
import { runProjectionsRepairLegacy } from "./commands/projections-repair-legacy.js";
import { runStale } from "./commands/stale.js";
import { runClaim } from "./commands/claim.js";
import { runPagesize } from "./commands/pagesize.js";
import { runLogRotate } from "./commands/log-rotate.js";
import { runLogAppend } from "./commands/log-append.js";
import { runWorkComplete } from "./commands/work-complete.js";
import { runWorkValidate } from "./commands/work-validate.js";
import { runLint } from "./commands/lint.js";
import { runHealth, type SyncMode } from "./commands/health.js";
import { runConfigGet, runConfigSet, runConfigList, runConfigPath } from "./commands/config.js";
import { runDoctor } from "./commands/doctor.js";
import { runClipOutboxStatus, runClipOutboxInstall, runClipOutboxWatch, runClipOutboxMirrorWatch } from "./commands/clip-outbox.js";
import { runConnect, CONNECT_DESCRIPTION } from "./commands/connect.js";
import { runArchive } from "./commands/archive.js";
import { runRemove } from "./commands/remove.js";
import { runDrift } from "./commands/drift.js";
import { runDedup } from "./commands/dedup.js";
import { runMigrateCitations } from "./commands/migrate-citations.js";
import { runFrontmatterFix } from "./commands/frontmatter-fix.js";
import { runUpdate } from "./commands/update.js";
import { runSelfUpdate } from "./commands/self-update.js";
import { runTranscripts } from "./commands/transcripts.js";
import { runProjectIndex } from "./commands/project-index.js";
import { runClaimsAudit } from "./commands/claims-audit.js";
import { runCompound, runCompoundList, runCompoundDelete } from "./commands/compound.js";
import { runObserve } from "./commands/observe.js";
import { runSessionBrief } from "./commands/session-brief.js";
import { runMemoryImport, runMemoryIndex, runMemoryRecall, runMemoryReview, runMemoryTopics } from "./commands/memory.js";
import { runIngest } from "./commands/ingest.js";
import { runTagSync } from "./commands/tag-sync.js";
import { runTagReconcile } from "./commands/tag-reconcile.js";
import { runPagePublish } from "./commands/page-publish.js";
import { runPageRenderHtml } from "./commands/page-render-html.js";
import { runProjectPagePublish } from "./commands/project-page-publish.js";
import { runSyncStatus, runSyncPush, runSyncPull, runSyncLock, runSyncUnlock, runSyncPeers, runSyncLintDelta } from "./commands/sync.js";
import { runSyncRefresh, defaultReadPage, requestSnapshotViaMcp, snapshotStatusViaMcp } from "./sync-refresh/refresh.js";
import { defaultInventory, eventsUrlFromMcp, startMarkdownMirrorWatcher } from "./sync-refresh/watcher.js";
import { resolveMcpAuthEnv } from "./utils/mcp-auth-env.js";
import { assertFrozenMirror } from "./sync-refresh/materialize.js";
import { runSyncJournalList, runSyncJournalClearStale } from "./commands/sync-journal.js";
import { runSnapshotMaintenanceDryRun, runSnapshotMaintenanceExecute, runProjectionConflictRepairDryRun, runProjectionConflictRepairExecute } from "./commands/snapshot-maintenance.js";
import { getCliSessionId } from "./utils/sync-lock.js";
import { runBackupSync, runBackupRestore } from "./commands/backup.js";
import { runStatus } from "./commands/status.js";
import { runCopyStatusCommand } from "./commands/copy-status.js";
import { runSeed } from "./commands/seed.js";
import { runCanvasGenerate } from "./commands/canvas.js";
import { runQuery } from "./commands/query.js";
import { runVectorsRebuild, runVectorsStatus } from "./commands/vectors.js";
import { runVectorsReindexPage } from "./commands/vectors-reindex-page.js";
import { runVectorsPrunePage } from "./commands/vectors-prune-page.js";
import { runSourcesPending } from "./commands/sources.js";
import { runSourcesSkipped } from "./commands/sources-skipped.js";
import { runSourceDisposition } from "./commands/source-disposition.js";
import {
  runPublicationHoldReconciliation,
  runSourceCompileClaim,
  runSourceCompilePublished,
  runSourceCompileRelease,
  runSourceCompileStatus,
  runSourceReview,
  runSourceReviews,
} from "./commands/source-compile.js";
import { runSourceDisposal } from "./commands/source-disposal.js";
import { runIndexLinkFormat } from "./commands/index-link-format.js";
import { runTopicMapCheck } from "./commands/topic-map-check.js";
import { loadFleetManifestAndHost, runFleetContext, runFleetValidate, snapshotterAliasForLocalHost } from "./commands/fleet.js";
import { runFleetHealth } from "./commands/fleet-health.js";
import { resolveRuntimePath } from "./utils/wiki-path.js";
import { postCommit } from "./utils/auto-commit.js";
import { triggerAutoUpdate } from "./utils/auto-update.js";
import { parseDotenvFile } from "./utils/dotenv.js";
import { configPath } from "./commands/config.js";
import { readCliPackageJson } from "./utils/package-info.js";
import { runSkillwikiMcpStdio } from "./mcp/server.js";
import { runMcpAuthIssueHost } from "./commands/mcp-auth.js";
import { guardProtectedVaultWrite } from "./utils/protected-vault-write-guard.js";
import { runWritePreflightCommand } from "./commands/write-preflight.js";
import { evaluateDirtyVolumeGate } from "./utils/vault-write-gates.js";

const pkg = readCliPackageJson();

const program = new Command();
program.name("skillwiki").description("Deterministic helpers for CodeWiki skills").version(pkg.version);
program.option("--human", "render terminal-readable output instead of JSON");

interface EmitOptions<T> {
  postCommit?: boolean;
  humanDetailHints?: (data: T) => readonly string[];
}

async function emit<T>(r: { exitCode: number; result: Result<T> }, vault?: string, opts?: EmitOptions<T>): Promise<never> {
  if (program.opts().human) {
    const detailHints = r.result.ok ? opts?.humanDetailHints?.(r.result.data) : undefined;
    printHuman(r.result, { detailHints });
  } else {
    printJson(r.result);
  }
  if (vault && opts?.postCommit !== false) await postCommit(vault, r.exitCode);
  await new Promise<void>((resolve, reject) => {
    process.stdout.write("", (error) => error ? reject(error) : resolve());
  });
  process.exit(r.exitCode);
}

/**
 * M1 dirty-volume gate for non-hygiene mutations.
 * Set SKILLWIKI_SKIP_DIRTY_GATE=1 or SKILLWIKI_DIRTY_THRESHOLD to override.
 */
function dirtyVolumeBlock(
  vault: string,
  command: string,
): { exitCode: number; result: Result<unknown> } | null {
  if (process.env.SKILLWIKI_SKIP_DIRTY_GATE === "1") return null;
  const thrRaw = process.env.SKILLWIKI_DIRTY_THRESHOLD;
  const threshold = thrRaw != null && thrRaw !== "" ? Number(thrRaw) : undefined;
  const gate = evaluateDirtyVolumeGate({
    vault,
    command,
    threshold: Number.isFinite(threshold as number) ? (threshold as number) : undefined,
  });
  if (gate.allowed) return null;
  return {
    exitCode: ExitCode.PREFLIGHT_FAILED,
    result: {
      ok: false,
      error: gate.code,
      detail: {
        reason: gate.reason,
        report: gate.report,
        humanHint: gate.humanHint,
      },
    },
  };
}

async function emitGuardedVaultWrite<T>(
  vault: string,
  command: string,
  run: () => Promise<{ exitCode: number; result: Result<T> }> | { exitCode: number; result: Result<T> },
  opts?: EmitOptions<T>
): Promise<never> {
  const frozen = frozenVaultWriteRefusal(vault, command);
  if (frozen) return emit(frozen, undefined, { postCommit: false });
  const guard = await guardProtectedVaultWrite({
    vault,
    command,
    env: process.env,
    home: resolveSkillwikiHome(),
    cwd: process.cwd(),
    osHostname: process.env.HOSTNAME,
    user: process.env.USER,
  });
  if (guard.blocked) {
    return emit({ exitCode: guard.exitCode, result: guard.result }, undefined, { postCommit: false });
  }
  const dirty = dirtyVolumeBlock(vault, command);
  if (dirty) {
    return emit(dirty as { exitCode: number; result: Result<T> }, undefined, { postCommit: false });
  }
  return emit(await run(), vault, opts);
}

/**
 * Protected-vault guard + managed-write preflight/lock for mutating CLI writes.
 * Rejects immutable-record mode in Release A via runManagedWriteTransaction.
 * Also enforces M1 dirty-volume write gate for non-hygiene commands.
 */
async function emitManagedVaultWrite<T>(
  vault: string,
  command: string,
  mutate: (receipt: import("./utils/managed-write-preflight.js").ManagedWriteReceipt) =>
    Promise<{ exitCode: number; result: Result<T> }> | { exitCode: number; result: Result<T> },
  opts?: { postCommit?: boolean; allowImmutableRecord?: boolean; convergenceVault?: string },
): Promise<never> {
  const frozen = frozenVaultWriteRefusal(vault, command);
  if (frozen) return emit(frozen, undefined, { postCommit: false });
  const guard = await guardProtectedVaultWrite({
    vault,
    command,
    env: process.env,
    home: resolveSkillwikiHome(),
    cwd: process.cwd(),
    osHostname: process.env.HOSTNAME,
    user: process.env.USER,
  });
  if (guard.blocked) {
    return emit({ exitCode: guard.exitCode, result: guard.result }, undefined, { postCommit: false });
  }
  const dirty = dirtyVolumeBlock(vault, command);
  if (dirty) {
    return emit(dirty as { exitCode: number; result: Result<T> }, undefined, { postCommit: false });
  }
  const { runManagedWriteTransaction } = await import("./utils/managed-write-preflight.js");
  const run = await runManagedWriteTransaction({
    vault,
    command,
    allowImmutableRecord: opts?.allowImmutableRecord === true,
    convergenceVault: opts?.convergenceVault,
    env: process.env,
    home: resolveSkillwikiHome(),
    cwd: process.cwd(),
    osHostname: process.env.HOSTNAME,
    user: process.env.USER,
    mutate: async (receipt) => await mutate(receipt),
  });
  return emit(run, vault, opts);
}

program.command("hash <file>").description("compute SHA-256 hash of a vault page body").action(async (file) => emit(await runHash({ file })));

program.command("fetch-guard <url>").description("check if a URL passes fetch guard rules and sanitize secrets").action(async (url) => emit(await runFetchGuard({ url })));

program
  .command("validate <file>")
  .description("validate vault page frontmatter against its detected schema")
  .option("--apply", "auto-update vault index.md and log.md after successful validation", false)
  .option("--vault <dir>", "vault root directory (required with --apply)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (file, opts) => {
    let vault: string | undefined;
    if (opts.apply) {
      const v = await resolveVaultArg(opts.vault, opts.wiki);
      if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
      else vault = v.vault;
    }
    if (opts.apply && vault) {
      return emitManagedVaultWrite(vault, "validate --apply", () => runValidate({ file, apply: true, vault }), undefined);
    }
    emit(await runValidate({ file, apply: !!opts.apply, vault }), vault);
  });

program
  .command("graph")
  .description("graph subcommands")
  .command("build <vault>")
  .option("--out <path>", "graph output path (default: <vault>/.skillwiki/graph.json)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const out = opts.out ?? join(vault, ".skillwiki", "graph.json");
    return emitGuardedVaultWrite(vault, "graph build", () => runGraphBuild({ vault, out }));
  });

const canvasCmd = program.command("canvas").description("manage Obsidian canvas files");

canvasCmd
  .command("generate [vault]")
  .description("generate .canvas from graph.json")
  .option("--graph-path <path>", "explicit path to graph.json")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(v.vault, "canvas generate", () => runCanvasGenerate({ vault: v.vault, graphPath: opts.graphPath }));
  });

program
  .command("eval [vault]")
  .description("produce an aggregate per-page vault health score")
  .option("--base <git-ref>", "compare health against a base git ref")
  .option("--top <n>", "number of worst pages to report", (s) => parseInt(s, 10), 10)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runEval({ vault: v.vault, baseRef: opts.base, top: opts.top }), v.vault, { postCommit: false });
  });

program
  .command("overlap [vault]")
  .description("detect typed-knowledge pages that share the same raw sources")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runOverlap({ vault: v.vault }), v.vault);
  });

program
  .command("query <text> [vault]")
  .description("score and rank vault pages by relevance to a query")
  .option("--limit <n>", "max results to return", (s) => parseInt(s, 10), 10)
  .option("--include-pending", "include a separate pending-evidence channel")
  .option("--scope <scope>", "typed, work, or all (default typed)")
  .option("--hybrid", "RRF-fuse 4-signal ranks with the local TF-IDF cache")
  .option("--wiki <name>", "wiki profile name")
  .action(async (text, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runQuery({
      text,
      vault: v.vault,
      limit: opts.limit,
      includePending: opts.includePending,
      hybrid: opts.hybrid,
      scope: opts.scope,
    }), v.vault, { postCommit: false });
  });

const sourcesCmd = program.command("sources").description("inspect raw-source lifecycle state");

sourcesCmd
  .command("pending [vault]")
  .description("list captured articles and papers awaiting typed integration")
  .option("--since <date>", "include sources captured on or after YYYY-MM-DD")
  .option("--older-than <days>", "include sources at least this many days old", (s) => parseInt(s, 10))
  .option("--match <text>", "literal title, URL, or path match")
  .option("--ingested-by <channel>", "manual, wiki-ingest, proj-work, or unknown")
  .option("--scope <scope>", "articles, papers, or all", "all")
  .option("--sort <order>", "newest or oldest", "newest")
  .option("--limit <n>", "max items to return", (s) => parseInt(s, 10), 50)
  .option("--all", "return the complete matching inventory")
  .option("--include-integrated", "also return actively integrated sources")
  .option("--include-archived", "also return raw/archived sources")
  .option("--include-duplicates", "also return raw/duplicates sources")
  .option("--include-legacy-archived", "also return legacy _archive/raw sources")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runSourcesPending({
      vault: v.vault,
      since: opts.since,
      olderThan: opts.olderThan,
      match: opts.match,
      ingestedBy: opts.ingestedBy,
      scope: opts.scope,
      sort: opts.sort,
      limit: opts.limit,
      all: opts.all,
      includeIntegrated: opts.includeIntegrated,
      includeArchived: opts.includeArchived,
      includeDuplicates: opts.includeDuplicates,
      includeLegacyArchived: opts.includeLegacyArchived,
    }), v.vault, { postCommit: false });
  });

sourcesCmd
  .command("skipped [vault]")
  .description("list raw source files silently skipped by the source lifecycle")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runSourcesSkipped({ vault: v.vault }), v.vault, { postCommit: false });
  });

sourcesCmd
  .command("disposition <raw-path> [vault]")
  .description("record an append-only editorial decision for an exact raw source")
  .requiredOption("--status <status>", "reviewed-no-op, deferred, duplicate, out-of-scope, superseded, or reopened")
  .requiredOption("--reason <text>", "editorial reason")
  .option("--review-after <date>", "future review date for deferred")
  .option("--duplicate-of <raw-path>", "canonical exact raw path for duplicate")
  .option("--write", "write the approved disposition event")
  .option("--approve <token>", "approve the exact state-bound disposition plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (rawPath, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runSourceDisposition({
      vault: v.vault,
      rawPath,
      status: opts.status,
      reason: opts.reason,
      reviewAfter: opts.reviewAfter,
      duplicateOf: opts.duplicateOf,
      write: false,
    }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources disposition",
      (receipt) => runSourceDisposition({
        vault: v.vault,
        rawPath,
        status: opts.status,
        reason: opts.reason,
        reviewAfter: opts.reviewAfter,
        duplicateOf: opts.duplicateOf,
        write: true,
        approve: opts.approve,
      }),
      { allowImmutableRecord: true },
    );
  });

function cliSessionKind() {
  return resolveSessionKind({
    env: process.env,
    noTty: process.stdin.isTTY !== true,
  }).data.kind;
}

const compileCmd = sourcesCmd.command("compile").description("attended pending-source compile turns");
compileCmd
  .command("claim <raw-path> [vault]")
  .description("claim one pending raw article or paper for an attended compile turn")
  .requiredOption("--reason <text>", "why this source is being compiled")
  .option("--write", "write the approved claim event")
  .option("--approve <token>", "approve the exact state-bound claim plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (rawPath, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runSourceCompileClaim({
      vault: v.vault,
      rawPath,
      reason: opts.reason,
      sessionKind: cliSessionKind(),
      write: false,
    }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources compile claim",
      () => runSourceCompileClaim({
        vault: v.vault,
        rawPath,
        reason: opts.reason,
        sessionKind: cliSessionKind(),
        write: true,
        approve: opts.approve,
      }),
      { allowImmutableRecord: true },
    );
  });
compileCmd
  .command("release <raw-path> [vault]")
  .description("release an attended compile claim")
  .requiredOption("--reason <text>", "why the claim is released")
  .option("--write", "write the approved release event")
  .option("--approve <token>", "approve the exact state-bound release plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (rawPath, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runSourceCompileRelease({
      vault: v.vault,
      rawPath,
      reason: opts.reason,
      sessionKind: cliSessionKind(),
      write: false,
    }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources compile release",
      () => runSourceCompileRelease({
        vault: v.vault,
        rawPath,
        reason: opts.reason,
        sessionKind: cliSessionKind(),
        write: true,
        approve: opts.approve,
      }),
      { allowImmutableRecord: true },
    );
  });
compileCmd
  .command("published <raw-path> [vault]")
  .description("record typed pages published from a pending raw source and open a review")
  .requiredOption("--pages <paths>", "comma-separated typed page paths")
  .requiredOption("--reason <text>", "compile-turn closeout reason")
  .option("--write", "write the approved published and review-open events")
  .option("--approve <token>", "approve the exact state-bound publish plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (rawPath, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    const pages = String(opts.pages).split(",").map((page: string) => page.trim()).filter(Boolean);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runSourceCompilePublished({
      vault: v.vault,
      rawPath,
      pages,
      reason: opts.reason,
      sessionKind: cliSessionKind(),
      write: false,
    }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources compile published",
      () => runSourceCompilePublished({
        vault: v.vault,
        rawPath,
        pages,
        reason: opts.reason,
        sessionKind: cliSessionKind(),
        write: true,
        approve: opts.approve,
      }),
      { allowImmutableRecord: true },
    );
  });
compileCmd
  .command("status [vault]")
  .description("list compiling, review-open, and expired-claim compile turns")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runSourceCompileStatus({ vault: v.vault }), v.vault, { postCommit: false });
  });

sourcesCmd
  .command("review <raw-path> [vault]")
  .description("record a post-compile review decision for one compile turn")
  .requiredOption("--status <status>", "open, accepted, needs-fix, dismissed, or evidence-needed")
  .requiredOption("--reason <text>", "review reason")
  .option("--write", "write the approved review event")
  .option("--approve <token>", "approve the exact state-bound review plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (rawPath, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runSourceReview({
      vault: v.vault,
      rawPath,
      status: opts.status,
      reason: opts.reason,
      sessionKind: cliSessionKind(),
      write: false,
    }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources review",
      () => runSourceReview({
        vault: v.vault,
        rawPath,
        status: opts.status,
        reason: opts.reason,
        sessionKind: cliSessionKind(),
        write: true,
        approve: opts.approve,
      }),
      { allowImmutableRecord: true },
    );
  });

sourcesCmd
  .command("hold-reconcile [vault]")
  .description("reconcile a publication-hold review by its latest review operation id")
  .requiredOption("--operation-id <id>", "latest publication-hold source-review operation id (including a prior reconciliation)")
  .requiredOption("--status <status>", "open, accepted, needs-fix, dismissed, or evidence-needed")
  .requiredOption("--reason <text>", "reconciliation reason")
  .option("--mapped-target <typed-path>", "explicit typed page path for a missing or renamed hold target")
  .option("--target-missing", "acknowledge that the original hold target is missing", false)
  .option("--write", "write the approved reconciliation event")
  .option("--approve <token>", "approve the exact state-bound reconciliation plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runPublicationHoldReconciliation({
      vault: v.vault,
      originalOperationId: opts.operationId,
      status: opts.status,
      reason: opts.reason,
      sessionKind: cliSessionKind(),
      mappedTarget: opts.mappedTarget,
      targetMissing: opts.targetMissing,
      write: false,
    }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources hold-reconcile",
      () => runPublicationHoldReconciliation({
        vault: v.vault,
        originalOperationId: opts.operationId,
        status: opts.status,
        reason: opts.reason,
        sessionKind: cliSessionKind(),
        mappedTarget: opts.mappedTarget,
        targetMissing: opts.targetMissing,
        write: true,
        approve: opts.approve,
      }),
      { allowImmutableRecord: true },
    );
  });

sourcesCmd
  .command("reviews [vault]")
  .description("list open, needs-fix, or evidence-needed reviews")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runSourceReviews({ vault: v.vault }), v.vault, { postCommit: false });
  });

sourcesCmd
  .command("dispose <raw-path> [vault]")
  .description("permanently delete one exact raw object after an attended approved preview")
  .requiredOption("--reason <text>", "permanent-disposal reason")
  .option("--write", "apply the approved exact-target disposal")
  .option("--approve <token>", "approve the exact state-bound disposal plan")
  .option("--wiki <name>", "wiki profile name")
  .action(async (rawPath, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.write) emit(await runSourceDisposal({ vault: v.vault, rawPath, reason: opts.reason, write: false }), v.vault, { postCommit: false });
    else return emitManagedVaultWrite(
      v.vault,
      "sources dispose",
      () => runSourceDisposal({
        vault: v.vault,
        rawPath,
        reason: opts.reason,
        write: true,
        approve: opts.approve,
        attended: process.stdin.isTTY === true && process.stdout.isTTY === true,
      }),
      { allowImmutableRecord: true },
    );
  });

program
  .command("orphans [vault]")
  .description("find pages not referenced by any other page")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => emit(await runOrphans({
    vault,
    envValue: process.env.WIKI_PATH,
    home: resolveSkillwikiHome(),
    wiki: opts.wiki,
    cwd: process.cwd(),
  })));

program.command("audit <file>").description("audit citation markers and source provenance for a vault page").action(async (file) => emit(await runAudit({ file })));

program
  .command("install")
  .description("install skillwiki SKILL.md files into ~/.claude/skills/")
  .option("--target <dir>", "target install directory", `${resolveSkillwikiHome()}/.claude/skills/`)
  .option("--dry-run", "preview only", false)
  .option("--skills-root <dir>", "source skills directory (defaults to packaged)")
  .option("--symlink", "create symlinks instead of copies (dev mode — edits to source are immediately visible)", false)
  .option("--force", "install CLI copies even when the skillwiki@llm-wiki plugin channel is active", false)
  .action(async (opts) => {
    const skillsRoot = opts.skillsRoot ?? new URL("../skills/", import.meta.url).pathname;
    emit(await runInstall({ skillsRoot, target: opts.target, dryRun: !!opts.dryRun, symlink: !!opts.symlink, home: resolveSkillwikiHome(), force: !!opts.force }));
  });

program
  .command("path")
  .description("show the resolved vault path")
  .option("--vault <dir>", "explicit vault override (runtime)")
  .option("--target <dir>", "explicit target override (init-time)")
  .option("--wiki <name>", "wiki profile name")
  .option("--init-time", "use init-time chain instead of runtime", false)
  .option("--explain", "include resolution chain in output", false)
  .option("--plain", "print only the vault path (no JSON wrapper)", false)
  .action(async (opts) => {
    const initTime = !!opts.initTime;
    const flag = initTime ? opts.target : opts.vault;
    const r = await runPath({
      flag,
      envValue: process.env.WIKI_PATH,
      home: resolveSkillwikiHome(),
      initTime,
      wiki: opts.wiki,
      cwd: process.cwd(),
      explain: !!opts.explain,
      plain: !!opts.plain,
    });
    // Presentation stays at the path command — stdout is exactly the path when --plain.
    if (opts.plain && r.result.ok) {
      process.stdout.write(`${r.result.data.path}\n`);
      process.exit(r.exitCode);
    }
    emit(r);
  });

program
  .command("lang")
  .description("get or set the vault language")
  .option("--lang <code>", "explicit language override")
  .option("--explain", "include resolution chain in output", false)
  .action(async (opts) => {
    emit(await runLang({
      flag: opts.lang,
      envValue: process.env.WIKI_LANG,
      home: resolveSkillwikiHome(),
      explain: !!opts.explain
    }));
  });

program
  .command("init")
  .description("bootstrap a new vault with SCHEMA.md, index.md, log.md")
  .option("--target <dir>", "explicit target directory")
  .requiredOption("--domain <text>", "knowledge domain seed")
  .option("--taxonomy <csv>", "comma-separated tag list")
  .option("--lang <code>", "output language (BCP 47 or alias)")
  .option("--force", "override existing target / env conflict", false)
  .option("--no-env", "skip writing ~/.skillwiki/.env")
  .option("--profile <name>", "write as named wiki profile instead of WIKI_PATH")
  .option("--no-gitignore", "skip writing the vault .gitignore hygiene template")
  .option("--write-gitignore", "merge hygiene .gitignore only (existing vault; does not rewrite SCHEMA.md)", false)
  .action(async (opts) => {
    const templates = new URL("../templates/", import.meta.url).pathname;
    const taxonomy = typeof opts.taxonomy === "string"
      ? opts.taxonomy.split(",").map((s: string) => s.trim()).filter((s: string) => s.length > 0)
      : undefined;
    emit(await runInit({
      flag: opts.target,
      envValue: process.env.WIKI_PATH,
      home: resolveSkillwikiHome(),
      templates,
      domain: opts.domain,
      taxonomy,
      lang: opts.lang,
      force: !!opts.force,
      noEnv: opts.env === false,
      profile: opts.profile,
      noGitignore: opts.gitignore === false,
      writeGitignoreOnly: !!opts.writeGitignore,
    }));
  });

async function resolveVaultArg(arg: string | undefined, wiki?: string): Promise<{ ok: true; vault: string } | { ok: false; exitCode: number; payload: ErrResult }> {
  if (arg) return { ok: true, vault: arg };
  const r = await resolveRuntimePath({
    flag: undefined,
    envValue: process.env.WIKI_PATH,
    wikiEnv: process.env.WIKI,
    home: resolveSkillwikiHome(),
    wiki,
    cwd: process.cwd(),
  });
  if (!r.ok) {
    const exitCode = r.error === "UNKNOWN_WIKI_PROFILE" ? 35 : 25;
    return { ok: false, exitCode, payload: r };
  }
  return { ok: true, vault: r.data.path };
}

program.command("links [vault]")
  .description("check wikilink integrity across the vault")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runLinks({ vault: v.vault }), v.vault);
  });

program.command("tag-audit [vault]")
  .description("audit tag taxonomy consistency")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runTagAudit({ vault: v.vault }), v.vault);
  });

const tagCmd = program.command("tag").description("manage the vault tag taxonomy");

tagCmd
  .command("reconcile [vault]")
  .description("preview or add prospective page tags to SCHEMA taxonomy")
  .requiredOption("--page <path>", "vault-relative typed page target")
  .option("--from <path>", "unpublished draft or existing page to read tags from")
  .option("--tags <csv>", "comma-separated prospective tags")
  .option("--reason <text>", "reconciliation comment reason")
  .option("--write", "write SCHEMA.md after successful preview", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const resolved = await resolveVaultArg(vault, opts.wiki);
    if (!resolved.ok) return emit({ exitCode: resolved.exitCode, result: resolved.payload });
    const input = {
      vault: resolved.vault,
      page: opts.page,
      from: opts.from,
      tags: opts.tags?.split(",").map((tag: string) => tag.trim()).filter(Boolean),
      reason: opts.reason,
      write: !!opts.write,
    };
    if (!opts.write) return emit(await runTagReconcile(input), resolved.vault, { postCommit: false });
    return emitGuardedVaultWrite(
      resolved.vault,
      "tag reconcile",
      () => runTagReconcile(input),
      { postCommit: false },
    );
  });

const pageCmd = program.command("page").description("validate and publish typed vault pages");

pageCmd
  .command("publish <draft> [vault]")
  .description("preview or publish an unpublished typed-page draft")
  .requiredOption("--target <path>", "vault-relative typed page target")
  .option("--log-note <text>", "single-line publication log note")
  .option("--write", "publish SCHEMA, page, index, and log", false)
  .option("--approve <token>", "target-bound approval token from a prior dry-run")
  .option("--wiki <name>", "wiki profile name")
  .action(async (draft, vault, opts) => {
    const resolved = await resolveVaultArg(vault, opts.wiki);
    if (!resolved.ok) return emit({ exitCode: resolved.exitCode, result: resolved.payload });
    const input = {
      vault: resolved.vault,
      draftPath: draft,
      target: opts.target,
      logNote: opts.logNote,
      write: !!opts.write,
      approve: opts.approve,
    };
    if (!opts.write) return emit(await runPagePublish(input), resolved.vault, { postCommit: false });
    return emitGuardedVaultWrite(
      resolved.vault,
      "page publish",
      () => runPagePublish(input),
      { postCommit: false },
    );
  });

pageCmd
  .command("render-html <page> [vault]")
  .description("render an opted-in typed page to a self-contained HTML file")
  .requiredOption("--out <file>", "output HTML path (must be outside the vault)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (page, vault, opts) => {
    const resolved = await resolveVaultArg(vault, opts.wiki);
    if (!resolved.ok) return emit({ exitCode: resolved.exitCode, result: resolved.payload });
    return emit(await runPageRenderHtml({
      vault: resolved.vault,
      page,
      out: opts.out,
    }), resolved.vault, { postCommit: false });
  });

const projectPageCmd = program.command("project-page").description("publish project-local architecture pages");

projectPageCmd
  .command("publish <draft> [vault]")
  .description("preview or publish a Layer-3 architecture page under projects/{slug}/architecture/")
  .requiredOption("--project <slug>", "project slug")
  .requiredOption("--target <path>", "vault-relative architecture target")
  .option("--log-note <text>", "single-line publication log note")
  .option("--write", "publish SCHEMA, page, project knowledge index, and log", false)
  .option("--approve <token>", "required with --write; token from a prior dry-run")
  .option("--wiki <name>", "wiki profile name")
  .action(async (draft, vault, opts) => {
    const resolved = await resolveVaultArg(vault, opts.wiki);
    if (!resolved.ok) return emit({ exitCode: resolved.exitCode, result: resolved.payload });
    const input = {
      vault: resolved.vault,
      draftPath: draft,
      project: opts.project,
      target: opts.target,
      logNote: opts.logNote,
      write: !!opts.write,
      approve: opts.approve,
    };
    if (!opts.write) return emit(await runProjectPagePublish(input), resolved.vault, { postCommit: false });
    return emitGuardedVaultWrite(
      resolved.vault,
      "project-page publish",
      () => runProjectPagePublish(input),
      { postCommit: false },
    );
  });

const indexCmd = program.command("index").description("root index projection and checks");
indexCmd
  .command("rebuild [vault]")
  .description("preview or write deterministic root index.md projection")
  .option("--write", "write projected index.md", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runIndexRebuild({ vault: v.vault, write: Boolean(opts.write) }), v.vault);
  });

program.command("index-check [vault]")
  .description("verify index.md entries match actual vault pages")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runIndexCheck({ vault: v.vault }), v.vault);
  });

program.command("index-link-format [vault]")
  .description("check index.md for markdown links that should be wikilinks")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runIndexLinkFormat({ vault: v.vault }), v.vault);
  });

program.command("topic-map-check [vault]")
  .description("check whether a topic map page is recommended based on page count")
  .option("--threshold <n>", "page count threshold", (s) => parseInt(s, 10), 200)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runTopicMapCheck({ vault: v.vault, threshold: opts.threshold }), v.vault);
  });

program
  .command("stale [vault]")
  .description("identify stale transcripts and incomplete work items")
  .option("--archive", "preview lifecycle-first archives for stale items", false)
  .option("--apply", "apply an approved stale archive preview", false)
  .option("--approve <token>", "approve the exact state-bound stale archive plan")
  .option("--days <n>", "staleness threshold in days", (s) => parseInt(s, 10), 3)
  .option("--force-scan", "infer kind/project from filename and content when frontmatter is missing", false)
  .option("--project <slug>", "scope to a single project")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.archive && opts.apply) return emitManagedVaultWrite(
      v.vault,
      "stale --archive",
      () => runStale({ vault: v.vault, days: opts.days, archive: true, apply: true, approve: opts.approve, forceScan: !!opts.forceScan, project: opts.project })
    );
    else emit(await runStale({ vault: v.vault, days: opts.days, archive: !!opts.archive, apply: false, forceScan: !!opts.forceScan, project: opts.project }), v.vault, { postCommit: false });
  });

program
  .command("claim <transcript> [vault]")
  .description("claim an unclaimed transcript by creating a work item with source: link")
  .option("--project <slug>", "project slug (overrides transcript frontmatter)")
  .option("--slug <slug>", "work-item slug (defaults to transcript filename without date/kind prefix)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (transcript, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "claim",
      () => runClaim({ vault: v.vault, transcript, project: opts.project, slug: opts.slug })
    );
  });

program
  .command("pagesize [vault]")
  .description("report page sizes and flag oversized pages")
  .option("--lines <n>", "max body lines", (s) => parseInt(s, 10), 200)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runPagesize({ vault: v.vault, lines: opts.lines }), v.vault);
  });

program
  .command("log-rotate [vault]")
  .description("rotate or trim the vault log file")
  .option("--threshold <n>", "entry count threshold", (s) => parseInt(s, 10), 500)
  .option("--apply", "actually rotate", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.apply) return emitGuardedVaultWrite(
      v.vault,
      "log-rotate --apply",
      () => runLogRotate({ vault: v.vault, threshold: opts.threshold, apply: true })
    );
    else emit(await runLogRotate({ vault: v.vault, threshold: opts.threshold, apply: false }), v.vault);
  });

program
  .command("log-append [vault]")
  .description("append a single entry to the vault log under a short advisory lock")
  .requiredOption("--content <text>", "log entry text to append")
  .option("--operation-id <id>", "stable SHA-256 operation id for retry-safe append + immutable event")
  .option("--write-event", "also write meta/log-events (requires --operation-id)", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitManagedVaultWrite(
      v.vault,
      "log-append",
      () => runLogAppend({
        vault: v.vault,
        content: opts.content,
        operationId: opts.operationId,
        writeEvent: !!opts.writeEvent || !!opts.operationId,
      })
    );
  });

program
  .command("work-complete [vault]")
  .description("atomically complete a work item (validate, evidence, log, projection, commit)")
  .requiredOption("--work-item <path>", "work item directory relative to vault (e.g. projects/x/work/yyyy-mm-dd-slug)")
  .option("--operation-id <id>", "stable SHA-256 operation id (derived when omitted)")
  // Commander maps --no-commit to opts.commit (default true; false when flag set).
  .option("--no-commit", "skip git commit")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitManagedVaultWrite(
      v.vault,
      "work-complete",
      () => runWorkComplete({
        vault: v.vault,
        workItem: opts.workItem,
        operationId: opts.operationId,
        noCommit: opts.commit === false,
      }),
      { postCommit: false },
    );
  });

program
  .command("work-validate [vault]")
  .description("cross-check a work item for status, evidence, PR metadata, unchecked steps, and conflict markers")
  .requiredOption("--work-item <path>", "work item directory relative to vault")
  .option("--require-complete", "require completed status and evidence", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runWorkValidate({
      vault: v.vault,
      workItem: opts.workItem,
      requireComplete: !!opts.requireComplete,
    }), v.vault, { postCommit: false });
  });

const logCmd = program.command("log").description("immutable log events and projections");
logCmd
  .command("materialize [vault]")
  .description("preview or write root log.md from immutable events")
  .option("--write", "write projected log.md", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.write) {
      return emitManagedVaultWrite(v.vault, "log materialize", () =>
        runLogMaterialize({ vault: v.vault, write: true }),
      );
    } else emit(await runLogMaterialize({ vault: v.vault, write: false }), v.vault);
  });
logCmd
  .command("migrate-legacy [vault]")
  .description("backfill immutable events from historical root log.md blocks")
  .option("--write", "write events", false)
  .option("--converge-vault <dir>", "Git vault used for managed pull and base-OID proof")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.write) {
      return emitManagedVaultWrite(
        v.vault,
        "log migrate-legacy",
        () => runLogMigrateLegacy({ vault: v.vault, write: true }),
        { convergenceVault: opts.convergeVault },
      );
    } else emit(await runLogMigrateLegacy({ vault: v.vault, write: false }), v.vault);
  });

const projectionsCmd = program.command("projections").description("root index/log projection materialization");
projectionsCmd
  .command("materialize [vault]")
  .description("preview or write root index.md and log.md as a pair")
  .option("--write", "write projections", false)
  .option("--converge-vault <dir>", "Git vault used for managed pull and base-OID proof")
  .option("--events-from <dir>", "log-events directory (day folders) instead of vault meta/log-events")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.write) {
      return emitManagedVaultWrite(
        v.vault,
        "projections materialize",
        () => runProjectionsMaterialize({ vault: v.vault, write: true, eventsFrom: opts.eventsFrom }),
        { convergenceVault: opts.convergeVault },
      );
    } else emit(await runProjectionsMaterialize({ vault: v.vault, write: false, eventsFrom: opts.eventsFrom }), v.vault);
  });
projectionsCmd
  .command("repair-legacy [vault]")
  .description("repair one supported legacy root-index marker pair and log event")
  .requiredOption("--event-operation-id <id>", "exact legacy event operation ID")
  .option("--write", "write the bounded repairs", false)
  .option("--converge-vault <dir>", "Git vault used for managed pull and base-OID proof")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.write) {
      return emitManagedVaultWrite(
        v.vault,
        "projections repair-legacy",
        (receipt) => runProjectionsRepairLegacy({
          vault: v.vault,
          eventOperationId: opts.eventOperationId,
          write: true,
          hostId: receipt.host_id,
        }),
        { convergenceVault: opts.convergeVault, postCommit: false },
      );
    } else {
      return emit(
        await runProjectionsRepairLegacy({
          vault: v.vault,
          eventOperationId: opts.eventOperationId,
          write: false,
        }),
        v.vault,
        { postCommit: false },
      );
    }
  });

program
  .command("lint [vault]")
  .description("run all vault health checks")
  .option("--days <n>", "stale threshold", (s) => parseInt(s, 10), 90)
  .option("--lines <n>", "pagesize threshold", (s) => parseInt(s, 10), 200)
  .option("--log-threshold <n>", "log rotation threshold", (s) => parseInt(s, 10), 500)
  .option("--fix", "auto-fix supported lint violations")
  .option("--only <bucket>", "run only the specified lint bucket")
  .option("--summary", "emit bounded bucket counts instead of full item arrays", false)
  .option("--examples <n>", "example count per bucket in summary mode", (s) => parseInt(s, 10), 3)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    const humanDetailHints = opts.only ? undefined : lintDetailHints;
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.fix && opts.summary) return emitGuardedVaultWrite(
      v.vault,
      "lint --fix",
      () => runLint({
        vault: v.vault,
        source: vault ? "flag" : undefined,
        days: opts.days,
        lines: opts.lines,
        logThreshold: opts.logThreshold,
        fix: true,
        only: opts.only,
        summary: true,
        examplesLimit: opts.examples,
      }),
      { humanDetailHints },
    );
    else if (opts.fix) return emitGuardedVaultWrite(
      v.vault,
      "lint --fix",
      () => runLint({
        vault: v.vault,
        source: vault ? "flag" : undefined,
        days: opts.days,
        lines: opts.lines,
        logThreshold: opts.logThreshold,
        fix: true,
        only: opts.only,
        summary: false,
      }),
      { humanDetailHints },
    );
    else if (opts.summary) emit(await runLint({
      vault: v.vault,
      source: vault ? "flag" : undefined,
      days: opts.days,
      lines: opts.lines,
      logThreshold: opts.logThreshold,
      fix: false,
      only: opts.only,
      summary: true,
      examplesLimit: opts.examples,
    }), v.vault, { humanDetailHints });
    else emit(await runLint({
      vault: v.vault,
      source: vault ? "flag" : undefined,
      days: opts.days,
      lines: opts.lines,
      logThreshold: opts.logThreshold,
      fix: false,
      only: opts.only,
    }), v.vault, { humanDetailHints });
  });

program
  .command("health [vault]")
  .description("bounded whole-system wiki health report")
  .option("--wiki <name>", "wiki profile name")
  .option("--sync <mode>", "vault-sync policy: optional|required|off", "optional")
  .option("--no-fail", "always exit 0 while reporting status in JSON")
  .option("--out <path>", "write JSON result envelope to this path")
  .option("--examples <n>", "example count per lint bucket", (s) => parseInt(s, 10), 3)
  .action(async (vault, opts) => {
    const sync = String(opts.sync ?? "optional") as SyncMode;
    if (!["optional", "required", "off"].includes(sync)) {
      emit({ exitCode: ExitCode.USAGE, result: { ok: false, error: "USAGE", detail: "--sync must be optional, required, or off" } });
    }
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runHealth({
      vault: v.vault,
      vaultSource: vault ? "flag" : "resolved",
      home: resolveSkillwikiHome(),
      envValue: process.env.WIKI_PATH,
      argv: process.argv,
      currentVersion: pkg.version,
      cwd: process.cwd(),
      sync,
      noFail: opts.fail === false,
      out: opts.out,
      examplesLimit: opts.examples,
    }), undefined, { postCommit: false, humanDetailHints: healthLintDetailHints });
  });

// config — grouped under a parent command
const configCmd = program.command("config").description("manage skillwiki configuration");

configCmd
  .command("get <key>")
  .description("print the value of a config key")
  .action(async (key) => emit(await runConfigGet({ key, home: resolveSkillwikiHome() })));

configCmd
  .command("set <key> <value>")
  .description("set a config key value")
  .action(async (key, value) => emit(await runConfigSet({ key, value, home: resolveSkillwikiHome() })));

configCmd
  .command("list")
  .option("--profiles", "show wiki profiles summary", false)
  .description("list all config key=value pairs")
  .action(async (opts) => emit(await runConfigList({ home: resolveSkillwikiHome(), profiles: !!opts.profiles })));

configCmd
  .command("path")
  .description("print the config file path")
  .action(async () => emit(await runConfigPath({ home: resolveSkillwikiHome() })));

// doctor
program
  .command("doctor")
  .description("diagnose skillwiki setup issues")
  .option("--check-snapshotter", "SSH-probe fleet snapshotter (short timeout)", false)
  .option("--check-mcp", "live-handshake HTTP MCP initialize + tools/list (network)", false)
  .action(async (opts) => emit(await runDoctor({
    home: resolveSkillwikiHome(),
    envValue: process.env.WIKI_PATH,
    argv: process.argv,
    currentVersion: pkg.version,
    cwd: process.cwd(),
    checkSnapshotter: !!opts.checkSnapshotter,
    checkMcp: !!opts.checkMcp,
    env: process.env,
  })));

const clipOutboxCmd = program.command("clip-outbox").description("dedicated file-level web-clip outbox");
clipOutboxCmd
  .command("status")
  .description("show whether the clip-outbox channel is configured")
  .action(async () => emit(await runClipOutboxStatus(resolveSkillwikiHome())));
clipOutboxCmd
  .command("watch")
  .description("run the enabled dedicated outbox worker using macOS FSEvents")
  .action(async () => emit(await runClipOutboxWatch(resolveSkillwikiHome())));
clipOutboxCmd
  .command("mirror-watch")
  .description("copy admitted raw/articles and raw/assets from storage into the frozen mirror using MCP SSE")
  .action(async () => emit(await runClipOutboxMirrorWatch(resolveSkillwikiHome())));
clipOutboxCmd
  .command("install-or-migrate")
  .description("refresh the packaged launchd plist without enabling the channel")
  .option("--load", "attended clip watcher bootstrap; requires existing enabled=true", false)
  .option("--load-mirror", "attended inbound SSE bootstrap; requires existing enabled=true; never auto-loaded on upgrade", false)
  .option("--conditional-create-proven", "attest the deployed SeaweedFS If-None-Match:* race test passed", false)
  .action(async (opts) => emit(await runClipOutboxInstall({ home: resolveSkillwikiHome(), load: opts.load, loadMirror: opts.loadMirror, conditionalCreateProven: opts.conditionalCreateProven })));


program
  .command("connect")
  .description(CONNECT_DESCRIPTION)
  .option("--from-file <path>", "chat-attached env file (not Drive / 云盘)")
  .option("--from-stdin", "read env file from stdin (no echo)")
  .option("--dry-run", "validate without writing ~/.skillwiki/.env")
  .option("--force", "overwrite a different existing token")
  .action(async (opts) => emit(await runConnect({
    home: resolveSkillwikiHome(),
    fromFile: opts.fromFile,
    fromStdin: !!opts.fromStdin,
    dryRun: !!opts.dryRun,
    force: !!opts.force,
    checkMcp: !opts.dryRun,
    currentVersion: pkg.version,
    env: process.env,
  })));

// status
program
  .command("status [vault]")
  .description("output vault diagnostics")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runStatus({
      vault: v.vault,
      home: resolveSkillwikiHome(),
      langEnvValue: process.env.WIKI_LANG,
    }), v.vault);
  });

program
  .command("copy-status [vault]")
  .description("plane-tagged vault freshness: live S3 vs GitHub snapshot vs live-vault Git")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runCopyStatusCommand({
      vault: v.vault,
      home: resolveSkillwikiHome(),
    }), v.vault, { postCommit: false });
  });

// archive
program
  .command("archive <page> [vault]")
  .description("archive a typed-knowledge or raw page")
  .option("--wiki <name>", "wiki profile name")
  .option("--cascade", "scan vault for references (wikilinks + sources arrays); preview by default", false)
  .option("--apply", "with --cascade: mutate sources arrays and archive (without --apply, --cascade is preview-only)", false)
  .option("--approve <token>", "approve an exact state-bound raw archive plan")
  .option("--remote <remote>", "rclone remote root to prune the archived source path, for example seaweed-wiki:cloud/wiki")
  .option("--remote-delete", "delete the archived source path from the remote after local archive", false)
  .option("--max-remote-deletes <n>", "maximum remote object deletes allowed", "1")
  .action(async (page, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!opts.apply && (opts.cascade || String(page).startsWith("raw/"))) emit(await runArchive({
      vault: v.vault,
      page,
      cascade: true,
      apply: false,
      remote: opts.remote,
      remoteDelete: !!opts.remoteDelete,
      maxRemoteDeletes: Number.parseInt(opts.maxRemoteDeletes, 10),
    }), v.vault);
    else return emitManagedVaultWrite(
      v.vault,
      "archive",
      () => runArchive({
        vault: v.vault,
        page,
        cascade: !!opts.cascade,
        apply: !!opts.apply,
        approve: opts.approve,
        remote: opts.remote,
        remoteDelete: !!opts.remoteDelete,
        maxRemoteDeletes: Number.parseInt(opts.maxRemoteDeletes, 10),
      })
    );
  });

// remove (hard delete + delete-intent tombstone)
program
  .command("remove <page> [vault]")
  .description("remove a vault path and write a delete-intent tombstone")
  .option("--wiki <name>", "wiki profile name")
  .option("--remote <remote>", "rclone remote root to prune the live path, for example seaweed-wiki:cloud/wiki")
  .option("--remote-delete", "delete the live path from the remote after local remove", false)
  .option("--max-remote-deletes <n>", "maximum remote object deletes allowed", "1")
  .option("--reason <text>", "stored on the delete-intent tombstone")
  .action(async (page, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitManagedVaultWrite(
      v.vault,
      "remove",
      () => runRemove({
        vault: v.vault,
        page,
        remote: opts.remote,
        remoteDelete: !!opts.remoteDelete,
        maxRemoteDeletes: Number.parseInt(opts.maxRemoteDeletes, 10),
        reason: opts.reason,
      })
    );
  });

// drift
program
  .command("drift [vault]")
  .description("detect content drift in raw sources")
  .option("--apply", "update sha256 in drifted sources")
  .option("--affected-pages", "include deterministic list of pages citing each drifted source")
  .option("--new <date>", "list raw files ingested on/after this date (YYYY-MM-DD)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.apply) return emitGuardedVaultWrite(
      v.vault,
      "drift --apply",
      () => runDrift({ vault: v.vault, apply: true, newSince: opts.new, affectedPages: !!opts.affectedPages })
    );
    else emit(await runDrift({ vault: v.vault, apply: false, newSince: opts.new, affectedPages: !!opts.affectedPages }), v.vault);
  });

// dedup
program
  .command("dedup [vault]")
  .description("detect duplicate raw sources by sha256")
  .option("--apply", "rewire citations and preserve duplicate raw files under raw/duplicates", false)
  .option("--approve <token>", "approve the exact state-bound dedup plan")
  .option("--canonical-policy <policy>", "canonical policy: stable-path or scan-order", "stable-path")
  .option("--manifest-out <path>", "write raw dedup delete manifest before applying")
  .option("--manifest-in <path>", "read existing raw dedup delete manifest for remote pruning")
  .option("--remote <remote>", "rclone remote root, for example seaweed-wiki:cloud/wiki")
  .option("--remote-delete", "delete manifest duplicate paths from the remote", false)
  .option("--max-remote-deletes <n>", "maximum remote object deletes allowed", "50")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.apply || opts.manifestOut) return emitManagedVaultWrite(
      v.vault,
      opts.apply ? "dedup --apply" : "dedup --manifest-out",
      () => runDedup({
        vault: v.vault,
        apply: opts.apply,
        approve: opts.approve,
        canonicalPolicy: opts.canonicalPolicy,
        manifestOut: opts.manifestOut,
        manifestIn: opts.manifestIn,
        remote: opts.remote,
        remoteDelete: !!opts.remoteDelete,
        maxRemoteDeletes: Number.parseInt(opts.maxRemoteDeletes, 10),
      })
    );
    else emit(await runDedup({
      vault: v.vault,
      apply: opts.apply,
      approve: opts.approve,
      canonicalPolicy: opts.canonicalPolicy,
      manifestOut: opts.manifestOut,
      manifestIn: opts.manifestIn,
      remote: opts.remote,
      remoteDelete: !!opts.remoteDelete,
      maxRemoteDeletes: Number.parseInt(opts.maxRemoteDeletes, 10),
    }), v.vault);
  });

// migrate-citations
program
  .command("migrate-citations [vault]")
  .description("migrate ^[raw/...] markers to paragraph-end citations")
  .option("--dry-run", "preview changes without writing", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.dryRun) emit(await runMigrateCitations({ vault: v.vault, dryRun: true }), v.vault);
    else return emitGuardedVaultWrite(
      v.vault,
      "migrate-citations",
      () => runMigrateCitations({ vault: v.vault, dryRun: false })
    );
  });

// frontmatter-fix
program
  .command("frontmatter-fix [vault]")
  .description("fix common frontmatter issues on typed-knowledge pages")
  .option("--dry-run", "preview changes without writing", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.dryRun) emit(await runFrontmatterFix({ vault: v.vault, dryRun: true }), v.vault);
    else return emitGuardedVaultWrite(
      v.vault,
      "frontmatter-fix",
      () => runFrontmatterFix({ vault: v.vault, dryRun: false })
    );
  });

// update
program
  .command("update")
  .description("update skillwiki CLI from npm dist-tag")
  .option("--tag <tag>", "npm dist-tag", "latest")
  .action(async (opts) => emit(await runUpdate({
    home: resolveSkillwikiHome(),
    distTag: opts.tag,
  })));

// self-update
program
  .command("self-update")
  .description("update skillwiki CLI from local source or npm dist-tag")
  .option("--check", "check for updates without installing", false)
  .option("--tag <tag>", "npm dist-tag", "latest")
  .action(async (opts) => emit(await runSelfUpdate({
    home: resolveSkillwikiHome(),
    check: !!opts.check,
    distTag: opts.tag,
  })));

// transcripts
program
  .command("transcripts [vault]")
  .description("list transcript files in raw/transcripts/")
  .option("--since <date>", "only files ingested on or after this date (YYYY-MM-DD)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runTranscripts({ vault: v.vault, since: opts.since }), v.vault);
  });

// project-index
program
  .command("project-index <slug> [vault]")
  .description("generate a knowledge index for a project workspace")
  .option("--apply", "write knowledge.md to the project directory", false)
  .option("--check", "check-only: exit 0 when the existing index is fresh, 3 when stale (no writes; mutually exclusive with --apply)", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (slug, vault, opts) => {
    if (opts.check && opts.apply) {
      emit({ exitCode: ExitCode.USAGE, result: err("USAGE", "--check and --apply are mutually exclusive") });
      return;
    }
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.apply) return emitGuardedVaultWrite(
      v.vault,
      "project-index --apply",
      () => runProjectIndex({ vault: v.vault, slug, apply: true })
    );
    else emit(await runProjectIndex({ vault: v.vault, slug, apply: false, check: opts.check }), v.vault);
  });

// claims — grouped under a parent command
const claimsCmd = program.command("claims").description("audit raw-transcript claim integrity (read-only)");

claimsCmd
  .command("audit [vault]")
  .description("report duplicate, malformed, dangling, project-mismatch, and work-item-unbacked claims (read-only)")
  .option("--project <slug>", "scope findings to an exact project slug")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runClaimsAudit({ vault: v.vault, project: opts.project }), v.vault, { postCommit: false });
  });

// compound — grouped under a parent command
const compoundCmd = program.command("compound").description("manage project compound entries");

compoundCmd
  .command("promote [vault]")
  .description("promote retros with Generalize?: yes to compound entries")
  .requiredOption("--project <slug>", "project slug (e.g., llm-wiki)")
  .option("--dry-run", "preview promotions without writing files", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.dryRun) emit(await runCompound({ vault: v.vault, project: opts.project, dryRun: true }), v.vault);
    else return emitGuardedVaultWrite(
      v.vault,
      "compound promote",
      () => runCompound({ vault: v.vault, project: opts.project, dryRun: false })
    );
  });

compoundCmd
  .command("list [vault]")
  .description("list compound entries for a project")
  .requiredOption("--project <slug>", "project slug (e.g., llm-wiki)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runCompoundList({ vault: v.vault, project: opts.project }));
  });

compoundCmd
  .command("delete <entry> [vault]")
  .description("delete a compound entry and regenerate knowledge index")
  .requiredOption("--project <slug>", "project slug (e.g., llm-wiki)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (entry, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "compound delete",
      () => runCompoundDelete({ vault: v.vault, project: opts.project, entry })
    );
  });

// tag-sync
program
  .command("tag-sync [vault]")
  .description("mirror frontmatter enum values to nested Obsidian tags")
  .option("--dry-run", "preview changes without writing", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.dryRun) emit(await runTagSync({ vault: v.vault, dryRun: true }), v.vault);
    else return emitGuardedVaultWrite(
      v.vault,
      "tag-sync",
      () => runTagSync({ vault: v.vault, dryRun: false })
    );
  });

// sync — grouped under a parent command
const syncCmd = program.command("sync").description("manage vault sync");

syncCmd.command("refresh <paths...>")
  .description("deliver verified central page bytes into the frozen mirror")
  .option("--root <path>", "local frozen mirror root")
  .option("--wiki <name>", "local wiki profile")
  .option("--vault-id <id>", "explicit MCP vault selector", "central")
  .option("--request-snapshot", "also request the independent snapshot pipeline", false)
  .action(async (paths, opts) => {
    const v = await resolveVaultArg(opts.root, opts.wiki);
    if (!v.ok) return emit({ exitCode: v.exitCode, result: v.payload });
    return emit(await runSyncRefresh({ vault: v.vault, home: resolveSkillwikiHome(), paths, expectedVaultId: opts.vaultId, requestSnapshot: opts.requestSnapshot }));
  });

for (const name of ["snapshot-request", "snapshot-status"] as const) {
  syncCmd.command(name === "snapshot-status" ? "snapshot-status [requestId]" : "snapshot-request")
    .description(name === "snapshot-status" ? "observe snapshot pipeline status (no exact-file backup proof)" : "request the independent snapshot pipeline")
    .option("--vault-id <id>", "explicit MCP vault selector", "central")
    .action(async (...args) => {
      const opts = args[name === "snapshot-status" ? 1 : 0];
      const auth = await resolveMcpAuthEnv({ home: resolveSkillwikiHome() });
      if (!auth.url || !auth.token) return emit({ exitCode: ExitCode.INVALID_CONFIG_VALUE, result: err("INVALID_CONFIG_VALUE", { message: "MCP URL and token required" }) });
      try {
        const input = { url: auth.url, token: auth.token, vaultId: opts.vaultId, requestId: name === "snapshot-status" ? args[0] : undefined };
        const result = name === "snapshot-status" ? await snapshotStatusViaMcp(input) : await requestSnapshotViaMcp(input);
        return emit({ exitCode: result.ok === true && !["failed", "disabled", "unknown"].includes(String(result.state)) ? ExitCode.OK : ExitCode.PREFLIGHT_FAILED, result: ok(result) });
      } catch (error) {
        return emit({ exitCode: ExitCode.PREFLIGHT_FAILED, result: err("PREFLIGHT_FAILED", { message: String(error) }) });
      }
    });
}

syncCmd.command("mirror-watch")
  .description("opt-in foreground Markdown mirror watcher (MCP credentials only)")
  .option("--root <path>", "local frozen mirror root")
  .option("--wiki <name>", "local wiki profile")
  .option("--vault-id <id>", "explicit MCP vault selector", "central")
  .action(async opts => {
    const v = await resolveVaultArg(opts.root, opts.wiki);
    if (!v.ok) return emit({ exitCode: v.exitCode, result: v.payload });
    const auth = await resolveMcpAuthEnv({ home: resolveSkillwikiHome() });
    if (!auth.url || !auth.token) return emit({ exitCode: ExitCode.INVALID_CONFIG_VALUE, result: err("INVALID_CONFIG_VALUE", { message: "MCP URL and token required" }) });
    assertFrozenMirror(v.vault);
    const controller = new AbortController();
    const stop = () => controller.abort();
    process.once("SIGINT", stop); process.once("SIGTERM", stop);
    try {
      await startMarkdownMirrorWatcher({ home: resolveSkillwikiHome(), vault: v.vault, eventsUrl: eventsUrlFromMcp(auth.url), mcpToken: auth.token,
        expectedVaultId: opts.vaultId, readPage: await defaultReadPage({ url: auth.url, token: auth.token, vaultId: opts.vaultId }),
        inventory: defaultInventory({ url: auth.url, token: auth.token, vaultId: opts.vaultId }), signal: controller.signal,
        onReports: reports => console.log(JSON.stringify({ pages: reports })), onError: error => console.error(JSON.stringify({ error })) });
    } finally { process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop); }
  });

syncCmd
  .command("status [vault]")
  .description("check vault git sync status")
  .option("--wiki <name>", "wiki profile name")
  .option("--include-stashes", "enumerate all stashes in output", false)
  .option("--include-remote-health", "probe GitHub/S3 reachability (opt-in; adds network latency)", false)
  .option("--check-snapshotter", "with --include-remote-health, also SSH-probe fleet snapshotter alias", false)
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else {
      const home = resolveSkillwikiHome();
      let snapshotterAlias: string | undefined;
      if (opts.checkSnapshotter) {
        const fleetLoad = await loadFleetManifestAndHost({
          vault: v.vault,
          home,
          cwd: process.cwd(),
        });
        snapshotterAlias = snapshotterAliasForLocalHost(fleetLoad);
      }
      emit(runSyncStatus({
        vault: v.vault,
        includeStashes: !!opts.includeStashes,
        includeRemoteHealth: !!opts.includeRemoteHealth,
        home,
        checkSnapshotter: !!opts.checkSnapshotter,
        snapshotterAlias,
      }));
    }
  });

syncCmd
  .command("push [vault]")
  .description("lint, commit, and push vault changes to remote")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "sync push",
      () => runSyncPush({ vault: v.vault })
    );
  });

syncCmd
  .command("pull [vault]")
  .description("pull remote vault changes and lint")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "sync pull",
      () => runSyncPull({ vault: v.vault })
    );
  });

syncCmd
  .command("resolve-derived [vault]")
  .description("resolve mixed derived conflicts for an owned vault-sync operation (internal)")
  .requiredOption("--operation-id <id>", "vault-sync operation journal id")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else {
      return emitGuardedVaultWrite(
        v.vault,
        "sync resolve-derived",
        () => runDerivedConflictResolution({ vault: v.vault, operationId: opts.operationId }),
      );
    }
  });

const syncJournalCmd = syncCmd.command("journal").description("inspect or clear vault-sync operation journals");

syncJournalCmd
  .command("list [vault]")
  .description("list vault-sync operation journals and review-required handoffs")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(runSyncJournalList({ vault: v.vault }));
  });

syncJournalCmd
  .command("clear-stale [vault]")
  .description("supersede stale review-required journals when worktree is clean")
  .option("--dry-run", "report what would be cleared without writing", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.dryRun) emit(runSyncJournalClearStale({ vault: v.vault, dryRun: true }));
    else {
      return emitGuardedVaultWrite(
        v.vault,
        "sync journal clear-stale",
        async () => runSyncJournalClearStale({ vault: v.vault, dryRun: false }),
      );
    }
  });

// snapshot-maintenance journal clear-stale (v0.10.14): the one allowlisted
// protected-snapshotter mutation. Requires --dry-run to produce an approval
// ID, then --approve <id> + --reason <text> on an attended TTY to execute.
const snapshotMaintenanceCmd = program.command("snapshot-maintenance").description("attended protected-snapshotter maintenance operations");
const snapMaintJournalCmd = snapshotMaintenanceCmd.command("journal").description("snapshot operation journal maintenance");

snapMaintJournalCmd
  .command("clear-stale [snapshot-worktree]")
  .description("supersede safe stale review-required journals on a protected snapshotter (attended, one-shot)")
  .option("--dry-run", "non-mutating plan + approval ID (no execution)", false)
  .option("--approve <id>", "state-bound approval ID from a prior --dry-run")
  .option("--reason <text>", "non-empty operator reason for the maintenance")
  .option("--wiki <name>", "wiki profile name")
  .action(async (snapshotWorktree, opts) => {
    if (!snapshotWorktree) {
      emit({ exitCode: ExitCode.USAGE, result: err("USAGE", "snapshot-maintenance journal clear-stale requires a snapshot-worktree path argument") });
      return;
    }
    if (opts.dryRun) {
      emit(await runSnapshotMaintenanceDryRun({ snapshotWorktree, dryRun: true, reason: opts.reason }));
    } else if (opts.approve) {
      emit(await runSnapshotMaintenanceExecute({ snapshotWorktree, dryRun: false, approvalId: opts.approve, reason: opts.reason }));
    } else {
      emit({ exitCode: ExitCode.USAGE, result: err("USAGE", "provide --dry-run for a plan, or --approve <id> --reason <text> to execute") });
    }
  });

const snapMaintProjectionCmd = snapshotMaintenanceCmd.command("projection-conflict").description("attended projection-owned unmerged-path repair");
snapMaintProjectionCmd
  .command("repair [snapshot-worktree]")
  .description("rematerialize allowlisted UU log.md/index.md on a protected snapshotter (attended, one-shot)")
  .option("--dry-run", "non-mutating plan + approval ID (no execution)", false)
  .option("--approve <id>", "state-bound approval ID from a prior --dry-run")
  .option("--reason <text>", "non-empty operator reason for the maintenance")
  .option("--wiki <name>", "wiki profile name")
  .action(async (snapshotWorktree, opts) => {
    if (!snapshotWorktree) {
      emit({ exitCode: ExitCode.USAGE, result: err("USAGE", "snapshot-maintenance projection-conflict repair requires a snapshot-worktree path argument") });
      return;
    }
    if (opts.dryRun) {
      emit(await runProjectionConflictRepairDryRun({ snapshotWorktree, dryRun: true, reason: opts.reason }));
    } else if (opts.approve) {
      emit(await runProjectionConflictRepairExecute({ snapshotWorktree, dryRun: false, approvalId: opts.approve, reason: opts.reason }));
    } else {
      emit({ exitCode: ExitCode.USAGE, result: err("USAGE", "provide --dry-run for a plan, or --approve <id> --reason <text> to execute") });
    }
  });

syncCmd
  .command("lock [vault]")
  .description("acquire advisory lock on vault")
  .option("--summary <text>", "lock description", "skillwiki sync")
  .option("--ttl-minutes <n>", "lock time-to-live in minutes", "30")
  .option("--force", "overwrite existing lock", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else {
      const ttl = parseInt(opts.ttlMinutes, 10) || 30;
      return emitGuardedVaultWrite(
        v.vault,
        "sync lock",
        async () => runSyncLock({ vault: v.vault, summary: opts.summary, ttlMinutes: ttl, force: !!opts.force, sessionId: getCliSessionId() })
      );
    }
  });

syncCmd
  .command("unlock [vault]")
  .description("release advisory lock on vault")
  .option("--force", "release lock regardless of holder", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "sync unlock",
      async () => runSyncUnlock({ vault: v.vault, force: !!opts.force, sessionId: getCliSessionId() })
    );
  });

syncCmd
  .command("peers [vault]")
  .description("list active locks and recent wiki-sync stashes")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(runSyncPeers({ vault: v.vault, sessionId: getCliSessionId() }));
  });

syncCmd
  .command("lint-delta [vault]")
  .description("compare lint errors against a base ref; block only on new errors")
  .option("--base-ref <ref>", "base git ref to compare against", "origin/main")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runSyncLintDelta({ vault: v.vault, baseRef: opts.baseRef }));
  });

// backup — grouped under a parent command
const backupCmd = program.command("backup").description("manage S3-compatible remote backup");

backupCmd
  .command("sync [vault]")
  .description("sync vault to S3-compatible remote backup")
  .option("--dry-run", "list actions without executing")
  .option("--bucket <name>", "S3 bucket name")
  .option("--endpoint <url>", "S3 endpoint URL")
  .option("--region <region>", "S3 region", "us-east-1")
  .option("--prune", "delete orphaned S3 objects not in vault", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) { emit({ exitCode: v.exitCode, result: v.payload }); return; }
    const home = resolveSkillwikiHome();
    const dotenv = await parseDotenvFile(configPath(home));
    emit(await runBackupSync({
      vault: v.vault,
      bucket: opts.bucket ?? dotenv["BACKUP_BUCKET"] ?? "",
      endpoint: opts.endpoint ?? dotenv["BACKUP_ENDPOINT"] ?? "",
      region: opts.region ?? dotenv["BACKUP_REGION"] ?? "us-east-1",
      accessKeyId: dotenv["BACKUP_ACCESS_KEY_ID"] ?? "",
      secretAccessKey: dotenv["BACKUP_SECRET_ACCESS_KEY"] ?? "",
      dryRun: opts.dryRun,
      prune: opts.prune,
    }), v.vault);
  });

backupCmd
  .command("restore [vault]")
  .description("restore vault from S3-compatible remote backup")
  .option("--bucket <name>", "S3 bucket name")
  .option("--endpoint <url>", "S3 endpoint URL")
  .option("--region <region>", "S3 region", "us-east-1")
  .option("--target <dir>", "restore target directory (defaults to vault)")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) { emit({ exitCode: v.exitCode, result: v.payload }); return; }
    const home = resolveSkillwikiHome();
    const dotenv = await parseDotenvFile(configPath(home));
    return emitGuardedVaultWrite(
      v.vault,
      "backup restore",
      () => runBackupRestore({
        vault: v.vault,
        bucket: opts.bucket ?? dotenv["BACKUP_BUCKET"] ?? "",
        endpoint: opts.endpoint ?? dotenv["BACKUP_ENDPOINT"] ?? "",
        region: opts.region ?? dotenv["BACKUP_REGION"] ?? "us-east-1",
        accessKeyId: dotenv["BACKUP_ACCESS_KEY_ID"] ?? "",
        secretAccessKey: dotenv["BACKUP_SECRET_ACCESS_KEY"] ?? "",
        target: opts.target,
      })
    );
  });

// seed
program
  .command("seed [vault]")
  .description("populate a vault with example content")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "seed",
      () => runSeed({ vault: v.vault })
    );
  });

// observe
program
  .command("observe [vault]")
  .description("create a raw transcript observation entry")
  .requiredOption("--text <text>", "observation text")
  .option("--kind <kind>", "observation kind (note|bug|task|idea|session-log)", "task")
  .option("--project <slug>", "associated project slug (required for task/bug claim detection)")
  .option("--severity <level>", "severity (P0 escapes daily capture budget)")
  .option("--capture-budget <n>", "override daily capture budget", (s) => parseInt(s, 10))
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else return emitGuardedVaultWrite(
      v.vault,
      "observe",
      () => runObserve({
        vault: v.vault,
        text: opts.text,
        kind: opts.kind,
        project: opts.project,
        severity: opts.severity,
        captureBudget: opts.captureBudget,
      })
    );
  });

// session-brief
program
  .command("session-brief [vault]")
  .description("render or refresh the bounded startup session brief")
  .option("--project <slug>", "project slug, or auto for deterministic detection", "auto")
  .option("--write", "write meta/latest-session-brief.md and local cache files", false)
  .option("--agent-memory-run-state <path>", "explicit agent-memory latest-run JSON path")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.write) return emitManagedVaultWrite(
      v.vault,
      "session-brief --write",
      () => runSessionBrief({
        vault: v.vault,
        project: opts.project,
        write: true,
        agentMemoryRunState: opts.agentMemoryRunState,
        cwd: process.cwd(),
        env: { SKILLWIKI_PROJECT: process.env.SKILLWIKI_PROJECT }
      }),
      { postCommit: true }
    );
    else emit(await runSessionBrief({
      vault: v.vault,
      project: opts.project,
      write: false,
      agentMemoryRunState: opts.agentMemoryRunState,
      cwd: process.cwd(),
      env: { SKILLWIKI_PROJECT: process.env.SKILLWIKI_PROJECT }
    }), v.vault, { postCommit: false });
  });

const memoryCmd = program.command("memory").description("inspect derived agent memory caches");

memoryCmd
  .command("topics [vault]")
  .description("list topic-oriented memory from the optional derived cache")
  .option("--project <slug>", "filter topics by project slug")
  .option("--limit <n>", "maximum topics to return", (s) => parseInt(s, 10), 10)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runMemoryTopics({
      vault: v.vault,
      project: opts.project,
      limit: opts.limit,
    }), v.vault, { postCommit: false });
  });

memoryCmd
  .command("index [vault]")
  .description("build the derived project memory topic cache")
  .requiredOption("--project <slug>", "project slug")
  .option("--check", "report whether the local project memory cache is missing or stale without writing", false)
  .option("--if-stale", "rebuild the local project memory cache only when it is missing or stale", false)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (opts.check) emit(await runMemoryIndex({
      vault: v.vault,
      project: opts.project,
      check: true,
      ifStale: !!opts.ifStale,
    }), v.vault, { postCommit: false });
    else return emitGuardedVaultWrite(
      v.vault,
      opts.ifStale ? "memory index --if-stale" : "memory index",
      () => runMemoryIndex({
        vault: v.vault,
        project: opts.project,
        check: false,
        ifStale: !!opts.ifStale,
      }),
      { postCommit: false }
    );
  });

memoryCmd
  .command("recall [vault]")
  .description("recall bounded source summaries for a memory topic")
  .requiredOption("--project <slug>", "project slug")
  .requiredOption("--topic <slug>", "memory topic slug")
  .option("--scope <scope>", "memory scope: project, global, cross-agent, or all")
  .option("--limit <n>", "maximum sources to return", (s) => parseInt(s, 10), 10)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runMemoryRecall({
      vault: v.vault,
      project: opts.project,
      topic: opts.topic,
      scope: opts.scope,
      limit: opts.limit,
    }), v.vault, { postCommit: false });
  });

memoryCmd
  .command("review [vault]")
  .description("review deterministic memory gaps and cache drift without writing")
  .requiredOption("--project <slug>", "project slug")
  .option("--dry-run", "preview only; writes are not supported on this surface", false)
  .option("--pre-action <target>", "target slug, file path, command, or error signature to check against past failure memory")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runMemoryReview({
      vault: v.vault,
      project: opts.project,
      dryRun: !!opts.dryRun,
      preAction: opts.preAction,
    }), v.vault, { postCommit: false });
  });

memoryCmd
  .command("import [vault]")
  .description("preview or apply local memory imports into raw captures")
  .requiredOption("--from <path>", "source file or directory to scan")
  .requiredOption("--project <slug>", "project slug")
  .option("--dry-run", "preview only; do not write captures", false)
  .option("--apply", "write validated raw captures for ready entries", false)
  .option("--max-bytes <n>", "reject source files above this size", (s) => parseInt(s, 10), 200000)
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else if (!!opts.apply && !opts.dryRun) return emitGuardedVaultWrite(
      v.vault,
      "memory import --apply",
      () => runMemoryImport({
        vault: v.vault,
        from: opts.from,
        project: opts.project,
        apply: true,
        maxBytes: opts.maxBytes,
      }),
      { postCommit: true }
    );
    else emit(await runMemoryImport({
      vault: v.vault,
      from: opts.from,
      project: opts.project,
      apply: false,
      maxBytes: opts.maxBytes,
    }), v.vault, { postCommit: false });
  });

// ingest
program
  .command("ingest <source>")
  .description("ingest a source URL or local file into the vault")
  .requiredOption("--vault <path>", "vault root directory")
  .requiredOption("--type <type>", "typed-knowledge type (entity|concept|comparison|query)")
  .requiredOption("--title <title>", "page title")
  .option("--tags <csv>", "comma-separated tags")
  .option("--provenance <provenance>", "provenance (research|project)")
  .option("--html", "stamp html_render: true on the typed stub", false)
  .option("--dry-run", "preview without writing files", false)
  .action(async (source, opts) => {
    const tags = typeof opts.tags === "string"
      ? opts.tags.split(",").map((s: string) => s.trim()).filter((s: string) => s.length > 0)
      : [];
    if (opts.dryRun) {
      emit(await runIngest({
        source,
        vault: opts.vault,
        type: opts.type,
        title: opts.title,
        tags,
        provenance: opts.provenance,
        html: !!opts.html,
        dryRun: true,
      }), opts.vault, { postCommit: false });
      return;
    }
    return emitGuardedVaultWrite(
      opts.vault,
      "ingest",
      () => runIngest({
        source,
        vault: opts.vault,
        type: opts.type,
        title: opts.title,
        tags,
        provenance: opts.provenance,
        html: !!opts.html,
        dryRun: false,
      })
    );
  });

const fleetCmd = program.command("fleet").description("manage fleet topology metadata");

fleetCmd
  .command("validate <file>")
  .description("validate a fleet manifest")
  .action(async (file) => {
    emit(await runFleetValidate({ file }));
  });

fleetCmd
  .command("context [vault]")
  .description("render compact Runtime Host Context for SessionStart")
  .option("--file <path>", "fleet manifest path")
  .option("--host-id <id>", "explicit current fleet host id")
  .action(async (vault, opts) => {
    emit(await runFleetContext({
      vault,
      file: opts.file,
      hostId: opts.hostId,
      env: process.env,
      home: resolveSkillwikiHome(),
      cwd: process.cwd(),
      osHostname: process.env.HOSTNAME,
      user: process.env.USER,
    }));
  });

fleetCmd
  .command("health [vault]")
  .description("read-only health probe for skillwiki satellite hosts")
  .option("--file <path>", "fleet manifest path")
  .option("--host-id <id>", "explicit current fleet host id")
  .option("--json", "emit JSON result")
  .action(async (vault, opts) => {
    const r = await runFleetHealth({
      vault,
      file: opts.file,
      hostId: opts.hostId,
      json: !!opts.json,
      env: process.env,
      home: resolveSkillwikiHome(),
      cwd: process.cwd(),
      osHostname: process.env.HOSTNAME,
      user: process.env.USER,
    });
    emit(r, vault);
  });

// write-preflight — M1 dirty volume + M2 mission stop + M3 capture budget
program
  .command("write-preflight [vault]")
  .description("agent write gates: dirty volume, saturated mission stop, capture budget (analysis M1–M3)")
  .option("--command <name>", "command name for hygiene classification", "agent-write")
  .option("--dirty-threshold <n>", "expanded dirty-file threshold", (s) => parseInt(s, 10))
  .option("--skip-dirty", "skip dirty-volume gate", false)
  .option("--prior-artifact-file <path>", "prior cycle artifact path for saturation scan")
  .option("--prior-artifact-text <text>", "prior cycle artifact text for saturation scan")
  .option("--consecutive-no-decision <n>", "no-new-decision streak", (s) => parseInt(s, 10))
  .option("--no-decision-threshold <n>", "streak threshold", (s) => parseInt(s, 10))
  .option("--human-allow", "explicit human allow for saturated missions", false)
  .option("--mission-kind <kind>", "mission kind label (pilot-q, research-cycle, …)")
  .option("--skip-mission", "skip mission saturation gate", false)
  .option("--project <slug>", "project slug for capture budget")
  .option("--capture-day <date>", "YYYY-MM-DD for capture budget")
  .option("--capture-budget <n>", "daily capture budget", (s) => parseInt(s, 10))
  .option("--severity <level>", "severity (P0 escapes budget)")
  .option("--skip-budget", "skip capture budget gate", false)
  .option("--checks <list>", "comma list: dirty,mission,budget,all", "all")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runWritePreflightCommand({
      vault: v.vault,
      command: opts.command,
      dirtyThreshold: opts.dirtyThreshold,
      skipDirty: !!opts.skipDirty,
      priorArtifactFile: opts.priorArtifactFile,
      priorArtifactText: opts.priorArtifactText,
      consecutiveNoNewDecision: opts.consecutiveNoDecision,
      noDecisionThreshold: opts.noDecisionThreshold,
      humanAllow: !!opts.humanAllow,
      missionKind: opts.missionKind,
      skipMission: !!opts.skipMission,
      project: opts.project,
      captureDay: opts.captureDay,
      captureBudget: opts.captureBudget,
      severity: opts.severity,
      skipBudget: !!opts.skipBudget,
      checks: opts.checks,
    }), undefined, { postCommit: false });
  });

const vectorsCmd = program.command("vectors").description("rebuildable local TF-IDF cache for optional hybrid query");
vectorsCmd
  .command("rebuild [vault]")
  .description("rebuild the derived TF-IDF cache under .skillwiki/vectors/")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runVectorsRebuild({ vault: v.vault }), v.vault, { postCommit: false });
  });
vectorsCmd
  .command("status [vault]")
  .description("report whether the derived TF-IDF cache exists")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runVectorsStatus({ vault: v.vault }), v.vault, { postCommit: false });
  });
vectorsCmd
  .command("reindex-page <page> [vault]")
  .description("incrementally reindex a single page in the TF-IDF cache")
  .option("--wiki <name>", "wiki profile name")
  .action(async (page, vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runVectorsReindexPage({ vault: v.vault, page }), v.vault, { postCommit: false });
  });
vectorsCmd
  .command("prune-page [vault]")
  .description("prune deleted pages from the TF-IDF cache")
  .option("--dry-run", "report orphans without pruning")
  .option("--wiki <name>", "wiki profile name")
  .action(async (vault, opts) => {
    const v = await resolveVaultArg(vault, opts.wiki);
    if (!v.ok) emit({ exitCode: v.exitCode, result: v.payload });
    else emit(await runVectorsPrunePage({ vault: v.vault, dryRun: opts.dryRun }), v.vault, { postCommit: false });
  });

// Emit deprecation warnings for any installed skills marked deprecated
program
  .command("mcp")
  .description("start stdio Model Context Protocol server (read-only vault tools)")
  .action(async () => {
    await runSkillwikiMcpStdio();
  });

const mcpAuthCmd = program.command("mcp-auth").description("attended HTTP MCP host-id bearer issuance (metal)");
mcpAuthCmd
  .command("issue-host")
  .description("append a host-id hash to the metal map; print raw once on a TTY")
  .requiredOption("--host-id <id>", "host identity to bind")
  .option("--map <path>", "hash map file (defaults to SKILLWIKI_MCP_TOKEN_MAP)")
  .option("--allowed-vaults <ids>", "comma-separated exact vault ids; omit for default vault only")
  .option("--write", "append the hash (default is dry-run)", false)
  .action(async (opts) => {
    const mapPath = opts.map || process.env.SKILLWIKI_MCP_TOKEN_MAP || "";
    const allowedVaults = String(opts.allowedVaults ?? "")
      .split(/[,\s]+/)
      .map((id: string) => id.trim())
      .filter(Boolean);
    emit(await runMcpAuthIssueHost({
      hostId: String(opts.hostId),
      mapPath,
      write: !!opts.write,
      allowedVaults,
    }));
  });

for (const w of getDeprecatedWarnings(resolveSkillwikiHome())) {
  process.stderr.write(w + "\n");
}

// Background auto-update check (non-blocking, 24h cache)
triggerAutoUpdate(resolveSkillwikiHome(), pkg.version);

program.parseAsync(process.argv).catch((e) => {
  process.stdout.write(JSON.stringify({ ok: false, error: "INTERNAL", detail: { message: String(e) } }) + "\n");
  process.exit(ExitCode.INTERNAL_ERROR);
});
