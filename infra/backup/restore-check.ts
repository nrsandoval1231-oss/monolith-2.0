/**
 * Restore drill for the newest backup: decrypt, restore into a LOCAL scratch database, re-apply every deletion
 * recorded by the live database (so a capture deleted after the backup cannot come back), verify, and drop the
 * scratch database. Touches the live database only with read-only SELECTs of the content-free deletion record.
 *
 *   npm run restore-check
 *
 * Environment (never printed): BACKUP_DIR, BACKUP_PASSPHRASE, BACKUP_DATABASE_URL (live, read only here),
 * RESTORE_SCRATCH_URL (a local Postgres with pgvector; database name must end in _scratch; it is dropped and
 * recreated). Optional RESTORE_CHECK_RECEIPT: path of a short text receipt (counts only, no content).
 */
import { createReadStream } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Pool } from "pg";
import { assertPassphrase, decryptToFile } from "./crypto";
import { assertBackupDir, listBackups } from "./files";
import { done, isLocalHost, parseTarget, spawnPg } from "./pgtools";
import { loadBackupEnv } from "./backup";
import {
  readDeletionRecord,
  reapplyDeletions,
  verifyDeletions,
} from "./reapply";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export function assertScratch(url: string | undefined) {
  if (!url) throw new Error("RESTORE_SCRATCH_URL is not set.");
  const t = parseTarget(url);
  if (!isLocalHost(t.host))
    throw new Error(
      "Refusing: the scratch database must be on this computer (localhost).",
    );
  if (!/^[a-z0-9_]+_scratch$/.test(t.database))
    throw new Error(
      "Refusing: the scratch database name must end in _scratch.",
    );
  return t;
}

export async function runRestoreCheck(env: NodeJS.ProcessEnv = process.env) {
  const passphrase = assertPassphrase(env.BACKUP_PASSPHRASE);
  const dir = assertBackupDir(env.BACKUP_DIR, repoRoot);
  const scratch = assertScratch(env.RESTORE_SCRATCH_URL);
  if (!env.BACKUP_DATABASE_URL)
    throw new Error("BACKUP_DATABASE_URL is not set.");
  const liveTarget = parseTarget(env.BACKUP_DATABASE_URL);
  if (
    liveTarget.host === scratch.host &&
    liveTarget.port === scratch.port &&
    liveTarget.database === scratch.database
  )
    throw new Error("Refusing: scratch and live are the same database.");
  const newest = (await listBackups(dir))[0];
  if (!newest)
    throw new Error(
      "No backup found in BACKUP_DIR. Run `npm run backup` first.",
    );

  const lines: string[] = [];
  const log = (s: string) => {
    lines.push(s);
    console.log(s);
  };
  const results: boolean[] = [];
  const check = (name: string, pass: boolean, detail?: string) => {
    results.push(pass);
    log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  };

  const plain = join(dir, newest + ".restore.tmp");
  const adminUrl = new URL(env.RESTORE_SCRATCH_URL!);
  adminUrl.pathname = "/postgres";
  const admin = new Pool({ connectionString: adminUrl.toString() });
  const live = new Pool({ connectionString: env.BACKUP_DATABASE_URL, max: 1 });
  let restored: Pool | undefined;
  try {
    log(`backup: ${newest}`);
    await decryptToFile(join(dir, newest), plain, passphrase);
    check("backup decrypts and authenticates", true);

    await admin.query(
      `DROP DATABASE IF EXISTS ${scratch.database} WITH (FORCE)`,
    );
    await admin.query(`CREATE DATABASE ${scratch.database}`);
    // Neon dumps carry Neon-only column options (`ALTER COLUMN ... SET (pg_attver=N)`) that ordinary PostgreSQL
    // rejects. They are storage metadata, not data or schema. Strip exactly those lines, count them, and load
    // everything else with psql stopping on the first other error.
    const sql = spawnPg(
      "pg_restore",
      scratch,
      ["--no-owner", "--no-privileges", "-f", "-"],
      ["pipe", "pipe", "pipe"],
    );
    createReadStream(plain).pipe(sql.stdin!);
    const load = spawnPg(
      "psql",
      scratch,
      ["-v", "ON_ERROR_STOP=1", "-q", "-d", scratch.database, "-f", "-"],
      ["pipe", "pipe", "pipe"],
    );
    let stripped = 0,
      tail = "";
    const neonOnly =
      /^ALTER TABLE ONLY .+ ALTER COLUMN .+ SET \(pg_attver=\d+\);$/;
    sql.stdout!.on("data", (chunk: Buffer) => {
      const lines = (tail + chunk.toString("utf8")).split("\n");
      tail = lines.pop() ?? "";
      const keep = lines.filter((l) => {
        if (neonOnly.test(l.trimEnd())) {
          stripped++;
          return false;
        }
        return true;
      });
      if (keep.length) load.stdin!.write(keep.join("\n") + "\n");
    });
    sql.stdout!.on("end", () => {
      if (tail) load.stdin!.write(tail + "\n");
      load.stdin!.end();
    });
    load.stdout!.resume();
    await Promise.all([
      done(sql, "pg_restore (to SQL)"),
      done(load, "psql restore"),
    ]);
    log(
      `stripped ${stripped} Neon-only pg_attver column option lines (no other changes)`,
    );
    check("backup restores into the scratch database", true);
    restored = new Pool({ connectionString: env.RESTORE_SCRATCH_URL });

    const counts = async (pool: Pool) =>
      (
        await pool.query(
          "SELECT (SELECT count(*)::int FROM captures) captures,(SELECT count(*)::int FROM memories) memories,(SELECT count(*)::int FROM memory_embeddings) embeddings,(SELECT count(*)::int FROM capture_tombstones) tombstones",
        )
      ).rows[0];
    log(`restored counts: ${JSON.stringify(await counts(restored))}`);

    const client = await live.connect();
    let record;
    try {
      await client.query("BEGIN READ ONLY");
      record = await readDeletionRecord(client);
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    const owners = record.tombstones.map((t) => t.owner_id);
    const ids = record.tombstones.map((t) => t.capture_id);
    const missing = (
      await restored.query(
        "SELECT count(*)::int n FROM unnest($1::text[],$2::uuid[]) k(o,id) WHERE NOT EXISTS (SELECT 1 FROM capture_tombstones t WHERE t.owner_id=k.o AND t.capture_id=k.id)",
        [owners, ids],
      )
    ).rows[0].n as number;
    const resurrected = (
      await restored.query(
        "SELECT count(*)::int n FROM captures c JOIN unnest($1::text[],$2::uuid[]) k(o,id) ON c.owner_id=k.o AND c.id=k.id",
        [owners, ids],
      )
    ).rows[0].n as number;
    log(
      `live deletion record: ${record.tombstones.length} tombstones, ${record.pending.length} pending object tasks; ${missing} deleted after this backup, ${resurrected} would have come back without reconciliation`,
    );

    await reapplyDeletions(restored, record);
    for (const r of await verifyDeletions(restored, record))
      check(r.check, r.pass, r.detail);
    log(`reconciled counts: ${JSON.stringify(await counts(restored))}`);
  } finally {
    await restored?.end().catch(() => {});
    await live.end().catch(() => {});
    // Let PostgreSQL finish closing the pool sessions before removing the scratch DB.
    // FORCE here can interrupt a session while its socket is still closing.
    await admin
      .query(`DROP DATABASE IF EXISTS ${scratch.database}`)
      .catch(() => {});
    await admin.end().catch(() => {});
    await rm(plain, { force: true });
  }
  const ok = results.length > 0 && results.every(Boolean);
  log(ok ? "RESTORE CHECK PASSED" : "RESTORE CHECK FAILED");
  log("scratch database dropped; decrypted temp file removed");
  if (env.RESTORE_CHECK_RECEIPT)
    await writeFile(env.RESTORE_CHECK_RECEIPT, lines.join("\n") + "\n");
  return { ok, lines };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  loadBackupEnv();
  runRestoreCheck()
    .then((r) => process.exit(r.ok ? 0 : 1))
    .catch((e) => {
      console.error(
        `restore-check FAILED: ${e instanceof Error ? e.message : "unknown error"}`,
      );
      process.exit(1);
    });
}
