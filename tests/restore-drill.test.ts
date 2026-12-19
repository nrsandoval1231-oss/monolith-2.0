import { expect, test } from "vitest";
import { spawnSync } from "node:child_process";

// Runs the complete drill (backup role, encrypted nightly dump, restore, reconciliation, the three KNOWN GAPs
// and their closure) so `npm run verify` covers the shipped restore path, not only the drill script by hand.
// The drill truncates the shared test database. Vitest runs files one at a time (`fileParallelism: false` in
// vitest.config.ts), so no other database test is running; do not enable file parallelism without isolating this.
test("the restore drill passes every check", () => {
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "tests/restore-drill.ts"],
    { encoding: "utf8", timeout: 240000, env: process.env },
  );
  const failures = run.stdout.split("\n").filter((l) => l.startsWith("FAIL"));
  expect(failures).toEqual([]);
  expect(run.status, run.stderr).toBe(0);
  expect(run.stdout).toMatch(/\n(\d+)\/\1 checks passed/);
}, 260000);
