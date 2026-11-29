import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  VAULT_HYGIENE_GENERATED_COMMIT_PATHS,
  VAULT_HYGIENE_GITIGNORE_PATTERNS,
  VAULT_SYNC_FILTER_REQUIRED_EXCLUDES,
  mergeGitignore,
  renderVaultGitignoreTemplate,
} from "../../src/utils/vault-hygiene-ignores.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

describe("DS_Store hygiene ignore contract", () => {
  it("requires .DS_Store and ._.DS_Store in gitignore patterns", () => {
    expect(VAULT_HYGIENE_GITIGNORE_PATTERNS).toContain(".DS_Store");
    expect(VAULT_HYGIENE_GITIGNORE_PATTERNS).toContain("._.DS_Store");
  });

  it("requires .DS_Store and ._.DS_Store in rclone sync excludes", () => {
    expect(VAULT_SYNC_FILTER_REQUIRED_EXCLUDES).toContain(".DS_Store");
    expect(VAULT_SYNC_FILTER_REQUIRED_EXCLUDES).toContain("._.DS_Store");
  });

  it("unstages both DS_Store forms from generated commits", () => {
    expect(VAULT_HYGIENE_GENERATED_COMMIT_PATHS).toContain(".DS_Store");
    expect(VAULT_HYGIENE_GENERATED_COMMIT_PATHS).toContain("._.DS_Store");
  });

  it("renders each DS_Store pattern once in the gitignore template", () => {
    const text = renderVaultGitignoreTemplate();
    expect(text.match(/^\.DS_Store$/gm)).toHaveLength(1);
    expect(text.match(/^\._\.DS_Store$/gm)).toHaveLength(1);
  });

  it("merges both DS_Store patterns into an existing gitignore", () => {
    const merged = mergeGitignore("custom-keep\n", VAULT_HYGIENE_GITIGNORE_PATTERNS);
    expect(merged.changed).toBe(true);
    expect(merged.added).toContain(".DS_Store");
    expect(merged.added).toContain("._.DS_Store");
    expect(merged.text).toContain("custom-keep");
  });

  it("keeps the repo rclone filter's DS_Store coverage", () => {
    const filter = readFileSync(
      join(REPO_ROOT, "packages", "vault-sync", "filters", "wiki-push-filters.txt"),
      "utf8",
    );
    expect(filter).toContain("- .DS_Store");
    expect(filter).toContain("- ._.DS_Store");
    expect(filter).toContain("- ._*");
  });
});
