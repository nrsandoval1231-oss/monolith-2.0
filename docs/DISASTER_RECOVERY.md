# Personal disaster recovery

This procedure covers the isolated Windows personal database. It uses the shipped PostgreSQL restore utility to reapply deletions before cutover. For the separate hosted procedure, see the [VPS runbook](../infra/vps/README.md#restore).

## Backup design and custody

The scheduled Windows backup exports only `monolith_alpha_personal` through the read-only `monolith_alpha_backup` role. PostgreSQL custom-format archives and the deletion ledger are encrypted with `age` directly to the configured public recovery recipient. Each ciphertext has a SHA-256 sidecar. Daily archives are retained for 30 days; the protected deletion ledger is refreshed hourly. Configure the destination to be independent of the desktop (for example, a separately controlled synchronized or removable destination) and verify access from the recovery device. A local second folder on the same disk is not independent storage.

Keep the age private identity on a separate recovery device or owner-controlled offline custody. Only its public recipient belongs in local configuration. Do not place the recovery identity, password, plaintext dump, decrypted deletion ledger, or recovery key in the repository, desktop backup destination, or support logs. Maintain recovery-key custody separately from the computer and backup destination. Verify Windows volume encryption and protection state, or make the explicit owner choice to accept unencrypted storage; record which choice was made and do not label an unencrypted disk as encrypted.

The scheduler runs under the Windows owner account after sign-in: the archive task runs daily at 2:30 a.m. local time and the deletion-ledger task hourly. The computer must be powered on, signed in, and able to reach the configured independent destination. Check Task Scheduler's last-run result and confirm current ciphertext and sidecar files at the independent destination. A successful local command alone does not prove that off-device replication completed.

## Create and verify backups

Use the local configured paths and public recipient from the protected admission configuration. Never substitute a production credential in a command line or print it to logs. From the repository root:

```powershell
powershell.exe -NoProfile -File infra/personal/personal.ps1 backup
powershell.exe -NoProfile -File infra/personal/personal.ps1 deletions
```

Verify both ciphertext hashes against their sidecars, confirm the newest deletion record is newer than the archive and within the configured freshness window, then verify both encrypted artifacts are present and readable from the independent destination. Keep deletion records protected and include the newest one in every recovery. The runtime checks recovery artifacts periodically, including while admission is closed. A prior fresh verified pair remains usable while newer artifacts are being published. If no valid pair remains, the supervisor closes admission and stops remote processing, then reopens admission automatically once a valid pair and the other required settings are present. Backup jobs share a PostgreSQL session lock. A competing job skips the active run, and PostgreSQL releases the lock if its owner crashes. Preserve 30 days of encrypted artifacts; deleted content may remain in prior archives during that retention period, while the deletion ledger prevents its resurrection during restore.

## Restore to an isolated database

1. Stop the personal runtime and prevent any scheduled start during recovery. Preserve the original database and all backup artifacts unchanged. Do not restore over the original database.
2. From the independent destination, identify the newest valid encrypted archive and the newest valid deletion ledger. Verify SHA-256 sidecars before decryption. Confirm the ledger covers every known deletion through the recovery cutover. If the latest ledger is missing, stale, or cannot be validated, do not serve a restored database; reconcile the deletion gap first.
3. On the recovery device, decrypt the ledger only into a restricted, encrypted temporary directory:

   ```powershell
   age -d -i <path-to-offline-age-identity> -o <protected-temp-dir>\deletions.json <newest-deletions.json.age>
   ```

4. Start a fresh Compose project and named volume in restore-target mode. The example uses an unused loopback port and a new protected storage directory. This mode creates the database and admin credentials without populating the schema or application roles. Keep the database name `monolith_alpha_personal` for the personal runtime.

   ```powershell
   $restoreData = Join-Path $env:LOCALAPPDATA 'MonolithPersonalRecovery'
   $restoreStorage = Join-Path $restoreData 'storage'
   $restoreProject = 'monolith-alpha-recovery'
   $env:PERSONAL_DB_PORT = '55438'
   powershell.exe -NoProfile -File infra/personal/initialize.ps1 -StartDatabase -RestoreTarget -DataDirectory $restoreData -Storage $restoreStorage -ProjectName $restoreProject
   $adminPassword = (Get-Content -LiteralPath (Join-Path $restoreStorage 'admin-password.txt') -Raw).Trim()
   $env:RESTORE_TARGET_URL = 'postgresql://monolith_alpha_admin:{0}@127.0.0.1:{1}/monolith_alpha_personal' -f [Uri]::EscapeDataString($adminPassword), $env:PERSONAL_DB_PORT
   Remove-Variable adminPassword
   ```

   Always choose a project and port distinct from the original. Set `RESTORE_LIVE_URL` only when the original can safely be queried and its identity needs an additional exclusion. With the target still empty, run the existing restore tool:

   ```powershell
   node --import tsx infra/vps/restore.ts restore --dump <newest-archive.dump.age> --identity <path-to-offline-age-identity> --tombstone-file <protected-temp-dir>\deletions.json
   ```

   Supply required values using a protected process environment, not committed files or shell history. Confirm the restore command reports `SAFE TO USE` relative to the newest deletion ledger.
5. Apply the repository migrations and restricted grants to the restored database after `SAFE TO USE`. Then clear the restore URL from the process environment.

   ```powershell
   powershell.exe -NoProfile -File infra/personal/initialize.ps1 -ProvisionDatabase -DataDirectory $restoreData -Storage $restoreStorage -ProjectName $restoreProject
   Remove-Item Env:RESTORE_TARGET_URL
   ```

   Before cutover, verify surviving originals and revisions, absence of deleted captures and derived memories, and retention of the newest deletion evidence. Confirm runtime credentials cannot alter original note text or administer the database. Point the protected `deployment.json` at this storage directory, port and Compose project only after owner approval.
6. Configure the personal runtime for the new database only after these checks. Keep the former database intact and offline until the owner confirms the recovered notebook works through owner-only Tailscale HTTPS. Securely dispose of plaintext temporary artifacts after validation according to the owner's media policy.

For the current scripts, restore prerequisites, target URL controls, and exact role grants, consult [the shipped restore runbook](../infra/vps/README.md#restore). Do not use staging credentials or staging database resources for personal recovery.

## Recovery cadence and limits

Perform a populated restore rehearsal with synthetic data before first personal-data admission and after material backup/restore changes. This validates the path without exposing personal notes. Record the tested commit, artifact hashes, deletion reconciliation result and any manual steps in private operational records, not tracked evidence. A checksum proves artifact integrity, not off-device durability. A restore rehearsal proves only the tested artifact and environment; keep a current independent copy and recovery identity available.
