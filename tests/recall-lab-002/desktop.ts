/**
 * Run on the offline evaluation desktop with both local model servers started.
 * The same command can resume a failed preflight or interrupted benchmark.
 */
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { privatePath, dataset, sha256 } from "../longmemeval/corpus";
import { fileSha256, codeManifest } from "../longmemeval/proof";
import { prompts, variants } from "../longmemeval/run";
import {
  gradingProtocol,
  deadlineMs,
  readerOutputTokens,
} from "../longmemeval/models";

const env = process.env;
function required(name: string) {
  const value = env[name];
  if (!value?.trim()) throw Error("Missing " + name);
  return value;
}
async function run() {
  const [action, target, ...rest] = process.argv.slice(2);
  if (!target || !["probe", "run"].includes(action) || rest.length)
    throw Error("Use probe or run followed by a private working directory");
  required("LME_DATABASE_URL");
  const root = process.cwd(),
    dir = await privatePath(root, target);
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  if (git("status", "--porcelain"))
    throw Error(
      "Use a clean local checkout to freeze the reader and grading protocol",
    );
  const identities = [];
  for (const role of ["READER", "JUDGE"]) {
    const prefix = "LME_" + role + "_";
    const model = required(prefix + "MODEL");
    const url = new URL(required(prefix + "URL"));
    if (
      !["127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !["http:", "https:"].includes(url.protocol)
    )
      throw Error("Expected loopback base URLs");
    const revision =
      "sha256:" + (await fileSha256(required(prefix + "ARTIFACT")));
    if (env[prefix + "REVISION"] && env[prefix + "REVISION"] !== revision)
      throw Error("Artifact revision mismatch");
    env[prefix + "REVISION"] = revision;
    identities.push({ role, model, revision });
  }
  if (
    identities[0].revision === identities[1].revision ||
    identities[0].model.trim().toLowerCase() ===
      identities[1].model.trim().toLowerCase()
  )
    throw Error("Reader and judge identities must differ");
  const freeze =
    JSON.stringify(
      {
        commit: git("rev-parse", "HEAD"),
        node: process.version,
        code: await codeManifest(root),
        dataset,
        identities,
        variant: variants.E,
        prompts,
        gradingProtocol,
        deadlineMs,
        readerOutputTokens,
      },
      null,
      2,
    ) + "\n";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = resolve(dir, "freeze.json");
  if (existsSync(file)) {
    if (readFileSync(file, "utf8") !== freeze)
      throw Error(
        "Freeze changed. Use a new directory and fresh independent evaluation.",
      );
  } else writeFileSync(file, freeze, { mode: 0o600, flag: "wx" });
  console.log("Local candidate SHA-256", sha256(freeze));
  const probe = action === "probe";
  const out = await privatePath(
    root,
    resolve(dir, probe ? "probe-" + Date.now() : "public"),
  );
  const args = ["--configs", "E", "--mode", "inference", "--output", out];
  if (probe) args.push("--preflight-only");
  else {
    args.push("--dataset", required("DATASET"));
    if (existsSync(resolve(out, "summary.json")))
      throw Error("Completed. Run the offline checker.");
    if (existsSync(resolve(out, "results.jsonl"))) args.push("--resume");
  }
  const log = resolve(dir, action + "-" + Date.now() + ".jsonl");
  const started = Date.now();
  function record(data: object) {
    appendFileSync(
      log,
      JSON.stringify({ elapsedMs: Date.now() - started, ...data }) + "\n",
      { mode: 0o600 },
    );
  }
  function sample() {
    try {
      const gpu = execFileSync(
        "nvidia-smi",
        [
          "--query-gpu=name,driver_version,memory.total,memory.used,utilization.gpu",
          "--format=csv,noheader,nounits",
        ],
        {
          timeout: 3000,
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        },
      ).trim();
      record({ gpu });
      return true;
    } catch {
      record({ gpu: null });
      return false;
    }
  }
  const timer = sample() ? setInterval(sample, 5000) : undefined;
  try {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tests/longmemeval/run.ts", ...args],
      { stdio: "inherit" },
    );
    const [exit, signal] = await once(child, "exit");
    record({ exit, signal });
    process.exitCode = exit ?? 1;
  } finally {
    clearInterval(timer);
  }
}
run().catch((error: unknown) => {
  console.error(
    error instanceof Error && !("code" in error)
      ? error.message
      : "Check local files, model configuration and Git checkout.",
  );
  process.exitCode = 1;
});
