// Disposable crash regression. Requires Docker and the repository's pg package.
// Run: node tests/personal-backup-lock.integration.mjs
import { randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import pg from "pg";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const project = `monolith-lock-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
const user = `test_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const password = randomUUID();
const database = "locktest";
const run = (args) => {
  const result = spawnSync("docker", args, { encoding: "utf8", windowsHide: true });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || "docker command failed");
  return result.stdout.trim();
};

let connectionString;
let client;
let holder;
try {
  run(["run", "--detach", "--name", project, "--label", `project=${project}`, "-e", `POSTGRES_USER=${user}`, "-e", `POSTGRES_PASSWORD=${password}`, "-e", `POSTGRES_DB=${database}`, "-p", "127.0.0.1::5432", "postgres:16-alpine"]);
  const published = run(["port", project, "5432/tcp"]);
  const port = published.slice(published.lastIndexOf(":") + 1);
  connectionString = `postgresql://${user}:${password}@127.0.0.1:${port}/${database}`;
  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt++) {
    const candidate = new pg.Client({ connectionString, connectionTimeoutMillis: 1000 });
    try { await candidate.connect(); client = candidate; ready = true; }
    catch { await candidate.end().catch(() => {}); await new Promise((resolve) => setTimeout(resolve, 1000)); }
  }
  if (!ready) throw new Error("Disposable PostgreSQL did not become ready");
  const params = [1297040466, 1];
  const workerCode = `import {acquireBackupLock} from ${JSON.stringify(new URL("../infra/personal/backup-lock.mjs", import.meta.url).href)}; const lock=await acquireBackupLock(process.env.TEST_DATABASE_URL); console.log('LOCKED'); await new Promise(()=>{});`;
  holder = spawn(process.execPath, ["--input-type=module", "-e", workerCode], { cwd: root, env: { ...process.env, TEST_DATABASE_URL: connectionString }, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  await new Promise((resolve, reject) => {
    let buffer = "";
    const timeout = setTimeout(() => reject(new Error("Lock holder did not start")), 15000);
    holder.stdout.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.includes("LOCKED")) { clearTimeout(timeout); resolve(); }
    });
    holder.once("error", reject);
    holder.once("exit", (code) => reject(new Error(`Lock holder exited early (${code})`)));
  });
  const blocked = await client.query("select pg_try_advisory_lock($1,$2) as acquired", params);
  if (blocked.rows[0].acquired) throw new Error("Concurrent lock acquisition unexpectedly succeeded");
  holder.kill();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Lock holder did not exit")), 10000);
    holder.once("exit", () => { clearTimeout(timeout); resolve(); });
  });
  let recovered = false;
  for (let attempt = 0; attempt < 50 && !recovered; attempt++) {
    const result = await client.query("select pg_try_advisory_lock($1,$2) as acquired", params);
    recovered = result.rows[0].acquired;
    if (!recovered) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!recovered) throw new Error("PostgreSQL did not release the lock after client process death");
  await client.query("select pg_advisory_unlock($1,$2)", params);
  console.log("PASS: active run excluded a competitor; forced client process death released the PostgreSQL session lock.");
} finally {
  if (holder && holder.exitCode === null) holder.kill();
  if (client) await client.end().catch(() => {});
  spawnSync("docker", ["rm", "--force", "--volumes", project], { encoding: "utf8", windowsHide: true });
}
