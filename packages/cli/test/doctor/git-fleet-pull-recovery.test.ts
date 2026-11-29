import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { checkVaultGitPullFailures } from "../../src/doctor/probes/git-fleet.js";

// Injected clock keeps these fixtures independent of the wall-clock date.
const NOW = Date.parse("2026-11-29T12:00:00Z");
const HOST = "test-host";

const homes: string[] = [];

afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function isoAgo(hoursAgo: number): string {
  return new Date(NOW - hoursAgo * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function isoAgoWithOffset(hoursAgo: number, offsetHours: number): string {
  const instant = NOW - hoursAgo * 60 * 60 * 1000;
  const shifted = new Date(instant + offsetHours * 60 * 60 * 1000);
  const base = shifted.toISOString().replace(/\.\d{3}Z$/, "");
  return `${base}+${String(offsetHours).padStart(2, "0")}:00`;
}

function successLine(timestamp: string, host = HOST): string {
  return `${timestamp} OK pull completed op=pull-${host}-20261129T110000Z-1234-abcd1234`;
}

function createPullLog(lines: string[]): { home: string; path: string; text: string } {
  const home = mkdtempSync(join(tmpdir(), "doctor-pull-recovery-"));
  homes.push(home);
  const dir = platform() === "darwin"
    ? join(home, "Library", "Logs")
    : join(home, ".local", "state", "vault-sync", "log");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "wiki-pull.log");
  const text = `${lines.join("\n")}\n`;
  writeFileSync(path, text);
  return { home, path, text };
}

function check(lines: string[]) {
  const log = createPullLog(lines);
  const result = checkVaultGitPullFailures(log.home, { nowMs: NOW, host: HOST });
  return { result, log };
}

describe("vault_git_pull_failures recovery", () => {
  it("reports info when a later same-host pull completed and no failure followed", () => {
    const { result, log } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      successLine(isoAgo(1)),
    ]);

    expect(result.status).toBe("info");
    expect(result.detail).toContain("1 pull failure(s) recovered");
    expect(result.detail).toContain(isoAgo(1));
    expect(result.detail).toContain(HOST);
    expect(result.detail).toContain("logs retained");
    expect(readFileSync(log.path, "utf8")).toBe(log.text);
  });

  it("keeps warning when a later failure follows the successful pull", () => {
    const { result } = check([
      `${isoAgo(3)} FAIL stash before rebase`,
      successLine(isoAgo(2)),
      `${isoAgo(1)} FAIL rebase iteration cap (200) exceeded`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("2 recent pull failure(s)");
  });

  it("keeps undated failures as warnings even with a later successful pull", () => {
    const { result } = check([
      "FAIL pull lock contention path=/tmp/wiki-pull.lock",
      successLine(isoAgo(1)),
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
    expect(result.detail).toContain("undated failure(s) cannot be verified as recovered");
  });

  it("keeps an undated failure warning while reporting other recovered failures", () => {
    const { result } = check([
      "FAIL pull lock contention path=/tmp/wiki-pull.lock",
      `${isoAgo(3)} FAIL stash before rebase`,
      successLine(isoAgo(1)),
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("undated failure(s) cannot be verified as recovered");
    expect(result.detail).toContain("1 other failure(s) recovered");
  });

  it("keeps warning when the later success is from another host", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      successLine(isoAgo(1), "other-host"),
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("keeps warning when the failure operation host differs from the local host", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL recovery target CAS failed op=pull-other-host-20261129T100000Z-1234-abcd1234`,
      successLine(isoAgo(1)),
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("keeps warning when the success line has no operation host", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      `${isoAgo(1)} OK pull completed`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("does not treat intermediate git error output as a pull failure", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      `${isoAgo(1.5)} error: could not apply 1234567...`,
      successLine(isoAgo(1)),
    ]);

    expect(result.status).toBe("info");
    expect(result.detail).toContain("1 pull failure(s) recovered");
  });

  it("keeps warning when a later pull attempt has no recorded outcome", () => {
    const { result } = check([
      `${isoAgo(3)} FAIL stash before rebase`,
      successLine(isoAgo(2)),
      `${isoAgo(1)} PULL --rebase (1 commits behind)`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("does not treat an up-to-date fetch as a completed pull", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      `${isoAgo(1)} UP-TO-DATE (0 behind)`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("does not treat an intermediate fallback merge line as a completed pull", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      `${isoAgo(1)} OK fallback merge succeeded`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("matches the local hostname by default", () => {
    const localShort = hostname().split(".")[0];
    const log = createPullLog([
      `${isoAgo(2)} FAIL stash before rebase`,
      successLine(isoAgo(1), localShort),
    ]);

    const result = checkVaultGitPullFailures(log.home, { nowMs: NOW });

    expect(result.status).toBe("info");
    expect(result.detail).toContain("1 pull failure(s) recovered");
  });

  it("recovers with a timezone-offset success timestamp", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      successLine(isoAgoWithOffset(1, 2)),
    ]);

    expect(result.status).toBe("info");
    expect(result.detail).toContain("1 pull failure(s) recovered");
  });

  it("ignores an unresolved failure outside the 24-hour window", () => {
    const { result } = check([
      `${isoAgo(25)} FAIL stash before rebase`,
    ]);

    expect(result.status).toBe("pass");
    expect(result.detail).toContain("No recent pull failures logged");
  });

  it("reports historical recovered failures as info with evidence", () => {
    const { result } = check([
      `${isoAgo(48)} FAIL stash before rebase`,
      successLine(isoAgo(47)),
    ]);

    expect(result.status).toBe("info");
    expect(result.detail).toContain("1 pull failure(s) recovered");
    expect(result.detail).toContain("last failure:");
  });

  it("keeps warning when a claimed success is in the future", () => {
    const { result } = check([
      `${isoAgo(2)} FAIL stash before rebase`,
      successLine(isoAgo(-1)),
    ]);

    expect(result.status).toBe("warn");
  });

  it("does not recover when the success timestamp predates the failure", () => {
    const { result } = check([
      `${isoAgo(1)} FAIL stash before rebase`,
      successLine(isoAgo(2)),
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("does not recover when the success line appears before the failure", () => {
    const { result } = check([
      successLine(isoAgo(2)),
      `${isoAgo(1)} FAIL stash before rebase`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("1 recent pull failure(s)");
  });

  it("treats malformed timestamps as undated failures", () => {
    const { result } = check([
      "2026-13-45T99:99:99Z FAIL stash before rebase",
      successLine(isoAgo(1)),
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("undated failure(s) cannot be verified as recovered");
  });

  it("keeps the existing legacy failure strings as warnings", () => {
    const { result } = check([
      `${isoAgo(1)} FAIL pull (not a rebase conflict, rc=128)`,
      `${isoAgo(1)} GIT pre-push pull failed (non-blocking)`,
    ]);

    expect(result.status).toBe("warn");
    expect(result.detail).toContain("2 recent pull failure(s)");
  });

  it("passes when no wiki-pull.log exists", () => {
    const home = mkdtempSync(join(tmpdir(), "doctor-pull-recovery-none-"));
    homes.push(home);
    const result = checkVaultGitPullFailures(home, { nowMs: NOW, host: HOST });
    expect(result.status).toBe("pass");
    expect(result.detail).toContain("No wiki-pull.log found");
  });
});
