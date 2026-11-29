import { afterEach, describe, expect, it } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  type Dirent,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDsStoreNoise } from "../../src/doctor/probes/ds-store-noise.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function createVault(): string {
  const vault = mkdtempSync(join(tmpdir(), "doctor-ds-store-"));
  roots.push(vault);
  return vault;
}

function writeDsStore(dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".DS_Store"), "mock binary");
}

describe("ds_store_noise vault-wide scan", () => {
  it("finds a .DS_Store at the vault root", () => {
    const vault = createVault();
    writeDsStore(vault);

    const res = checkDsStoreNoise(vault);

    expect(res.status).toBe("warn");
    expect(res.detail).toContain("1 .DS_Store file(s) found (.DS_Store)");
  });

  it("finds root, nested project, and non-standard folder .DS_Store files", () => {
    const vault = createVault();
    writeDsStore(vault);
    writeDsStore(join(vault, "projects", "demo"));
    writeDsStore(join(vault, "notes", "daily"));

    const res = checkDsStoreNoise(vault);

    expect(res.status).toBe("warn");
    expect(res.detail).toContain("3 .DS_Store file(s) found");
    expect(res.detail).toContain("projects/demo/.DS_Store");
    expect(res.detail).toContain("notes/daily/.DS_Store");
    expect(res.detail).toContain("files retained");
    expect(res.detail).not.toContain("-delete");
  });

  it("reports AppleDouble Finder metadata and preserves its bytes", () => {
    const vault = createVault();
    writeFileSync(join(vault, "._.DS_Store"), "metadata");
    const res = checkDsStoreNoise(vault);
    expect(res.status).toBe("warn");
    expect(res.detail).toContain("._.DS_Store");
    expect(readFileSync(join(vault, "._.DS_Store"), "utf8")).toBe("metadata");
    expect(res.detail).toContain("files retained");
  });

  it("skips .git and node_modules at any depth", () => {
    const vault = createVault();
    writeDsStore(join(vault, ".git"));
    writeDsStore(join(vault, "node_modules", "pkg"));
    writeDsStore(join(vault, "projects", ".git"));
    writeDsStore(join(vault, "projects", "node_modules", "pkg"));
    writeDsStore(join(vault, "projects", "keep"));

    const res = checkDsStoreNoise(vault);

    expect(res.status).toBe("warn");
    expect(res.detail).toContain("1 .DS_Store file(s) found");
    expect(res.detail).toContain("projects/keep/.DS_Store");
    expect(res.detail).not.toContain(".git/.DS_Store");
    expect(res.detail).not.toContain("node_modules");
  });

  it.skipIf(process.platform === "win32")("does not follow symlinks out of the vault", () => {
    const outside = createVault();
    writeDsStore(outside);
    const outsideFile = join(outside, "target");
    writeFileSync(outsideFile, "outside");

    const vault = createVault();
    mkdirSync(join(vault, "raw"), { recursive: true });
    symlinkSync(outside, join(vault, "linked"), "dir");
    symlinkSync(outsideFile, join(vault, "raw", ".DS_Store"), "file");

    const res = checkDsStoreNoise(vault);

    expect(res.status).toBe("pass");
    expect(res.detail).toContain("No .DS_Store files found");
  });

  it("reports unreadable directories honestly alongside findings", () => {
    const vault = createVault();
    writeDsStore(vault);
    mkdirSync(join(vault, "projects"), { recursive: true });

    const readDir = (dir: string): Dirent[] => {
      if (dir === join(vault, "projects")) throw new Error("EACCES");
      return readdirSync(dir, { withFileTypes: true });
    };
    const res = checkDsStoreNoise(vault, { readDir });

    expect(res.status).toBe("warn");
    expect(res.detail).toContain("1 .DS_Store file(s) found");
    expect(res.detail).toContain("1 directory unreadable");
    expect(res.detail).toContain("scan incomplete");
    expect(res.detail).toContain("projects");
  });

  it("does not claim a clean scan when directories are unreadable", () => {
    const vault = createVault();
    mkdirSync(join(vault, "projects"), { recursive: true });

    const readDir = (dir: string): Dirent[] => {
      if (dir === join(vault, "projects")) throw new Error("EACCES");
      return readdirSync(dir, { withFileTypes: true });
    };
    const res = checkDsStoreNoise(vault, { readDir });

    expect(res.status).toBe("warn");
    expect(res.detail).toContain("1 directory unreadable");
    expect(res.detail).toContain("scan incomplete");
    expect(res.detail).not.toContain("No .DS_Store files found");
  });

  it("reports an unreadable vault root as an advisory warning", () => {
    const vault = createVault();
    const res = checkDsStoreNoise(vault, {
      readDir: () => {
        throw new Error("EACCES");
      },
    });

    expect(res.status).toBe("warn");
    expect(res.detail).toContain("1 directory unreadable");
    expect(res.detail).toContain("scan incomplete: .");
  });

  it("keeps the existing skip and clean behavior", () => {
    const missing = checkDsStoreNoise(undefined);
    expect(missing.status).toBe("pass");
    expect(missing.detail).toContain("check skipped");

    const vault = createVault();
    mkdirSync(join(vault, "raw"), { recursive: true });
    const clean = checkDsStoreNoise(vault);
    expect(clean.status).toBe("pass");
    expect(clean.detail).toContain("No .DS_Store files found");
  });
});
