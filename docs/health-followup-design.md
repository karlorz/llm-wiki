# Startup and copy-health follow-up

## Agreed scope

The attended design review selected essential startup rules followed by a short
memory summary; explicit copy age and measured differences; the existing
snapshot freshness thresholds; recovered pull status with retained history;
and consistent Finder metadata reporting and exclusion. Existing metadata
files stay in place.

Release, installation refresh, and production configuration changes require a
separate approval after source review and tests.

## Acceptance

- A large or Unicode session brief cannot displace connection selection,
  managed-write safety, or the project workflow profile from startup context.
  Optional memory has a stated limit and a route to retrieve omitted context.
- Live content is compared with a pinned committed Git tree. Log events already
  represented in its deterministic `log.md` projection do not count as pending
  events. Missing or unreadable evidence remains unverified.
- Snapshot freshness comes from a successful `SNAPSHOT_COMPLETE schema=v1`
  record matching the compared Git commit. Commit age alone does not establish
  copy completion. At the default 30-minute cadence, warning and error
  thresholds remain 75 and 135 minutes.
- A later clearly identified successful pull can produce recovered status.
  Ambiguous or undated failures remain visible; logs are preserved.
- Finder metadata is reported across the vault with explicit exclusions.
  Nested `.DS_Store` and `._.DS_Store` paths are excluded from Git promotion and
  synchronization. Reporting performs no cleanup.

## Read-only production prerequisite check

On 2026-11-29, the existing `/root/wiki-git` checkout on sg01 had remote
`git@github.com:karlorz/wiki.git`, a clean tracked worktree, and HEAD
`d3d17b984ac9fad6a2ec359ab51766722954da3d`. A canonical successful snapshot
record matched that HEAD and origin at `2026-11-28T15:13:52Z`. The live vault
`/opt/skillwiki-mcp/vault` and checkout resolve to separate paths. This is a
point-in-time identity and provenance check; future configuration must
revalidate the intended vault binding and permissions.

## Platform evidence

Codex CLI 0.164.0 defaults each hook's model-visible additional context to
2,500 approximate tokens and preserves oversized output under a temporary
`hook_outputs` directory with a head/tail preview. Keep essential instructions
inside that budget and bound optional memory explicitly.

Source: https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/hooks/src/output_spill.rs
(accessed 2026-11-29).

The versioned byte estimator uses `ceil(UTF-8 bytes / 4)`, giving a 10,000-byte
threshold at the default setting. Source:
https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/utils/string/src/truncate.rs

## Implementation and verification

- Startup emits host context, workflow policy, and activation before optional
  memory. Memory body is capped at 2,048 UTF-8 bytes with an omission count.
  Retrieval distinguishes the published MCP brief from local/computed memory.
  Regression fixtures keep all three shipped hook variants within 10,000 bytes.
  Arbitrarily enlarged host or project policy text can still exceed that budget.
- `fetch_projection` reports the pinned commit, measurement time, successful
  snapshot timestamp, age, and explicit thresholds. Canonical outcomes are
  `pushed` and `no-change`. Live Markdown and event bodies are compared against
  committed content. This proves the configured checkout only; fleet-wide
  freshness requires separate observations from each host.
- Pull recovery requires a later same-host completion, a non-future timestamp,
  and no subsequent failure or unfinished attempt. Historical logs stay intact.
- Finder scans cover the vault root and nested directories, skipping `.git`,
  `node_modules`, and symlinks. Unreadable directories produce advisory warnings.
  Existing metadata bytes are retained; promotion and sync filters exclude them.

Parent verification on 2026-11-29: 174 tests passed across 10 focused files,
`tsc -p packages/cli/tsconfig.json --noEmit` passed, plugin materialization
check passed, Bash syntax checks passed, and `git diff --check` passed.
Full verification completed on 2026-11-29 after explicitly approved Go, npm,
and uv cache cleanup restored safe disk headroom. The CLI suite passed 2,501
tests with 3 skipped (213 files passed, 1 skipped). Its first run exposed one
older assertion expecting Finder deletion advice; that assertion now verifies
retained files and unchanged bytes. The complete rerun passed. Workspace
production builds and workspace typechecks passed, as did materialized-plugin
consistency and `git diff --check`. Final APFS Data usage was 86%, about 31 GiB
free. Production activation, installation, release, and configuration remain
separately attended actions.
