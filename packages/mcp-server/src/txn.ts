import { createHash, randomBytes } from "node:crypto";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, basename } from "node:path";
import { currentVersion, type GetObject } from "./versions.js";
import { DEFAULT_VAULT_ID } from "./vault-id.js";

export type PutObject = (relPath: string, body: Buffer) => Promise<void>;

export interface TxnFile {
  relPath: string;
  content: string;
}

export interface TxnDeps {
  vaultDir: string;
  vaultId?: string;
  putObject: PutObject;
  getObject?: GetObject;
  onCommit?: (paths: string[]) => void;
}

export interface FileChangedError {
  error: "FILE_CHANGED";
  currentVersion: string;
  path: string;
}

export function fileChangedError(path: string, currentSha256: string): FileChangedError {
  return {
    error: "FILE_CHANGED",
    currentVersion: `sha256:${currentSha256}`,
    path,
  };
}

const writeChains = new Map<string, Promise<unknown>>();

export function withWriteMutex<T>(fn: () => Promise<T>, vaultId = DEFAULT_VAULT_ID): Promise<T> {
  const prior = writeChains.get(vaultId) ?? Promise.resolve();
  const run = prior.then(fn, fn);
  writeChains.set(
    vaultId,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

export function isS3Failure(error: unknown): error is Error & { code: string } {
  return Boolean(error && typeof error === "object" && (error as { code?: string }).code === "S3_PUT_FAILED");
}

export class S3PutError extends Error {
  readonly code = "S3_PUT_FAILED";
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "S3PutError";
  }
}

async function writeTemp(target: string, content: Buffer | string): Promise<string> {
  const tmp = join(
    dirname(target),
    `.${basename(target)}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`,
  );
  await mkdir(dirname(target), { recursive: true });
  if (typeof content === "string") {
    await writeFile(tmp, content, { encoding: "utf8", flag: "wx" });
  } else {
    await writeFile(tmp, content, { flag: "wx" });
  }
  return tmp;
}

export async function writeAtomicPath(target: string, content: Buffer | string): Promise<void> {
  const tmp = await writeTemp(target, content);
  try {
    await rename(tmp, target);
  } catch (error: unknown) {
    try {
      await unlink(tmp);
    } catch {
      /* already gone */
    }
    throw error;
  }
}

export function sha256Bytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function normalizeSha256(value: string): string {
  return value.trim().replace(/^sha256:/i, "").toLowerCase();
}

export type CasCommitResult =
  | { ok: true; paths: string[] }
  | { ok: false; error: "FILE_CHANGED"; currentVersion: string; path: string }
  | { ok: false; error: "USAGE"; message: string }
  | { ok: false; error: "DERIVED_WRITE_FAILED"; reason: string; message: string };

/**
 * Builds extra files derived from an already-committed CAS write. Runs inside
 * the write mutex, so it must not call any mutex-taking helper itself.
 */
export type DerivedFiles = (file: TxnFile) => Promise<TxnFile[]>;

/** Thrown by a `DerivedFiles` callback to keep a specific failure reason. */
export class DerivedWriteError extends Error {
  readonly code = "DERIVED_WRITE_FAILED";
  constructor(readonly reason: string, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "DerivedWriteError";
  }
}

/**
 * CAS overwrite/create inside the write mutex. `expectedSha256` omitted/empty
 * requires the path to be absent. A hex (optionally `sha256:` prefixed) value
 * requires a matching current file. `derive` runs under the same mutex after
 * the primary commit and its files are committed before success is reported.
 */
export async function commitCasWrite(
  deps: TxnDeps,
  file: TxnFile,
  expectedSha256?: string,
  derive?: DerivedFiles,
): Promise<CasCommitResult> {
  return withWriteMutex(async () => {
    const ver = await currentVersion({ vaultDir: deps.vaultDir, getObject: deps.getObject }, file.relPath);
    const want = expectedSha256?.trim() ? normalizeSha256(expectedSha256) : "";

    if (ver.absent) {
      if (want) {
        return {
          ok: false as const,
          error: "FILE_CHANGED" as const,
          currentVersion: "sha256:absent",
          path: file.relPath,
        };
      }
    } else {
      if (!want) {
        return { ok: false as const, error: "USAGE" as const, message: "base_sha256 is required to overwrite" };
      }
      if (ver.sha256 !== want) {
        return { ok: false as const, ...fileChangedError(file.relPath, ver.sha256) };
      }
    }
    if (!derive) {
      const written = await commitUnlocked(deps, [file]);
      return { ok: true as const, ...written };
    }

    const committed: string[] = [];
    const deferred = { ...deps, onCommit: (paths: string[]) => committed.push(...paths) };
    try {
      await commitUnlocked(deferred, [file]);
      try {
        const derived = await derive(file);
        if (derived.length > 0) await commitUnlocked(deferred, derived);
        return { ok: true as const, paths: committed };
      } catch (error: unknown) {
        return derivedFailure(error);
      }
    } finally {
      if (committed.length > 0) notifyCommit(deps, committed);
    }
  }, deps.vaultId);
}

function derivedFailure(error: unknown): CasCommitResult {
  const reason =
    error instanceof DerivedWriteError
      ? error.reason
      : isS3Failure(error)
        ? "S3_PUT_FAILED"
        : "WRITE_FAILED";
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false as const, error: "DERIVED_WRITE_FAILED" as const, reason, message };
}

function notifyCommit(deps: TxnDeps, paths: string[]): void {
  try { deps.onCommit?.(paths); } catch { console.error("skillwiki-mcp post-commit notification failed"); }
}

async function commitUnlocked(deps: TxnDeps, files: TxnFile[]): Promise<{ paths: string[] }> {
  const temps: string[] = [];
  try {
    for (const file of files) {
      const target = join(deps.vaultDir, ...file.relPath.split("/"));
      const tmp = await writeTemp(target, file.content);
      temps.push(tmp);
      try {
        await deps.putObject(file.relPath, Buffer.from(file.content, "utf8"));
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        throw isS3Failure(error) ? error : new S3PutError(message, error);
      }
      await rename(tmp, target);
      temps.pop();
    }
    const paths = files.map((f) => f.relPath);
    notifyCommit(deps, paths);
    return { paths };
  } catch (error: unknown) {
    await Promise.all(
      temps.map(async (tmp) => {
        try {
          await unlink(tmp);
        } catch {
          /* already gone */
        }
      }),
    );
    throw error;
  }
}

export async function commitWrite(deps: TxnDeps, files: TxnFile[]): Promise<{ paths: string[] }> {
  return withWriteMutex(async () => commitUnlocked(deps, files), deps.vaultId);
}
