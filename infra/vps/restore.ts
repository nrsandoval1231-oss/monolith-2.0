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
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";
import {
  parseTombstoneList,
  readTombstoneList,
  reconcile,
  verifyReconciled,
  type TombstoneList,
} from "./reconcile";
import { NeonOnlyFilter } from "./neon-dump";

const say = (line: string) => process.stdout.write(line + "\n");
const fail = (message: string, code = 2): never => {
  process.stderr.write(`restore: ${message}\n`);
  process.exit(code);
};
function flag(name: string) {
  const i = process.argv.indexOf(name);
  const value = i < 0 ? undefined : process.argv[i + 1];
  // A missing value must not silently swallow the next option.
  return value?.startsWith("--") ? undefined : value;
}
const has = (name: string) => process.argv.includes(name);
function url(name: string, strict = true): URL | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error();
    // Capture text travels over this connection: a remote host needs verified TLS in the URL itself.
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(
      u.hostname.toLowerCase().replace(/\.+$/, ""),
    );
    if (strict && !local && u.searchParams.get("sslmode") !== "verify-full")
      return fail(
        `${name} must end with ?sslmode=verify-full for a remote host`,
      );
    return u;
  } catch {
    return fail(`${name} is not a postgresql:// URL`);
  }
}
/** Host and database with the Neon pooler suffix removed, to recognise "the same database". */
const identity = (u: URL) =>
  `${u.hostname
    .toLowerCase()
    .replace(/\.+$/, "")
    .replace(
      /-pooler(?=\.|$)/,
      "",
    )}:${u.port || "5432"}/${decodeURIComponent(u.pathname.slice(1))}`;
/** Early, best-effort guard only: names and addresses can alias. The real proof is the marker table below. */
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
  PGSSLMODE: u.searchParams.get("sslmode") ?? "disable", // remote hosts were already required to say verify-full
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

/** UTC time encoded in a dump file name (monolith-YYYYMMDDTHHMMSSZ.dump[.age]); undefined if it does not match. */
function dumpTime(file: string): Date | undefined {
  const m =
    /monolith-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.dump(\.age)?$/.exec(
      file,
    );
  return m
    ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`)
    : undefined;
}
/** Refuse a deletion record that cannot cover the dump, and warn about one that may be stale. */
function checkRecord(list: TombstoneList, taken: Date | undefined) {
  const exported = new Date(list.exportedAt);
  // The dump's snapshot is taken shortly AFTER the time in its file name (connection and lock wait), so a
  // record must have been exported a safety margin after that name to be certain to cover everything newer.
  const margin = Number(process.env.RESTORE_RECORD_MARGIN_SECONDS ?? "60");
  if (!Number.isFinite(margin) || margin < 0)
    fail("RESTORE_RECORD_MARGIN_SECONDS must be a non-negative number");
  if (taken && exported.getTime() < taken.getTime() + margin * 1000)
    fail(
      `the deletion record (snapshot ${list.exportedAt}) is not at least ${margin}s newer than the dump (taken ${taken.toISOString()}); export a fresh one`,
    );
  if (!taken)
    say(
      "WARNING: the dump time is unknown, so the record's freshness was not checked",
    );
  if (Date.now() - exported.getTime() > 24 * 3600_000)
    say(
      `WARNING: the deletion record is ${Math.round((Date.now() - exported.getTime()) / 3600_000)} hours old; deletions since then are NOT reflected`,
    );
  if (!list.tombstones.length)
    say("WARNING: the deletion record is empty; nothing will be re-applied");
}

const command = process.argv[2];
if (command === "export-tombstones") {
  const live = url("RESTORE_LIVE_URL") ?? fail("RESTORE_LIVE_URL is required");
  const out = flag("--out") ?? fail("--out FILE is required");
  const pool = new Pool({ connectionString: live!.toString(), max: 1 });
  try {
    const list = await readTombstoneList(pool);
    await writeFile(out!, JSON.stringify(list, null, 1), { mode: 0o600 });
    await chmod(out!, 0o600); // mode applies only when the file is created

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
  for (const other of [live, url("DATABASE_URL", false)])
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
  const dumpArg = command === "restore" ? flag("--dump") : undefined;
  if (list && dumpArg) checkRecord(list, dumpTime(dumpArg));
  if (dumpArg) {
    // Detects truncation or corruption in transfer. It cannot detect a substituted dump: anyone who can write
    // to the dump directory can make a new valid dump AND checksum (see infra/vps/README.md).
    const sidecar = await readFile(dumpArg + ".sha256", "utf8").catch(
      () => undefined,
    );
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(dumpArg)) hash.update(chunk);
    const actual = hash.digest("hex");
    if (sidecar === undefined)
      say(
        "WARNING: no .sha256 file beside the dump; integrity was not checked",
      );
    else if (sidecar.split(/\s+/)[0] !== actual)
      fail(
        "the dump does not match its .sha256 file; it is damaged or altered",
      );
    else say("dump checksum matches");
  }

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
        "verified: no deleted capture, memory, embedding or job remains; every tombstone is present",
      );
      say(
        `SAFE TO USE (relative to the deletion record exported ${list!.exportedAt}; deletions after that are not reflected)`,
      );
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
      // Positive proof this database came from `restore`: the live database never has this table, so
      // reconcile can never be pointed at it, whatever name or address it is reached by.
      const present = (
        await pool.query(
          "SELECT to_regclass('public.monolith_restore_marker') IS NOT NULL AS present",
        )
      ).rows[0].present as boolean;
      if (!present)
        fail(
          "the target was not created by `restore` (no restore marker); refusing to change it",
        );
      const marker = {
        taken: (
          await pool.query(
            "SELECT dump_taken_at FROM public.monolith_restore_marker LIMIT 1",
          )
        ).rows[0]?.dump_taken_at as Date | null | undefined,
      };
      // A marker left on a database that was later promoted must not keep it reconcilable for ever.
      const young = (
        await pool.query(
          "SELECT count(*)::int n FROM public.monolith_restore_marker WHERE restored_at > now() - interval '24 hours'",
        )
      ).rows[0].n;
      if (!young)
        fail(
          "the restore marker is older than 24 hours; restore again into a new database instead of reconciling this one",
        );
      checkRecord(list!, marker.taken ?? undefined);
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
      const dbname = decodeURIComponent(target!.pathname.slice(1));
      // pg_restore reads a name containing "=" or a URI prefix as a connection string.
      if (!/^[A-Za-z0-9_.-]+$/.test(dbname))
        fail(
          "the target database name may only contain letters, digits, _ . -",
        );
      say("target is empty; restoring (pg_restore --single-transaction)");
      const env = libpq(target!);
      // archive -> SQL -> (strip Neon-only lines) -> psql in ONE explicit transaction. COMMIT is sent only if
      // pg_restore finished cleanly; a truncated or failed read ROLLS BACK instead of committing a partial load.
      const toSql = spawn("pg_restore", ["--no-owner", "--no-acl", "-f", "-"], {
        env,
        stdio: [encrypted ? "pipe" : "ignore", "pipe", "pipe"],
      });
      // pg_restore reads a file argument itself, or the decrypted stream on stdin.
      let age: ReturnType<typeof spawn> | undefined;
      if (encrypted) {
        age = spawn("age", ["-d", "-i", identityFile!, dump!], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        age.stdout!.pipe(toSql.stdin!);
      } else toSql.stdin?.end();
      const load = spawn("psql", ["-v", "ON_ERROR_STOP=1", "-q", "-f", "-"], {
        env,
        stdio: ["pipe", "ignore", "pipe"],
      });
      const filter = new NeonOnlyFilter();
      load.stdin!.write("BEGIN;\n");
      toSql.stdout!.pipe(filter).pipe(load.stdin!, { end: false });
      let restoreError = "";
      toSql.stderr!.on("data", (d) => (restoreError += d));
      const filterEnded = new Promise<void>((resolve) =>
        filter.once("end", () => resolve()),
      );
      const exited = new Promise<number | null>((resolve) =>
        toSql.once("close", (code) => resolve(code)),
      );
      // Finish the transaction exactly once, after the SQL stream ended AND pg_restore reported its status.
      const converted = Promise.all([exited, filterEnded]).then(([code]) => {
        load.stdin!.write(code === 0 ? "COMMIT;\n" : "ROLLBACK;\n");
        load.stdin!.end();
        if (code !== 0)
          throw new Error(
            `pg_restore failed (exit ${code}): ${restoreError.slice(0, 300)}`,
          );
      });
      const results = await Promise.allSettled([
        converted,
        done(load, "psql"),
        ...(age ? [done(age, "age")] : []),
      ]);
      const rejected = results.find((r) => r.status === "rejected") as
        PromiseRejectedResult | undefined;
      if (rejected) throw rejected.reason;
      say(
        `Neon-only pg_attver column options removed: ${filter.stripped} line(s) (no other changes)`,
      );
      say("restored");
      // A dump of a database that was itself restored (and promoted with the marker left in) already has this table.
      await pool.query(
        "CREATE TABLE IF NOT EXISTS public.monolith_restore_marker (restored_at timestamptz NOT NULL DEFAULT now(), dump_taken_at timestamptz)",
      );
      await pool.query("DELETE FROM public.monolith_restore_marker");
      await pool.query(
        "INSERT INTO public.monolith_restore_marker(dump_taken_at) VALUES($1)",
        [dumpTime(dump!) ?? null],
      );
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
