import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chmodSync, rmSync, mkdtempSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temporaryRoots: string[] = [];
function tempDir(prefix: string): string {
  const root = mkdtempSync(prefix);
  temporaryRoots.push(root);
  return root;
}
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const SKILLS_DIR = join(__dirname, "..", "..", "..", "skills");
const CODEX_PLUGIN_ROOT = join(__dirname, "..", "..", "..", "codex-skills");
const REPO_ROOT = join(__dirname, "..", "..", "..", "..");
const CLAUDE_HOOK = join(SKILLS_DIR, "hooks", "session-start");
const CODEX_RUN_HOOK = join(CODEX_PLUGIN_ROOT, "hooks", "run-hook.cmd");
const CODEX_HOOKS_MANIFEST = join(CODEX_PLUGIN_ROOT, "hooks", "hooks-codex.json");
const ROOT_AGY_RUN_HOOK = join(REPO_ROOT, "hooks", "run-hook.cmd");

function tempProject(): string {
  const project = tempDir(join(tmpdir(), "skillwiki-hook-project-"));
  mkdirSync(join(project, ".claude"), { recursive: true });
  return project;
}

function writeDevLoopConfig(project: string, yaml: string): void {
  writeFileSync(
    join(project, ".claude", "dev-loop.config.md"),
    ["# Dev Loop", "", "```yaml", yaml.trim(), "```", ""].join("\n"),
  );
}

function parseAdditionalContext(output: string): string {
  const parsed = JSON.parse(output);
  return parsed.hookSpecificOutput.additionalContext;
}

function runClaudeHook(cwd: string, extraEnv: Record<string, string> = {}): string {
  const output = execFileSync("bash", [CLAUDE_HOOK], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PLUGIN_ROOT: SKILLS_DIR,
      ...extraEnv,
    },
    encoding: "utf8",
    timeout: 15_000,
    killSignal: "SIGKILL",
  });
  return parseAdditionalContext(output);
}

function runCodexHook(cwd: string, extraEnv: Record<string, string> = {}): string {
  const output = execFileSync("bash", [CODEX_RUN_HOOK, "session-start-codex"], {
    cwd,
    env: {
      ...process.env,
      PLUGIN_ROOT: CODEX_PLUGIN_ROOT,
      CLAUDE_PLUGIN_ROOT: "",
      ...extraEnv,
    },
    encoding: "utf8",
    timeout: 15_000,
    killSignal: "SIGKILL",
  });
  return parseAdditionalContext(output);
}

function runRootAgyHook(cwd: string, extraEnv: Record<string, string> = {}): string {
  const output = execFileSync("bash", [ROOT_AGY_RUN_HOOK, "session-start"], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PLUGIN_ROOT: REPO_ROOT,
      ...extraEnv,
    },
    encoding: "utf8",
    timeout: 15_000,
    killSignal: "SIGKILL",
  });
  return parseAdditionalContext(output);
}

function tempVault(): string {
  const vault = tempDir(join(tmpdir(), "skillwiki-hook-vault-"));
  mkdirSync(join(vault, ".skillwiki"), { recursive: true });
  mkdirSync(join(vault, "meta"), { recursive: true });
  writeFileSync(join(vault, "SCHEMA.md"), "# Schema\n");
  writeFileSync(join(vault, "index.md"), "# Index\n");
  writeFileSync(join(vault, "log.md"), "# Log\n");
  return vault;
}

function writeCacheBrief(vault: string, body: string): string {
  const path = join(vault, ".skillwiki", "session-brief.md");
  writeFileSync(path, body);
  return path;
}

function writeOversizedUnicodeBrief(vault: string): string {
  const line = "记忆胶囊 🧠 café — multiline ünïcode 🚀 中文";
  const body = [
    "# Session Brief",
    "",
    "FIRST_LINE_VISIBLE",
    "中".repeat(700),
    ...Array.from({ length: 300 }, (_, index) => `${index}: ${line}`),
    "",
    "TAIL_MARKER_SHOULD_BE_OMITTED",
    "",
  ].join("\n");
  return writeCacheBrief(vault, body);
}

function setAgeHours(path: string, hours: number): void {
  const time = new Date(Date.now() - hours * 60 * 60 * 1000);
  utimesSync(path, time, time);
}

function fakeSkillwikiBin(script: string): string {
  const bin = tempDir(join(tmpdir(), "skillwiki-hook-bin-"));
  const file = join(bin, "skillwiki");
  writeFileSync(file, script);
  chmodSync(file, 0o755);
  return bin;
}

function fakeGnuStatBin(epoch: number): string {
  const bin = tempDir(join(tmpdir(), "skillwiki-hook-stat-"));
  const file = join(bin, "stat");
  writeFileSync(
    file,
    `#!/usr/bin/env bash
if [ "\${1:-}" = "-c" ] && [ "\${2:-}" = "%Y" ]; then
  printf '${epoch}\\n'
  exit 0
fi
if [ "\${1:-}" = "-f" ] && [ "\${2:-}" = "%m" ]; then
  printf '/\\n'
  exit 0
fi
exit 64
`,
  );
  chmodSync(file, 0o755);
  return bin;
}

describe("SessionStart hook", () => {
  it.each(process.platform === "darwin" ? ["bash", "/bin/bash"] : ["bash"])(
    "escapes a full-sized Unicode context promptly with %s",
    (shell) => {
      const context = 'Wiki "quoted" \\ path\t中文\r\n\b\f\u0001\n'.repeat(800);
      const escaped = execFileSync(shell, [
        "-c", 'source "$1"; IFS= read -r -d "" context || true; escape_for_json "$context"', "skillwiki-escape-test",
        join(SKILLS_DIR, "hooks", "session-context"),
      ], { input: context, encoding: "utf8", timeout: 5_000, killSignal: "SIGKILL" });

      expect(JSON.parse(`"${escaped}"`)).toBe(context);
    },
  );

  it("defaults to the built-in adaptive native workflow without project config", () => {
    const project = tempProject();

    const context = runClaudeHook(project);

    expect(context).toContain("## Project Workflow Profile");
    expect(context).toContain("- `workflow_selection`: `adaptive`");
    expect(context).toContain("- `workflow_profile`: `native`");
    expect(context).toContain("- authority: `builtin_adaptive`");
    expect(context).toContain("- `prd_layer`: `manual`");
    expect(context).toContain("- `prd_pipeline`: `single-pass`");
    expect(context).toContain("Do not force Superpowers or `EnterPlanMode` gating.");
  });

  it("keeps installed or configured providers inactive under fixed native", () => {
    const project = tempProject();
    writeDevLoopConfig(
      project,
      "workflow_selection: fixed\nworkflow_profile: native\nprd_layer: superpowers",
    );

    const context = runClaudeHook(project);

    expect(context).toContain("## Project Workflow Profile");
    expect(context).toContain("Detected `.claude/dev-loop.config.md`");
    expect(context).toContain("- `workflow_selection`: `fixed`");
    expect(context).toContain("- `workflow_profile`: `native`");
    expect(context).toContain("- `prd_layer`: `superpowers`");
    expect(context).toContain("- `prd_pipeline`: `single-pass`");
    expect(context).toContain("Installation proves availability, never activation.");
    expect(context).toContain("Do not force Superpowers or `EnterPlanMode` gating.");
  });

  it("selects guided adaptively from durable capability evidence", () => {
    const project = tempProject();
    writeDevLoopConfig(
      project,
      "workflow_selection: adaptive\nworkflow_capability: needs-guidance\nworkflow_risk: routine\nprd_layer: tdd",
    );

    const context = runClaudeHook(project);

    expect(context).toContain("- `workflow_selection`: `adaptive`");
    expect(context).toContain("- `workflow_profile`: `guided`");
    expect(context).toContain("- `workflow_capability`: `needs-guidance`");
    expect(context).toContain("- `prd_pipeline`: `tdd-first`");
    expect(context).toContain("Use only targeted guidance");
    expect(context).toContain("do not run the complete Superpowers sequence");
  });

  it("activates full only from an explicit fixed profile", () => {
    const project = tempProject();
    writeDevLoopConfig(
      project,
      "workflow_selection: fixed\nworkflow_profile: full\nprd_layer: superpowers\nprd_pipeline: full",
    );

    const context = runClaudeHook(project);

    expect(context).toContain("- `workflow_profile`: `full`");
    expect(context).toContain("- authority: `project`");
    expect(context).toContain("Explicit full compatibility workflow is active.");
    expect(context).toContain("ensure `EnterPlanMode` is gated with `wiki-gate-plan-mode`");
  });

  it("keeps explicit legacy superpowers full configuration compatible", () => {
    const project = tempProject();
    mkdirSync(join(project, "packages", "cli"), { recursive: true });
    writeDevLoopConfig(project, "prd_layer: superpowers\nprd_pipeline: full");

    const context = runClaudeHook(join(project, "packages", "cli"));

    expect(context).toContain("- `workflow_selection`: `fixed`");
    expect(context).toContain("- `workflow_profile`: `full`");
    expect(context).toContain("- authority: `project_legacy`");
    expect(context).toContain("- `prd_layer`: `superpowers`");
    expect(context).toContain("- `prd_pipeline`: `full`");
  });

  it("fails closed for fixed selection without a profile", () => {
    const project = tempProject();
    writeDevLoopConfig(project, "workflow_selection: fixed\nprd_layer: superpowers");

    const context = runClaudeHook(project);

    expect(context).toContain("- `workflow_profile`: `unresolved`");
    expect(context).toContain("- workflow status: `unresolved`");
    expect(context).toContain("fixed selection requires `workflow_profile`");
    expect(context).toContain("Fail closed");
    expect(context).not.toContain("Explicit full compatibility workflow is active.");
  });

  it("declares a Codex-specific SessionStart hook entrypoint", () => {
    const manifest = JSON.parse(readFileSync(CODEX_HOOKS_MANIFEST, "utf8"));
    const hook = manifest.hooks.SessionStart[0].hooks[0];

    expect(manifest.hooks.SessionStart[0].matcher).toBe("startup|resume|clear");
    expect(hook.command).toContain("${PLUGIN_ROOT}/hooks/run-hook.cmd");
    expect(hook.command).toContain("session-start-codex");
  });

  it("Claude and Codex inject the same resolved workflow policy", () => {
    const project = tempProject();
    writeDevLoopConfig(
      project,
      "workflow_selection: adaptive\nworkflow_risk: elevated\nprd_layer: tdd",
    );

    const claudeContext = runClaudeHook(project);
    const codexContext = runCodexHook(project);

    for (const expected of [
      "- `workflow_selection`: `adaptive`",
      "- `workflow_profile`: `guided`",
      "- `workflow_risk`: `elevated`",
      "- authority: `project`",
      "- `prd_layer`: `tdd`",
      "- `prd_pipeline`: `tdd-first`",
    ]) {
      expect(claudeContext).toContain(expected);
      expect(codexContext).toContain(expected);
    }
    expect(codexContext).toContain("Skillwiki is active for this workspace.");
    expect(codexContext).toContain("# SkillWiki Activation");
    expect(codexContext).toContain("invoke `using-skillwiki`");
    expect(codexContext).not.toContain("name: using-skillwiki");
    expect(codexContext).not.toContain("When to Use These Skills");
  });

  it("root Antigravity hook reads using-skillwiki from the root skills mirror", () => {
    const project = tempProject();

    const context = runRootAgyHook(project);

    expect(context).toContain("Skillwiki is active for this workspace.");
    expect(context).toContain("# SkillWiki Activation");
    expect(context).not.toContain("Error reading using-skillwiki skill");
    expect(context).not.toContain("name: using-skillwiki");
  });

  it("injects a fresh cached session brief after essential guidance", () => {
    const project = tempProject();
    const vault = tempVault();
    writeCacheBrief(vault, "# Session Brief\n\nFresh cached memory capsule.\n");

    const context = runClaudeHook(project, { WIKI_PATH: vault });

    expect(context).toContain("## Dynamic Session Memory");
    expect(context).toContain("Fresh cached memory capsule.");
    expect(context.indexOf("# SkillWiki Activation")).toBeLessThan(context.indexOf("## Dynamic Session Memory"));
    expect(context.indexOf("## Project Workflow Profile")).toBeLessThan(context.indexOf("## Dynamic Session Memory"));
  });

  it("orders complete essential guidance before bounded Unicode session memory", () => {
    const project = tempProject();
    const vault = tempVault();
    writeOversizedUnicodeBrief(vault);

    const context = runClaudeHook(project, { WIKI_PATH: vault });

    const activation = context.indexOf("# SkillWiki Activation");
    const workflow = context.indexOf("## Project Workflow Profile");
    const memory = context.indexOf("## Dynamic Session Memory");

    expect(activation).toBeGreaterThanOrEqual(0);
    expect(workflow).toBeGreaterThanOrEqual(0);
    expect(memory).toBeGreaterThanOrEqual(0);
    expect(activation).toBeLessThan(memory);
    expect(workflow).toBeLessThan(memory);
    expect(context.indexOf("## Runtime Host Context")).toBeLessThan(memory);

    expect(context).toContain("## Managed-Write Safety");
    expect(context).toContain("## Drift and Canonical Paths");
    expect(context).toContain("- `workflow_profile`: `native`");

    const memorySection = context.slice(memory);
    expect(Buffer.byteLength(memorySection, "utf8")).toBeLessThanOrEqual(3072);
    expect(memorySection).toContain("FIRST_LINE_VISIBLE");
    expect(memorySection).not.toContain("TAIL_MARKER_SHOULD_BE_OMITTED");
    expect(memorySection).toContain("Optional memory truncated");
    expect(memorySection).toMatch(/showing first \d+ of \d+ bytes \(\d+ bytes omitted\)/);
    const shownBytes = Number(memorySection.match(/showing first (\d+) of/)?.[1]);
    expect(shownBytes).toBeGreaterThan(0);
    expect(shownBytes).toBeLessThanOrEqual(2048);
    expect(memorySection).toContain("wiki_read_page");
    expect(memorySection).toContain("meta/latest-session-brief.md");
    expect(memorySection).toContain("may differ from this local or computed brief");
    expect(Buffer.byteLength(context, "utf8")).toBeLessThanOrEqual(10_000);
    expect(memorySection).toContain("never mutate the vault");
    expect(context).not.toContain("\uFFFD");
  });

  it("keeps large-memory startup under the Codex budget in every shipped hook", () => {
    const project = tempProject();
    const vault = tempVault();
    writeOversizedUnicodeBrief(vault);
    for (const runHook of [runClaudeHook, runCodexHook, runRootAgyHook]) {
      const context = runHook(project, { WIKI_PATH: vault });
      expect(Buffer.byteLength(context, "utf8")).toBeLessThanOrEqual(10_000);
      expect(context.indexOf("## Managed-Write Safety")).toBeLessThan(context.indexOf("## Dynamic Session Memory"));
      expect(context).toContain("Optional memory truncated");
    }
  });

  it("preserves short Unicode session memory without an omission marker", () => {
    const project = tempProject();
    const vault = tempVault();
    writeCacheBrief(vault, "# Session Brief\n\nShort 记忆 🧠 café capsule.\n");

    const context = runClaudeHook(project, { WIKI_PATH: vault });

    expect(context).toContain("Short 记忆 🧠 café capsule.");
    expect(context).not.toContain("Optional memory truncated");
    expect(context.indexOf("# SkillWiki Activation")).toBeLessThan(context.indexOf("## Dynamic Session Memory"));
  });

  it("uses an MCP-first retrieval hint when a protected vault memory is truncated", () => {
    const project = tempProject();
    const vault = tempVault();
    writeOversizedUnicodeBrief(vault);
    const bin = fakeSkillwikiBin(`#!/usr/bin/env bash
if [ "\${1:-}" = "--human" ] && [ "\${2:-}" = "fleet" ] && [ "\${3:-}" = "context" ]; then
  cat <<'OUT'
## Runtime Host Context

- Current machine: \`sg01\` (source: \`SKILLWIKI_HOST_ID\`)
- Fleet role: \`snapshotter\`; protected: \`true\`; writes_to: \`github\`
- Guidance: this session is already on \`sg01\`.
OUT
  exit 0
fi
exit 42
`);

    const context = runClaudeHook(project, {
      WIKI_PATH: vault,
      SKILLWIKI_HOST_ID: "sg01",
      PATH: `${bin}:${process.env.PATH ?? ""}`,
    });

    const memorySection = context.slice(context.indexOf("## Dynamic Session Memory"));
    expect(memorySection).toContain("The bound vault is protected");
    expect(memorySection).toContain("wiki_read_page");
    expect(memorySection).toContain("do not use local writes or mutate the vault");
    expect(memorySection).not.toContain("read-only `skillwiki session-brief`");
  });

  it("uses committed latest-session-brief when the local cache is missing", () => {
    const project = tempProject();
    const vault = tempVault();
    writeFileSync(join(vault, "meta", "latest-session-brief.md"), `---
title: Latest Session Brief
created: 2026-06-11
updated: 2026-06-11
type: meta
tags: [generated, session-brief]
generated_by: skillwiki session-brief
generated_at: 2026-06-11T00:00:00Z
generated_kind: session-brief
---

# Session Brief

Committed memory capsule.
`);

    const context = runClaudeHook(project, { WIKI_PATH: vault });

    expect(context).toContain("## Dynamic Session Memory");
    expect(context).toContain("Committed memory capsule.");
  });

  it("warns when using a 24-72h stale cache", () => {
    const project = tempProject();
    const vault = tempVault();
    const cache = writeCacheBrief(vault, "# Session Brief\n\nStale but acceptable capsule.\n");
    setAgeHours(cache, 30);

    const context = runClaudeHook(project, { WIKI_PATH: vault });

    expect(context).toContain("Session brief age: stale");
    expect(context).toContain("Stale but acceptable capsule.");
  });

  it("reads GNU stat mtime before the BSD stat fallback", () => {
    const project = tempProject();
    const vault = tempVault();
    const statBin = fakeGnuStatBin(Math.floor(Date.now() / 1000));
    writeCacheBrief(vault, "# Session Brief\n\nLinux cached memory capsule.\n");

    const context = runClaudeHook(project, {
      WIKI_PATH: vault,
      PATH: `${statBin}:${process.env.PATH ?? ""}`,
    });

    expect(context).toContain("## Dynamic Session Memory");
    expect(context).toContain("Linux cached memory capsule.");
  });

  it("Codex hook injects session memory from the Codex-native root", () => {
    const project = tempProject();
    const vault = tempVault();
    writeCacheBrief(vault, "# Session Brief\n\nCodex cached memory capsule.\n");

    const context = runCodexHook(project, { WIKI_PATH: vault });

    expect(context).toContain("## Dynamic Session Memory");
    expect(context).toContain("Codex cached memory capsule.");
  });

  it("root Antigravity hook injects session memory from the root mirror", () => {
    const project = tempProject();
    const vault = tempVault();
    writeCacheBrief(vault, "# Session Brief\n\nRoot hook memory capsule.\n");

    const context = runRootAgyHook(project, { WIKI_PATH: vault });

    expect(context).toContain("## Dynamic Session Memory");
    expect(context).toContain("Root hook memory capsule.");
  });

  it("injects Runtime Host Context from the skillwiki fleet context helper", () => {
    const project = tempProject();
    const vault = tempVault();
    const bin = fakeSkillwikiBin(`#!/usr/bin/env bash
if [ "\${1:-}" = "--human" ] && [ "\${2:-}" = "fleet" ] && [ "\${3:-}" = "context" ]; then
  cat <<'OUT'
## Runtime Host Context

- Current machine: \`sg01\` (source: \`SKILLWIKI_HOST_ID\`)
- OS hostname: \`sg01\`
- User: \`root\`
- Workspace: \`/root/llm-wiki\`
- Vault: \`/root/wiki\`
- Fleet role: \`snapshotter\`; protected: \`true\`; writes_to: \`github\`
- Self SSH aliases known in fleet: \`sg01\`, \`cloudsg01\`
- Declared outbound SSH from this source: none
- Guidance: this session is already on \`sg01\`; do not SSH to self aliases unless the user explicitly asks.
OUT
  exit 0
fi
exit 42
`);

    const context = runClaudeHook(project, {
      WIKI_PATH: vault,
      SKILLWIKI_HOST_ID: "sg01",
      PATH: `${bin}:${process.env.PATH ?? ""}`,
    });

    expect(context).toContain("## Runtime Host Context");
    expect(context).toContain("Current machine: `sg01`");
    expect(context).toContain("Self SSH aliases known in fleet: `sg01`, `cloudsg01`");
    expect(context.indexOf("## Runtime Host Context")).toBeLessThan(context.indexOf("# SkillWiki Activation"));
  });

  it("falls back to read-only session-brief computation when no file exists", () => {
    const project = tempProject();
    const vault = tempVault();
    const bin = fakeSkillwikiBin(`#!/usr/bin/env bash
printf '# Session Brief\\n\\nComputed read-only memory capsule.\\n'
`);

    const context = runClaudeHook(project, {
      WIKI_PATH: vault,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
    });

    expect(context).toContain("## Dynamic Session Memory");
    expect(context).toContain("read-only `skillwiki session-brief --project auto --human` fallback");
    expect(context).toContain("Computed read-only memory capsule.");
  });

  it("keeps startup context when read-only session-brief computation fails", () => {
    const project = tempProject();
    const vault = tempVault();
    const bin = fakeSkillwikiBin(`#!/usr/bin/env bash
exit 42
`);

    const context = runClaudeHook(project, {
      WIKI_PATH: vault,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
    });

    expect(context).toContain("Skillwiki is active for this workspace.");
    expect(context).toContain("# SkillWiki Activation");
    expect(context).not.toContain("## Dynamic Session Memory");
  });

  it("injects compact activation.md instead of the full using-skillwiki SKILL.md", () => {
    const project = tempProject();
    const skill = readFileSync(join(SKILLS_DIR, "using-skillwiki", "SKILL.md"), "utf8");

    const context = runClaudeHook(project);

    expect(context).toContain("# SkillWiki Activation");
    expect(context).toContain("invoke `using-skillwiki`");
    expect(context).not.toContain("When to Use These Skills");
    expect(context).not.toContain("name: using-skillwiki");
    expect(context.length).toBeLessThan(skill.length);
  });

  it("omits Dynamic Session Memory in AMH isolate collect directories", () => {
    const isolate = tempDir(join(tmpdir(), "amh-iso-"));
    mkdirSync(join(isolate, ".claude"), { recursive: true });
    const vault = tempVault();
    writeCacheBrief(vault, "# Session Brief\n\nWeekly work plan must not leak into isolate extracts.\n");

    const context = runClaudeHook(isolate, { WIKI_PATH: vault });

    expect(context).toContain("# SkillWiki Activation");
    expect(context).not.toContain("## Dynamic Session Memory");
    expect(context).not.toContain("Weekly work plan must not leak into isolate extracts.");
  });

  it("omits Dynamic Session Memory when SKILLWIKI_SKIP_SESSION_BRIEF=1", () => {
    const project = tempProject();
    const vault = tempVault();
    writeCacheBrief(vault, "# Session Brief\n\nSkipped by env.\n");

    const context = runClaudeHook(project, {
      WIKI_PATH: vault,
      SKILLWIKI_SKIP_SESSION_BRIEF: "1",
    });

    expect(context).not.toContain("## Dynamic Session Memory");
    expect(context).not.toContain("Skipped by env.");
    expect(context).toContain("# SkillWiki Activation");
  });
});
