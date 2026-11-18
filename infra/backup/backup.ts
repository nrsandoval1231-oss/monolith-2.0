/**
 * Free daily backup of the staging database: pg_dump (custom format) encrypted with a passphrase, written to an
 * operator folder outside the repo, keeping the newest 14. No paid Neon feature is used.
 *
 *   npm run backup
 *
 * Environment (never printed): BACKUP_DATABASE_URL (a role that can read every table; Neon direct, not Hyperdrive),
 * BACKUP_PASSPHRASE (16+ chars), BACKUP_DIR (absolute, outside the repo). BACKUP_ENV_FILE may name a private
 * KEY=VALUE file (default %USERPROFILE%/.monolith-backup.env) that is loaded when present.
 */
import { existsSync } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertPassphrase, decryptToFile, encryptToFile } from "./crypto";
import {
  assertBackupDir,
  backupName,
  listBackups,
  pruneBackups,
} from "./files";
import { done, parseTarget, spawnPg } from "./pgtools";

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export function loadBackupEnv() {
  const file =
    process.env.BACKUP_ENV_FILE ?? join(homedir(), ".monolith-backup.env");
  if (existsSync(file)) process.loadEnvFile(file);
}

export interface BackupResult {
  file: string;
  bytes: number;
  kept: number;
  pruned: string[];
}

export async function runBackup(
  env: NodeJS.ProcessEnv = process.env,
  now = new Date(),
): Promise<BackupResult> {
  const passphrase = assertPassphrase(env.BACKUP_PASSPHRASE);
  const dir = assertBackupDir(env.BACKUP_DIR, repoRoot);
  if (!env.BACKUP_DATABASE_URL)
    throw new Error("BACKUP_DATABASE_URL is not set.");
  const target = parseTarget(env.BACKUP_DATABASE_URL);
  await mkdir(dir, { recursive: true });
  const name = backupName(now);
  const partial = join(dir, name + ".partial");
  const plain = join(dir, name + ".verify.tmp");
  try {
    const dump = spawnPg("pg_dump", target, [
      "-Fc",
      "--no-owner",
      "--no-privileges",
      "-d",
      target.database,
    ]);
    const finished = done(dump, "pg_dump");
    await Promise.all([
      encryptToFile(dump.stdout!, partial, passphrase),
      finished,
    ]);
    // Prove the file is decryptable and a valid archive before it can displace an older backup.
    await decryptToFile(partial, plain, passphrase);
    const list = spawnPg(
      "pg_restore",
      target,
      ["--list"],
      ["pipe", "pipe", "pipe"],
    );
    const { createReadStream } = await import("node:fs");
    createReadStream(plain).pipe(list.stdin!);
    list.stdout!.resume();
    await done(list, "pg_restore --list");
    await rename(partial, join(dir, name));
  } finally {
    await rm(plain, { force: true });
    await rm(partial, { force: true });
  }
  const bytes = (await stat(join(dir, name))).size;
  const pruned = await pruneBackups(dir, 14);
  return { file: name, bytes, kept: (await listBackups(dir)).length, pruned };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  loadBackupEnv();
  runBackup()
    .then((r) =>
      console.log(
        `backup ok: ${r.file} (${r.bytes} bytes); ${r.kept} kept, ${r.pruned.length} pruned`,
      ),
    )
    .catch((e) => {
      console.error(
        `backup FAILED: ${e instanceof Error ? e.message : "unknown error"}`,
      );
      process.exit(1);
    });
}
