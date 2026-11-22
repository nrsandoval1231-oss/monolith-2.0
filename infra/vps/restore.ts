/**
 * Restore a nightly dump into a FRESH, EMPTY database, then re-apply deletions made since the dump.
 * Operator runbook: infra/vps/README.md ("Restore"). Policy: docs/DATA_LIFECYCLE.md.
 *
 *   restore.ts restore --dump FILE [--identity AGE_KEY_FILE]
 *                      (--tombstone-file FILE | --live-from-env | --no-tombstones)
 *   restore.ts reconcile (--tombstone-file FILE | --live-from-env)
 *                                                      (re-apply deletions to a database already restored
 *                                                       with --no-tombstones; reads RESTORE_TARGET_URL)
 *   restore.ts export-tombstones --out FILE            (reads RESTORE_LIVE_URL, SELECT only)
 *
 * Connection strings come from the environment, never the command line (no passwords in `ps`):
 *   RESTORE_TARGET_URL  an empty database to load into. Refused if it is not empty or if it is the
 *                       same host+database as RESTORE_LIVE_URL or DATABASE_URL (never restore over live).
 *   RESTORE_LIVE_URL    optional. Read-only access to the live database, to read the deletion record.
 *
 * The restored database is not safe to expose until this tool exits 0 with "SAFE TO USE". Exit codes:
 * 0 verified, 2 verification or restore failed, 3 restored but deliberately NOT reconciled.
 */
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import {
  parseTombstoneList,
  readTombstoneList,
  reconcile,
  verifyReconciled,
  type TombstoneList,
} from "./reconcile";

const say = (line: string) => process.stdout.write(line + "\n");
const fail = (message: string, code = 2): never => {
  process.stderr.write(`restore: ${message}\n`);
  process.exit(code);
};
function flag(name: string) {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
}
const has = (name: string) => process.argv.includes(name);
function url(name: string): URL | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error();
    return u;
  } catch {
    return fail(`${name} is not a postgresql:// URL`);
  }
}
/** Host and database with the Neon pooler suffix removed, to recognise "the same database". */
const identity = (u: URL) =>
  `${u.hostname.replace(/-pooler(?=\.)/, "")}:${u.port || "5432"}/${decodeURIComponent(u.pathname.slice(1))}`;
/** libpq environment for a child process: nothing secret appears on a command line. */
const libpq = (u: URL): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  // libpq verifies server certificates against its own file, not the system store.
  PGSSLROOTCERT:
    process.env.PGSSLROOTCERT ?? "/etc/ssl/certs/ca-certificates.crt",
  PGHOST: u.hostname,
  PGPORT: u.port || "5432",
  PGUSER: decodeURIComponent(u.username),
  PGPASSWORD: decodeURIComponent(u.password),
  PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
  PGSSLMODE: u.searchParams.get("sslmode") ?? "prefer",
});
const done = (child: ReturnType<typeof spawn>, label: string) =>
  new Promise<void>((resolve, reject) => {
    let err = "";
    child.stderr?.on("data", (d) => (err += d));
    child.on("error", (e) =>
      reject(new Error(`${label} could not start: ${e.message}`)),
    );
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(`${label} failed (exit ${code}): ${err.slice(0, 300)}`),
          ),
    );
  });

const command = process.argv[2];
if (command === "export-tombstones") {
  const live = url("RESTORE_LIVE_URL") ?? fail("RESTORE_LIVE_URL is required");
  const out = flag("--out") ?? fail("--out FILE is required");
  const pool = new Pool({ connectionString: live!.toString(), max: 1 });
  try {
    const list = await readTombstoneList(pool);
    await writeFile(out!, JSON.stringify(list, null, 1), { mode: 0o600 });
    say(
      `exported ${list.tombstones.length} tombstone(s), ${list.pendingObjectTasks.length} pending object task(s) (metadata only)`,
    );
  } finally {
    await pool.end();
  }
} else if (command === "restore" || command === "reconcile") {
  const tombstoneFile = flag("--tombstone-file");
  const fromLive = has("--live-from-env");
  const skip = has("--no-tombstones") && command === "restore";
  if (Number(Boolean(tombstoneFile)) + Number(fromLive) + Number(skip) !== 1)
    fail(
      command === "restore"
        ? "choose exactly one of --tombstone-file FILE, --live-from-env, --no-tombstones"
        : "choose exactly one of --tombstone-file FILE, --live-from-env",
    );
  const target =
    url("RESTORE_TARGET_URL") ?? fail("RESTORE_TARGET_URL is required");
  const live = url("RESTORE_LIVE_URL");
  if (fromLive && !live) fail("--live-from-env needs RESTORE_LIVE_URL");
  for (const other of [live, url("DATABASE_URL")])
    if (other && identity(other) === identity(target!))
      fail(
        "the target is the live database; restore into a new, empty database only",
      );

  // The deletion record is read (or loaded) BEFORE anything is restored, so a bad file fails early.
  let list: TombstoneList | undefined;
  if (tombstoneFile)
    list = parseTombstoneList(
      JSON.parse(await readFile(tombstoneFile, "utf8")),
    );
  if (fromLive) {
    const livePool = new Pool({ connectionString: live!.toString(), max: 1 });
    try {
      list = await readTombstoneList(livePool);
    } finally {
      await livePool.end();
    }
  }
  if (list)
    say(
      `deletion record: ${list.tombstones.length} tombstone(s), ${list.pendingObjectTasks.length} pending object task(s), exported ${list.exportedAt}`,
    );

  const pool = new Pool({ connectionString: target!.toString(), max: 2 });
  /** Re-apply deletions, verify, and report. Sets the exit code; prints SAFE TO USE only when verified. */
  const finish = async () => {
    const result = await reconcile(pool, list!);
    say(
      `reconciled: ${result.deletedCaptures} capture(s) re-deleted, ${result.tombstones} tombstone(s) ensured, ${result.objectTasks} object task(s) restored`,
    );
    const problems = await verifyReconciled(pool, list!);
    if (problems.length) {
      for (const p of problems)
        process.stderr.write(`restore: VERIFY FAILED: ${p}\n`);
      process.exitCode = 2;
    } else {
      say(
        "verified: no deleted capture or derived row remains; every tombstone is present",
      );
      say("SAFE TO USE");
    }
  };
  try {
    const tables = (
      await pool.query(
        "SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'",
      )
    ).rows[0].n;
    if (command === "reconcile") {
      if (!tables) fail("the target database is empty; nothing to reconcile");
      await finish();
    } else {
      const dump = flag("--dump") ?? fail("--dump FILE is required");
      const identityFile = flag("--identity");
      const encrypted = dump!.endsWith(".age");
      if (encrypted && !identityFile)
        fail("an .age dump needs --identity KEYFILE");
      if (tables)
        fail(
          `the target database is not empty (${tables} tables); use a new, empty database`,
        );
      say("target is empty; restoring (pg_restore --single-transaction)");
      const restoreArgs = [
        "--no-owner",
        "--no-acl",
        "--single-transaction",
        "--exit-on-error",
        "--dbname",
        decodeURIComponent(target!.pathname.slice(1)),
      ];
      const env = libpq(target!);
      if (encrypted) {
        const age = spawn("age", ["-d", "-i", identityFile!, dump!], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        const pg = spawn("pg_restore", restoreArgs, {
          env,
          stdio: ["pipe", "ignore", "pipe"],
        });
        age.stdout.pipe(pg.stdin);
        await Promise.all([done(age, "age"), done(pg, "pg_restore")]);
      } else {
        await done(
          spawn("pg_restore", [...restoreArgs, dump!], {
            env,
            stdio: ["ignore", "ignore", "pipe"],
          }),
          "pg_restore",
        );
      }
      say("restored");
      if (!list) {
        say(
          "WARNING: restored WITHOUT re-applying deletions. Captures deleted after this dump WILL reappear\n" +
            "with their derived data, and stale retries of their keys would be accepted. NOT SAFE TO USE.\n" +
            "Run `restore.ts reconcile` with a deletion record before anything can reach this database.",
        );
        process.exitCode = 3;
      } else await finish();
    }
  } catch (e) {
    process.stderr.write(`restore: ${(e as Error).message}\n`);
    process.exitCode = 2;
  } finally {
    await pool.end();
  }
} else {
  fail(
    "usage: restore.ts restore|reconcile|export-tombstones (see infra/vps/README.md)",
  );
}
