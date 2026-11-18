/**
 * One command to run the backup daily on this Windows computer:  npm run backup:schedule
 * Creates (or replaces) the per-user scheduled task "MonolithStagingBackup" at 03:00 local time. The task runs
 * `npm run backup` in this repository and appends content-free output to BACKUP_DIR\backup.log. Settings are read
 * from the private env file (BACKUP_ENV_FILE, default %USERPROFILE%\.monolith-backup.env), never from the task.
 * Remove it with:  schtasks /Delete /TN MonolithStagingBackup /F
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "win32")
  throw new Error(
    "backup:schedule uses Windows Task Scheduler. On macOS/Linux add a daily cron entry running `npm run backup` in this folder.",
  );
const repo = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const envFile =
  process.env.BACKUP_ENV_FILE ?? join(homedir(), ".monolith-backup.env");
if (!existsSync(envFile))
  throw new Error(
    `Create ${envFile} first with BACKUP_DATABASE_URL, BACKUP_PASSPHRASE and BACKUP_DIR (see docs/DATA_LIFECYCLE.md).`,
  );
const log = join(homedir(), "monolith-backup.log");
const command = `cmd /c "cd /d "${repo}" && npm run backup >> "${log}" 2>&1"`;
const result = spawnSync(
  "schtasks",
  [
    "/Create",
    "/F",
    "/SC",
    "DAILY",
    "/ST",
    "03:00",
    "/TN",
    "MonolithStagingBackup",
    "/TR",
    command,
  ],
  { stdio: "inherit" },
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`Scheduled daily at 03:00. Output: ${log}`);
