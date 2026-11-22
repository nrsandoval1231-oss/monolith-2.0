import { readdir, rm, mkdir } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

export const BACKUP_PATTERN = /^monolith-staging-\d{8}T\d{6}Z\.dump\.enc$/;

/** The operator folder must be absolute and outside the repository so backups can never be committed. */
export function assertBackupDir(
  dir: string | undefined,
  repoRoot: string,
): string {
  if (!dir || !isAbsolute(dir))
    throw new Error(
      "BACKUP_DIR must be set to an absolute folder outside the repository.",
    );
  const rel = relative(resolve(repoRoot), resolve(dir));
  if (!rel.startsWith("..") && !isAbsolute(rel))
    throw new Error("BACKUP_DIR must be outside the repository.");
  return resolve(dir);
}

export const backupName = (now = new Date()) =>
  `monolith-staging-${now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z")}.dump.enc`;

/** Newest first. */
export async function listBackups(dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  return (await readdir(dir))
    .filter((f) => BACKUP_PATTERN.test(f))
    .sort()
    .reverse();
}

/** Keep the newest `keep` backups; returns the names removed. Only files matching our own pattern are touched. */
export async function pruneBackups(dir: string, keep = 14): Promise<string[]> {
  const removed = (await listBackups(dir)).slice(keep);
  for (const name of removed) await rm(join(dir, name), { force: true });
  return removed;
}
