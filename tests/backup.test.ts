import { afterAll, beforeAll, expect, test } from "vitest";
import { Readable } from "node:stream";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { testDatabaseUrl, testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { fixtureModel } from "../packages/memory/src/fixtures";
import { ProcessingRepository } from "../packages/db/src/processing";
import { decryptToFile, encryptToFile } from "../infra/backup/crypto";
import {
  BACKUP_PATTERN,
  assertBackupDir,
  backupName,
  listBackups,
  pruneBackups,
} from "../infra/backup/files";
import { runBackup } from "../infra/backup/backup";
import { assertScratch, runRestoreCheck } from "../infra/backup/restore-check";

const passphrase = "correct horse battery staple 42";
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "monolith-backup-test-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

test("encryption round-trips, and a wrong passphrase or any alteration is rejected", async () => {
  const plain = Buffer.from("synthetic backup bytes ".repeat(5000));
  const enc = join(dir, "a.enc");
  await encryptToFile(Readable.from([plain]), enc, passphrase);
  const encrypted = await readFile(enc);
  expect(encrypted.includes(Buffer.from("synthetic backup"))).toBe(false);
  const out = join(dir, "a.out");
  await decryptToFile(enc, out, passphrase);
  expect((await readFile(out)).equals(plain)).toBe(true);
  await expect(
    decryptToFile(enc, join(dir, "b.out"), "a different passphrase 12345"),
  ).rejects.toThrow(/wrong passphrase or corrupted/);
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length >> 1] ^= 1;
  await writeFile(join(dir, "t.enc"), tampered);
  await expect(
    decryptToFile(join(dir, "t.enc"), join(dir, "t.out"), passphrase),
  ).rejects.toThrow(/wrong passphrase or corrupted/);
  await expect(
    encryptToFile(Readable.from([plain]), join(dir, "x.enc"), "short"),
  ).rejects.toThrow("BACKUP_PASSPHRASE");
});

test("retention keeps the newest 14 backups and touches only backup files", async () => {
  const retention = await mkdtemp(join(tmpdir(), "monolith-retention-"));
  for (let day = 1; day <= 20; day++)
    await writeFile(
      join(retention, backupName(new Date(Date.UTC(2026, 10, day, 3)))),
      "x",
    );
  await writeFile(join(retention, "notes.txt"), "keep me");
  const removed = await pruneBackups(retention, 14);
  expect(removed).toHaveLength(6);
  const left = await listBackups(retention);
  expect(left).toHaveLength(14);
  expect(left[0]).toBe(backupName(new Date(Date.UTC(2026, 10, 20, 3))));
  expect(left.every((f) => BACKUP_PATTERN.test(f))).toBe(true);
  expect(await readdir(retention)).toContain("notes.txt");
  await rm(retention, { recursive: true, force: true });
});

test("the backup folder must be absolute and outside the repository; scratch must be local", () => {
  const repo = join(tmpdir(), "repo");
  expect(() => assertBackupDir(undefined, repo)).toThrow("BACKUP_DIR");
  expect(() => assertBackupDir("relative/dir", repo)).toThrow("BACKUP_DIR");
  expect(() => assertBackupDir(join(repo, "backups"), repo)).toThrow(
    "outside the repository",
  );
  expect(assertBackupDir(join(tmpdir(), "elsewhere"), repo)).toContain(
    "elsewhere",
  );
  expect(() =>
    assertScratch("postgresql://u:p@db.example.com/x_scratch"),
  ).toThrow("this computer");
  expect(() => assertScratch("postgresql://u:p@127.0.0.1/monolith")).toThrow(
    "_scratch",
  );
  expect(
    assertScratch("postgresql://u:p@127.0.0.1:5432/x_scratch").database,
  ).toBe("x_scratch");
});

test("end to end: encrypted backup, then restore-check re-applies a deletion made after the backup", async () => {
  const pool = testPool();
  await migrate(pool);
  await pool.query("TRUNCATE users CASCADE");
  const model = fixtureModel();
  const captures = new CaptureRepository(pool, {
    processingVersion: model.version,
  });
  const life = new LifecycleRepository(pool);
  const made = [];
  for (const [i, originalText] of [
    "We originally planned Monolith as a productivity dashboard about gardening.",
    "We changed direction. Monolith should focus on personal memory and continuity instead.",
    "We decided to keep the interface simple and capture-first.",
  ].entries())
    made.push(
      (
        await captures.create("alice", {
          originalText,
          capturedAt: `2026-11-0${i + 1}T12:00:00.000Z`,
          idempotencyKey: crypto.randomUUID(),
        })
      ).capture,
    );
  const processor = new ProcessingRepository(pool, model);
  for (let i = 0; i < 4; i++) await processor.runBatch("alice", 3);
  await life.delete("alice", made[2].id); // deleted BEFORE the backup

  const live = new URL(testDatabaseUrl);
  const scratch = new URL(testDatabaseUrl);
  scratch.pathname = "/monolith_restore_scratch";
  const env = {
    BACKUP_DATABASE_URL: live.toString(),
    BACKUP_PASSPHRASE: passphrase,
    BACKUP_DIR: dir,
    RESTORE_SCRATCH_URL: scratch.toString(),
  };
  const result = await runBackup(env);
  expect(result.file).toMatch(BACKUP_PATTERN);
  expect(result.kept).toBeGreaterThanOrEqual(1);
  // The file is encrypted: no plaintext note text, no PGDMP header.
  const bytes = await readFile(join(dir, result.file));
  expect(bytes.includes(Buffer.from("gardening"))).toBe(false);
  expect(bytes.subarray(0, 5).toString()).not.toBe("PGDMP");

  await life.delete("alice", made[0].id); // deleted AFTER the backup
  const check = await runRestoreCheck({ ...env });
  expect(check.ok).toBe(true);
  const text = check.lines.join("\n");
  expect(text).toMatch(/1 would have come back without reconciliation/);
  expect(text).toContain("RESTORE CHECK PASSED");
  expect(text).not.toContain(passphrase);
  expect(text).not.toContain("gardening");
  // The scratch database is dropped afterwards.
  const admin = new Pool({
    connectionString: Object.assign(new URL(testDatabaseUrl), {
      pathname: "/postgres",
    }).toString(),
  });
  expect(
    (
      await admin.query(
        "SELECT 1 FROM pg_database WHERE datname='monolith_restore_scratch'",
      )
    ).rowCount,
  ).toBe(0);
  await admin.end();
  await pool.end();
}, 180000);
