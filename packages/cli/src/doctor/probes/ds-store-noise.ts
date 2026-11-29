import { existsSync, readdirSync, type Dirent } from "node:fs";
import { join } from "node:path";
import type { CheckResult, DoctorContext, DoctorProbe } from "../types.js";
import { check } from "./helpers.js";

export interface DsStoreScanOptions {
  /** Injectable directory reader; tests use it to simulate unreadable dirs. */
  readDir?: (dir: string) => Dirent[];
}

/**
 * Audit .DS_Store files across the whole vault tree.
 * Returns advisory warning (G11) with count and sample paths when found.
 * .git, node_modules, and symlinks are never followed.
 */
export function checkDsStoreNoise(
  resolvedPath: string | undefined,
  options: DsStoreScanOptions = {},
): CheckResult {
  if (resolvedPath === undefined) {
    return check("pass", "ds_store_noise", "No .DS_Store noise", "No vault path — check skipped");
  }
  if (!existsSync(resolvedPath)) {
    return check("pass", "ds_store_noise", "No .DS_Store noise", "Vault directory does not exist — check skipped");
  }

  const found: string[] = [];
  const unreadable: string[] = [];
  const readDir = options.readDir ?? ((dir: string) => readdirSync(dir, { withFileTypes: true }));

  function walk(dir: string, rel: string): void {
    let entries: Dirent[];
    try {
      entries = readDir(dir);
    } catch {
      unreadable.push(rel || ".");
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.name === ".DS_Store" || entry.name === "._.DS_Store") {
        found.push(entryRel);
      } else if (entry.isDirectory()) {
        if (entry.name === ".git" || entry.name === "node_modules") continue;
        walk(join(dir, entry.name), entryRel);
      }
    }
  }

  walk(resolvedPath, "");

  const unreadableNote = unreadable.length > 0
    ? `; ${unreadable.length} director${unreadable.length === 1 ? "y" : "ies"} unreadable — scan incomplete: ${unreadable.slice(0, 3).join(", ")}`
    : "";

  if (found.length === 0) {
    if (unreadable.length > 0) {
      return check(
        "warn",
        "ds_store_noise",
        "No .DS_Store noise",
        `${unreadable.length} director${unreadable.length === 1 ? "y" : "ies"} unreadable — .DS_Store scan incomplete: ${unreadable.slice(0, 3).join(", ")}`
      );
    }
    return check("pass", "ds_store_noise", "No .DS_Store noise", "No .DS_Store files found in vault");
  }

  const examples = found.slice(0, 3).join(", ");
  const more = found.length > 3 ? ", …" : "";
  return check(
    "warn",
    "ds_store_noise",
    "No .DS_Store noise",
    `${found.length} .DS_Store file(s) found (${examples}${more}); files retained; keep Finder metadata excluded from Git promotion and synchronization${unreadableNote}`
  );
}

export const dsStoreNoiseProbe: DoctorProbe = {
  id: "ds_store_noise",
  run(ctx: DoctorContext): CheckResult[] {
    return [checkDsStoreNoise(ctx.readOnlyScanRoot ?? ctx.resolvedPath)];
  },
};
