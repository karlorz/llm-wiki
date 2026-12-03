import { access, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ReconcileGate } from "../src/reconcile.js";
import { S3PutError, sha256Bytes } from "../src/txn.js";
import {
  wikiPagePublish,
  wikiWorkitemWrite,
  type WriteContext,
} from "../src/tools/writes.js";
import { makeS3Store, makeTempVault } from "./helpers.js";

const createdVaults: string[] = [];

async function tempVault(): Promise<string> {
  const vault = await makeTempVault();
  createdVaults.push(vault);
  return vault;
}

afterAll(async () => {
  await Promise.all(createdVaults.map((vault) => rm(vault, { recursive: true, force: true })));
});

function sha256Utf8(text: string): string {
  return sha256Bytes(Buffer.from(text, "utf8"));
}

type S3Store = ReturnType<typeof makeS3Store>;

async function makeCtx(
  vault: string,
  opts: { s3?: S3Store; getObject?: boolean; vaultId?: string } = {},
): Promise<WriteContext> {
  const gate = new ReconcileGate(async () => undefined);
  await gate.runFirst();
  const s3 = opts.s3 ?? makeS3Store();
  return {
    vaultDir: vault,
    vaultId: opts.vaultId,
    hostId: "test-host",
    gate,
    putObject: s3.putObject,
    getObject: opts.getObject === false ? undefined : s3.getObject,
  };
}

function page(title: string, body: string, type = "concept"): string {
  return `---
title: ${title}
created: 2026-09-01
updated: 2026-09-01
type: ${type}
tags: []
sources: [raw/transcripts/seed.md]
---
${body}
`;
}

function indexLinesFor(index: string, target: string): string[] {
  return index.split("\n").filter((line) => line.startsWith(`- [[${target}]]`));
}

describe("wiki_page_publish root index projection", () => {
  it("creates a typed page and adds it to the root index in the vault and S3", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store({ "index.md": "# Index\n" });
    const ctx = await makeCtx(vault, { s3 });
    const content = page("Beta Concept", "Beta body.");

    const result = await wikiPagePublish(ctx, { path: "concepts/beta.md", content });

    expect(result).toEqual({ ok: true, path: "concepts/beta.md" });
    expect(await readFile(join(vault, "concepts", "beta.md"), "utf8")).toBe(content);
    const index = await readFile(join(vault, "index.md"), "utf8");
    expect(indexLinesFor(index, "concepts/beta")).toEqual(["- [[concepts/beta]] — Beta Concept"]);
    expect(index).not.toContain("[[concepts/alpha]]");
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(index);
  });

  it("overwrites title and body, replaces the index entry, and preserves the unmanaged block", async () => {
    const vault = await tempVault();
    const unmanaged = [
      "# Old Index",
      "",
      "<!-- skillwiki:index-unmanaged:start -->",
      "Keep me",
      "<!-- skillwiki:index-unmanaged:end -->",
      "",
    ].join("\n");
    await writeFile(join(vault, "index.md"), unmanaged, "utf8");
    const ctx = await makeCtx(vault, { getObject: false });
    const original = await readFile(join(vault, "concepts", "alpha.md"), "utf8");

    const result = await wikiPagePublish(ctx, {
      path: "concepts/alpha.md",
      content: page("Alpha Renamed", "Renamed body."),
      base_sha256: sha256Utf8(original),
    });

    expect(result.ok).toBe(true);
    const index = await readFile(join(vault, "index.md"), "utf8");
    expect(indexLinesFor(index, "concepts/alpha")).toEqual(["- [[concepts/alpha]] — Alpha Renamed"]);
    expect(index).toContain("Keep me");
    expect(index).toContain("# Old Index");
  });

  it("keeps a single index entry when the same bytes are retried", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store();
    const ctx = await makeCtx(vault, { s3 });
    const content = page("Idempotent Concept", "Same bytes.");
    let indexPuts = 0;
    ctx.putObject = async (path, body) => {
      if (path === "index.md") indexPuts += 1;
      await s3.putObject(path, body);
    };

    const first = await wikiPagePublish(ctx, { path: "concepts/idem.md", content });
    expect(first.ok).toBe(true);
    const committed = await readFile(join(vault, "concepts", "idem.md"), "utf8");
    const second = await wikiPagePublish(ctx, {
      path: "concepts/idem.md",
      content: committed,
      base_sha256: sha256Bytes(Buffer.from(committed, "utf8")),
    });

    expect(second).toEqual({ ok: true, path: "concepts/idem.md" });
    const index = await readFile(join(vault, "index.md"), "utf8");
    expect(indexLinesFor(index, "concepts/idem")).toEqual([
      "- [[concepts/idem]] — Idempotent Concept",
    ]);
    expect(index.match(/\[\[concepts\/idem\]\]/g)).toHaveLength(1);
    expect(indexPuts).toBe(1);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(index);
  });

  it("retains both entries when two publishes run concurrently", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store();
    const ctx = await makeCtx(vault, { s3 });

    const [left, right] = await Promise.all([
      wikiPagePublish(ctx, { path: "concepts/left.md", content: page("Left Concept", "Left.") }),
      wikiPagePublish(ctx, {
        path: "queries/right.md",
        content: page("Right Query", "Right.", "query"),
      }),
    ]);

    expect(left.ok).toBe(true);
    expect(right.ok).toBe(true);
    const index = await readFile(join(vault, "index.md"), "utf8");
    expect(indexLinesFor(index, "concepts/left")).toEqual(["- [[concepts/left]] — Left Concept"]);
    expect(indexLinesFor(index, "queries/right")).toEqual(["- [[queries/right]] — Right Query"]);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(index);
  });

  it("never projects the index for stale, missing, or absent-with-base CAS failures", async () => {
    const vault = await tempVault();
    const original = await readFile(join(vault, "concepts", "alpha.md"), "utf8");
    const s3 = makeS3Store({ "concepts/alpha.md": original, "index.md": "# Index\n" });
    const ctx = await makeCtx(vault, { s3 });
    const indexBefore = await readFile(join(vault, "index.md"), "utf8");

    const stale = await wikiPagePublish(ctx, {
      path: "concepts/alpha.md",
      content: page("Stale Write", "stale"),
      base_sha256: "0".repeat(64),
    });
    expect(stale).toMatchObject({ ok: false, error: "FILE_CHANGED", path: "concepts/alpha.md" });

    const missingBase = await wikiPagePublish(ctx, {
      path: "concepts/alpha.md",
      content: page("No Base", "no base"),
    });
    expect(missingBase).toMatchObject({ ok: false, error: "USAGE" });

    const absentWithBase = await wikiPagePublish(ctx, {
      path: "concepts/absent.md",
      content: page("Absent", "absent"),
      base_sha256: "0".repeat(64),
    });
    expect(absentWithBase).toMatchObject({ ok: false, error: "FILE_CHANGED" });
    if (absentWithBase.ok) throw new Error("expected failure");
    expect(absentWithBase.currentVersion).toBe("sha256:absent");

    expect(await readFile(join(vault, "index.md"), "utf8")).toBe(indexBefore);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(indexBefore);
  });

  it("keeps vaults isolated when two vaults publish concurrently", async () => {
    const vaultA = await tempVault();
    const vaultB = await tempVault();
    const s3A = makeS3Store();
    const s3B = makeS3Store();
    const ctxA = await makeCtx(vaultA, { s3: s3A, vaultId: "central" });
    const ctxB = await makeCtx(vaultB, { s3: s3B, vaultId: "wiki-fin" });

    const [a, b] = await Promise.all([
      wikiPagePublish(ctxA, { path: "concepts/a.md", content: page("Vault A", "a") }),
      wikiPagePublish(ctxB, { path: "concepts/b.md", content: page("Vault B", "b") }),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);

    const indexA = await readFile(join(vaultA, "index.md"), "utf8");
    const indexB = await readFile(join(vaultB, "index.md"), "utf8");
    expect(indexA).toContain("[[concepts/a]]");
    expect(indexA).not.toContain("[[concepts/b]]");
    expect(indexB).toContain("[[concepts/b]]");
    expect(indexB).not.toContain("[[concepts/a]]");
    expect(s3A.store.get("index.md")?.toString("utf8")).toBe(indexA);
    expect(s3B.store.get("index.md")?.toString("utf8")).toBe(indexB);
  });

  it("preserves canonical sibling entries while refreshing a drifted local index", async () => {
    const vault = await tempVault();
    const canonical = [
      "# Vault Index",
      "",
      "## Concepts",
      "",
      "- [[concepts/ghost]] — Ghost",
      "",
      "<!-- skillwiki:index-unmanaged:start -->",
      "Canonical note",
      "<!-- skillwiki:index-unmanaged:end -->",
      "",
    ].join("\n");
    await writeFile(join(vault, "index.md"), "# Local Drift\n", "utf8");
    const s3 = makeS3Store({ "index.md": canonical });
    const ctx = await makeCtx(vault, { s3 });

    const result = await wikiPagePublish(ctx, {
      path: "concepts/gamma.md",
      content: page("Gamma Concept", "gamma"),
    });

    expect(result.ok).toBe(true);
    const index = await readFile(join(vault, "index.md"), "utf8");
    expect(index).toContain("Canonical note");
    expect(index).not.toContain("# Local Drift");
    expect(index).toContain("concepts/ghost");
    expect(indexLinesFor(index, "concepts/gamma")).toEqual([
      "- [[concepts/gamma]] — Gamma Concept",
    ]);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(index);
  });

  it("leaves the index untouched when the page S3 put fails", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store({ "index.md": "# Index\n" });
    const gate = new ReconcileGate(async () => undefined);
    await gate.runFirst();
    const ctx: WriteContext = {
      vaultDir: vault,
      hostId: "test-host",
      gate,
      putObject: async (relPath, body) => {
        if (relPath === "concepts/beta.md") throw new S3PutError("simulated page put failure");
        await s3.putObject(relPath, body);
      },
      getObject: s3.getObject,
    };
    const indexBefore = await readFile(join(vault, "index.md"), "utf8");

    const result = await wikiPagePublish(ctx, {
      path: "concepts/beta.md",
      content: page("Beta Concept", "beta"),
    });

    expect(result).toMatchObject({ ok: false, error: "S3_PUT_FAILED" });
    await expect(access(join(vault, "concepts", "beta.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(join(vault, "index.md"), "utf8")).toBe(indexBefore);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(indexBefore);
  });

  it("reports failure on an index put failure, then repairs on reread and retry", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store();
    let indexPuts = 0;
    const gate = new ReconcileGate(async () => undefined);
    await gate.runFirst();
    const ctx: WriteContext = {
      vaultDir: vault,
      hostId: "test-host",
      gate,
      putObject: async (relPath, body) => {
        if (relPath === "index.md") {
          indexPuts += 1;
          if (indexPuts === 1) throw new S3PutError("simulated index put failure");
        }
        await s3.putObject(relPath, body);
      },
      getObject: s3.getObject,
    };
    const indexBefore = await readFile(join(vault, "index.md"), "utf8");
    const content = page("Repair Concept", "repair");

    const first = await wikiPagePublish(ctx, { path: "concepts/repair.md", content });
    expect(first.ok).toBe(false);
    if (first.ok) throw new Error("expected failure");
    expect(first.error).toBe("INDEX_PROJECTION_FAILED");
    expect(first.path).toBe("concepts/repair.md");
    expect(first.message).toMatch(/may already be saved/);
    expect(first.message).toMatch(/reread concepts\/repair\.md/);
    expect(first.message).toMatch(/retry/);
    expect(indexPuts).toBe(1);
    expect(await readFile(join(vault, "concepts", "repair.md"), "utf8")).toBe(content);
    expect(await readFile(join(vault, "index.md"), "utf8")).toBe(indexBefore);
    expect(s3.store.has("index.md")).toBe(false);

    const canonicalPage = s3.store.get("concepts/repair.md");
    expect(canonicalPage).toBeDefined();
    const retry = await wikiPagePublish(ctx, {
      path: "concepts/repair.md",
      content: canonicalPage!.toString("utf8"),
      base_sha256: sha256Bytes(canonicalPage!),
    });

    expect(retry).toEqual({ ok: true, path: "concepts/repair.md" });
    const index = await readFile(join(vault, "index.md"), "utf8");
    expect(indexLinesFor(index, "concepts/repair")).toEqual([
      "- [[concepts/repair]] — Repair Concept",
    ]);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(index);
  });

  it("fails closed without success when the index renderer rejects the current text", async () => {
    const vault = await tempVault();
    const broken = [
      "# Broken Index",
      "<!-- skillwiki:index-unmanaged:start -->",
      "one",
      "<!-- skillwiki:index-unmanaged:start -->",
      "two",
      "<!-- skillwiki:index-unmanaged:end -->",
      "",
    ].join("\n");
    await writeFile(join(vault, "index.md"), broken, "utf8");
    const ctx = await makeCtx(vault, { getObject: false });

    const result = await wikiPagePublish(ctx, {
      path: "concepts/beta.md",
      content: page("Beta Concept", "beta"),
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected failure");
    expect(result.error).toBe("INDEX_PROJECTION_FAILED");
    expect(result.path).toBe("concepts/beta.md");
    expect(result.message).toContain("SCHEME_REJECTED");
    expect(await readFile(join(vault, "index.md"), "utf8")).toBe(broken);
  });

  it("rejects an incomplete typed page before writing the page or the index", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store({ "index.md": "# Index\n" });
    const ctx = await makeCtx(vault, { s3 });
    const indexBefore = await readFile(join(vault, "index.md"), "utf8");

    const missingSources = await wikiPagePublish(ctx, {
      path: "concepts/incomplete.md",
      content: "---\ntitle: Incomplete\ncreated: 2026-09-01\nupdated: 2026-09-01\ntype: concept\ntags: []\n---\nbody\n",
    });
    expect(missingSources).toMatchObject({ ok: false, error: "INVALID_FRONTMATTER" });

    const wrongDirectory = await wikiPagePublish(ctx, {
      path: "concepts/mismatch.md",
      content: page("Mismatch", "body", "entity"),
    });
    expect(wrongDirectory).toMatchObject({ ok: false, error: "SCHEME_REJECTED" });

    await expect(access(join(vault, "concepts", "incomplete.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(access(join(vault, "concepts", "mismatch.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(join(vault, "index.md"), "utf8")).toBe(indexBefore);
    expect(s3.store.get("index.md")?.toString("utf8")).toBe(indexBefore);
  });

  it("escapes marker and multiline titles without blocking subsequent publication", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store();
    const ctx = await makeCtx(vault, { s3 });
    const content = page("Unsafe", "body").replace(/^title:.*$/m,
      'title: "Unsafe <!-- skillwiki:index-unmanaged:start --> [link]\\nnext"');
    const first = await wikiPagePublish(ctx, { path: "concepts/unsafe.md", content });
    expect(first.ok).toBe(true);
    expect((await wikiPagePublish(ctx, { path: "concepts/after.md", content: page("After", "body") })).ok).toBe(true);
    const index = s3.store.get("index.md")!.toString("utf8");
    expect(index).toContain("&lt;!-- skillwiki:index-unmanaged:start --&gt; &#91;link&#93; next");
    expect(indexLinesFor(index, "concepts/unsafe")).toHaveLength(1);
  });

  it("never projects the root index for workitem writes", async () => {
    const vault = await tempVault();
    const s3 = makeS3Store({ "index.md": "# Index\n" });
    const ctx = await makeCtx(vault, { s3 });
    const indexBefore = await readFile(join(vault, "index.md"), "utf8");

    const result = await wikiWorkitemWrite(ctx, {
      path: "projects/llm-wiki/knowledge.md",
      content: "---\ntitle: knowledge\n---\nbody\n",
    });

    expect(result).toEqual({ ok: true, path: "projects/llm-wiki/knowledge.md" });
    expect([...s3.store.keys()]).toEqual(["index.md", "projects/llm-wiki/knowledge.md"]);
    expect(await readFile(join(vault, "index.md"), "utf8")).toBe(indexBefore);
  });
});
