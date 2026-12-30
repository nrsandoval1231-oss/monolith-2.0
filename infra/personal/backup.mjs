import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, basename, resolve, relative, isAbsolute } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { acquireBackupLock } from "./backup-lock.mjs";
import { readTombstoneList } from "../backup/reconcile.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const destination = process.env.PERSONAL_BACKUP_DIR;
const recipient = process.env.PERSONAL_BACKUP_AGE_RECIPIENT;
const connectionString = process.env.PERSONAL_BACKUP_DATABASE_URL;
const action = process.argv[2];
if (
  !destination ||
  !recipient?.match(/^age1[a-z0-9]{58}$/) ||
  !connectionString
)
  throw new Error(
    "Configure an independent backup directory, age recipient, and read-only database login",
  );
const db = new URL(connectionString);
const databasePort = process.env.PERSONAL_DB_PORT ?? "55433";
if (
  !/^\d+$/.test(databasePort) ||
  Number(databasePort) < 1024 ||
  Number(databasePort) > 65535
)
  throw new Error("Invalid PERSONAL_DB_PORT");
if (
  !["postgres:", "postgresql:"].includes(db.protocol) ||
  db.hostname !== "127.0.0.1" ||
  db.port !== String(Number(databasePort)) ||
  db.pathname !== "/monolith_alpha_personal" ||
  db.username !== "monolith_alpha_backup"
)
  throw new Error(
    "Backup requires the dedicated personal read-only role and database",
  );
const relativeTarget = relative(root, resolve(destination));
if (
  !isAbsolute(destination) ||
  (!isAbsolute(relativeTarget) &&
    relativeTarget !== ".." &&
    !relativeTarget.startsWith(
      `..${process.platform === "win32" ? "\\" : "/"}`,
    ))
)
  throw new Error(
    "Use an absolute independent destination outside the worktree",
  );
const out = resolve(destination);
const pgEnv = {
  ...process.env,
  PGHOST: db.hostname,
  PGPORT: db.port,
  PGUSER: db.username,
  PGPASSWORD: decodeURIComponent(db.password),
  PGDATABASE: db.pathname.slice(1),
  PGSSLMODE: "disable",
  PGCONNECT_TIMEOUT: "15",
};
const stamp = () =>
  new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");

function spawnPipe(command, args, env = process.env) {
  const child = spawn(command, args, {
    env,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} failed`)),
    );
  });
  return { child, exited };
}

async function encrypt(input, finalPath, source, signal) {
  const nonce = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const part = `${finalPath}.${nonce}.part`;
  const checksumPart = `${finalPath}.${nonce}.sha256.part`;
  const { child, exited } = spawnPipe("age.exe", ["-r", recipient]);
  try {
    await Promise.all([
      pipeline(input, child.stdin, { signal }),
      pipeline(child.stdout, createWriteStream(part, { flags: "wx" }), { signal }),
      exited,
      source?.exited,
    ]);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(part)) hash.update(chunk);
    await writeFile(
      checksumPart,
      `${hash.digest("hex")}  ${basename(finalPath)}\n`,
      { flag: "wx" },
    );
    signal.throwIfAborted();
    await rename(part, finalPath);
    // Publish checksum last so admission cannot observe a half-published pair.
    signal.throwIfAborted();
    await rename(checksumPart, `${finalPath}.sha256`);
  } catch (error) {
    child.kill();
    source?.child.kill();
    await Promise.all([
      rm(part, { force: true }),
      rm(checksumPart, { force: true }),
    ]);
    throw error;
  }
}

async function deletionRecord(signal) {
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 5000,
    max: 1,
  });
  try {
    const list = await readTombstoneList(pool);
    await encrypt(
      Readable.from([JSON.stringify(list) + "\n"]),
      resolve(out, `monolith-${stamp()}.deletions.json.age`),
      undefined,
      signal,
    );
  } finally {
    await pool.end();
  }
}

if (!["backup", "deletions"].includes(action))
  throw new Error("Run with backup or deletions");
await mkdir(out, { recursive: true });
const lock = await acquireBackupLock(connectionString);
if (!lock) {
  console.log("Another backup operation is active; this run was skipped.");
  process.exit(0);
}
try {
  if (action === "backup") {
    const filename = resolve(out, `monolith-${stamp()}.dump.age`);
    const source = spawnPipe(
      "pg_dump.exe",
      ["--format=custom", "--no-owner", "--no-acl"],
      pgEnv,
    );
    await encrypt(source.child.stdout, filename, source, lock.signal);
    // The shipped restore tool requires the deletion snapshot to be at least 60 seconds newer than the archive timestamp.
    await delay(61000, undefined, { signal: lock.signal });
  }
  lock.signal.throwIfAborted();
  await deletionRecord(lock.signal);
  if (action === "backup") {
    const oldest = Date.now() - 30 * 86400000;
    for (const name of await readdir(out)) {
      lock.signal.throwIfAborted();
      if (
        !/^monolith-\d{8}T\d{6}Z\.(dump\.age|deletions\.json\.age)(\.sha256)?$/.test(
          name,
        )
      )
        continue;
      const file = resolve(out, name);
      if ((await stat(file)).mtimeMs < oldest) await rm(file, { force: true });
    }
  }
  console.log(
    action === "backup"
      ? "Encrypted backup and deletion record written."
      : "Encrypted deletion record written.",
  );
} finally {
  await lock.release();
}
