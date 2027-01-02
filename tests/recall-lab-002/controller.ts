import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  unlinkSync,
  readdirSync,
} from "node:fs";
import { cpus, freemem, totalmem } from "node:os";
import { resolve } from "node:path";
import { privatePath, sha256 } from "../longmemeval/corpus";

const lab = "tests/recall-lab-002";
const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const token = (file: string) => sha256(readFileSync(file));
const stamp = () => new Date().toISOString();

async function supervise() {
  const [action, target, ...extra] = process.argv.slice(2);
  if (!target || extra.length || !["run", "status"].includes(action))
    throw Error("Use run or status and a private experiment directory");
  const dir = await privatePath(process.cwd(), target);
  const state = resolve(dir, "controller.json");
  if (action === "status") {
    console.log(JSON.stringify(read(state), null, 2));
    return;
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = resolve(dir, "controller.lock");
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8"));
    if (!Number.isSafeInteger(pid) || pid <= 0)
      throw Error("Invalid controller lock");
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      renameSync(lock, resolve(dir, "stale-" + pid + "-" + Date.now()));
    }
  }
  writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  const started = Date.now();
  const journal = resolve(dir, "controller.jsonl");
  const freeze = resolve(dir, "freeze.json");
  const results = resolve(dir, "public/results.jsonl");
  const summary = resolve(dir, "public/summary.json");
  const history = resolve(dir, "history");
  const rows = () =>
    existsSync(results)
      ? readFileSync(results, "utf8").split("\n").length - 1
      : 0;
  const snapshots = () => cpus().map(({ times }) => times);
  const initial = snapshots();
  const runtime = { totalRamBytes: totalmem(), processors: initial.length };
  let minFree = freemem();
  let stage = "starting";
  let calibration: string | undefined;
  let publicStart = 0;
  let initialRows = 0;
  function checkpoint(event: string, exit?: number | null) {
    const count = rows();
    const free = freemem();
    minFree = Math.min(free, minFree);
    const sample = snapshots();
    const cpu = sample.reduce(
      (sum, t, i) =>
        sum +
        Object.values(t).reduce((a, b) => a + b, 0) -
        Object.values(initial[i]!).reduce((a, b) => a + b, 0),
      0,
    );
    const idle = sample.reduce(
      (sum, t, i) => sum + t.idle - initial[i]!.idle,
      0,
    );
    const entry = {
      at: stamp(),
      event,
      stage,
      exit,
      elapsedMs: Date.now() - started,
      freeze: existsSync(freeze) ? token(freeze) : null,
      calibration,
      completed: count,
      remaining: 500 - count,
      correctTarget: 475,
      publicCasesPerHour:
        publicStart && count > initialRows
          ? ((count - initialRows) * 3600000) / (Date.now() - publicStart)
          : null,
      projectedRemainingMs:
        publicStart && count > initialRows
          ? ((500 - count) * (Date.now() - publicStart)) / (count - initialRows)
          : null,
      runtime,
      freeRamBytes: free,
      minFreeRamBytes: minFree,
      cpuPercent: cpu > 0 ? (100 * (cpu - idle)) / cpu : null,
    };
    const text = JSON.stringify(entry) + "\n";
    appendFileSync(journal, text, { mode: 0o600 });
    const tmp = state + "." + process.pid + ".tmp";
    writeFileSync(tmp, text, { mode: 0o600 });
    renameSync(tmp, state);
  }
  async function execute(name: string, args: string[]) {
    stage = name;
    checkpoint("start");
    const child = spawn(process.execPath, ["--import", "tsx", ...args], {
      stdio: "inherit",
      windowsHide: true,
    });
    const interval = setInterval(() => checkpoint("progress"), 30_000);
    try {
      const [exit, signal] = await once(child, "exit");
      checkpoint(signal ?? "exit", exit);
      return exit;
    } finally {
      clearInterval(interval);
    }
  }
  try {
    if (!existsSync(summary)) {
      if ((await execute("probe", [lab + "/desktop.ts", "probe", dir])) !== 0)
        throw Error("Preflight failed");
      if (
        (await execute("calibration", [
          lab + "/development/calibrate.ts",
          dir,
        ])) !== 0
      )
        throw Error("Calibration failed");
      const files = readdirSync(resolve(dir, "calibration")).filter((key) =>
        existsSync(resolve(dir, "calibration", key, "summary.json")),
      );
      if (files.length !== 1)
        throw Error("Expected one calibration per frozen directory");
      calibration = token(
        resolve(dir, "calibration", files[0]!, "summary.json"),
      );
      initialRows = rows();
      publicStart = Date.now();
      let code = await execute("public", [lab + "/desktop.ts", "run", dir]);
      // An interrupted runner may leave a complete prefix. The launcher repeats the
      // preflight and checks the original protocol before appending any row.
      if (!existsSync(summary) && code !== 0 && rows() > initialRows) {
        checkpoint("interrupted");
        code = await execute("public", [lab + "/desktop.ts", "run", dir]);
      }
      if (!existsSync(summary))
        throw Error(
          "Interrupted public run. Preserve the checkpoint and resume the same freeze.",
        );
      if (code !== 0) checkpoint("incomplete judgments", code);
    }
    const verdict = await execute("audit", [
      lab + "/evaluation/check.ts",
      resolve(dir, "public"),
      history,
    ]);
    if (verdict !== 0 && verdict !== 2)
      throw Error("Offline checker rejected the run");
    const completed = read(summary).results.E;
    const checked = {
      accuracy: completed.accuracy,
      abstention: completed.abstention,
      firstInput: completed.firstInput,
      finalInput: completed.finalInput,
      integrity: completed.integrity,
      readerUsage: completed.readerUsage,
      judgeUsage: completed.judgeUsage,
    };
    const record =
      JSON.stringify({
        freeze: token(freeze),
        summary: token(summary),
        ...checked,
      }) + "\n";
    const result = resolve(dir, "leaderboard.json");
    if (existsSync(result)) {
      if (readFileSync(result, "utf8") !== record)
        throw Error("Prior completed result differs");
    } else writeFileSync(result, record, { flag: "wx", mode: 0o600 });
    stage = "audited";
    checkpoint("complete", verdict);
    process.exitCode = verdict;
  } catch (error) {
    checkpoint("stopped", 1);
    throw error;
  } finally {
    unlinkSync(lock);
  }
}
supervise().catch((error: unknown) => {
  console.error(
    error instanceof Error && !("code" in error)
      ? error.message
      : "Check the private experiment directory and local runtime.",
  );
  process.exitCode = 1;
});
