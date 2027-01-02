# Windows personal deployment

This runbook describes the isolated, single-owner Windows deployment.

## Scope and security boundary

The personal database is `monolith_alpha_personal` in a dedicated PostgreSQL 17/pgvector Compose project. The default database listener is `127.0.0.1:55433`; PostgreSQL data persists in a Compose named volume, while the admin/API/processor/backup role password files are in the owner-protected `%LOCALAPPDATA%\MonolithPersonal\storage` directory. Override the local data and storage directories with `PERSONAL_DATA_DIR` and `PERSONAL_STORAGE_DIR`. Never point personal commands at development, demo or test databases. Keep Docker, PostgreSQL, the app and worker loopback-bound.

The private web origin is the desktop's Tailscale HTTPS DNS name on port `9443`. Tailscale Serve proxies this origin to the app's loopback listener (default port `13002`). Serve remains private; Funnel and public listeners are not part of this setup. The runtime validates the expected HTTPS host and origin and requires both the owner credential and the configured Tailscale owner/device identity. Configure the enrolled iPhone peer by its full MagicDNS name in `PERSONAL_IPHONE_DNS_NAME`; do not put device names, IP addresses, or tailnet identifiers in tracked configuration. Check existing Serve routes before setup and preserve routes not owned by this deployment.

The owner password is DPAPI-protected in `%LOCALAPPDATA%\MonolithPersonal\owner.secret`. The OpenAI key, when configured, belongs in `%LOCALAPPDATA%\MonolithPersonal\provider.env`, formatted as one `OPENAI_API_KEY=...` line. Keep both in the owner-protected local directory; do not copy them into `.env`, the repository, backups, logs, or support messages. Browser drafts are stored locally in each browser profile without encryption. HTTPS protects transport, not these local drafts. Use a private browser profile, device screen lock and storage encryption; save wanted drafts before clearing site data.

Windows storage encryption is an admission gate unless the owner explicitly records acceptance of unencrypted storage. That owner decision does not replace recovery-key custody, an independent backup location, a current verified encrypted archive, or protected deletion reconciliation. Record only verifiable owner decisions in the local admission file; do not self-attest checks that have not been completed.

## Fresh installation

1. Use a supported Windows desktop with Node.js 22.12 or newer, npm, Docker Desktop/Compose, PostgreSQL 17 client tools, `age`, and Tailscale installed. Sign in to Windows as the owner account and connect Tailscale. Keep the recovery identity off this desktop; only its public age recipient is configured here. Tailscale Serve requires HTTPS certificates enabled for the tailnet; see [Tailscale HTTPS](https://tailscale.com/docs/how-to/set-up-https-certificates).
2. Clone the repository and check out the reviewed personal-deployment branch or merged commit. From the repository root, install the locked dependencies:

   ```powershell
   npm ci
   npm run build --workspace=@monolith/web
   ```

3. Set `PERSONAL_IPHONE_DNS_NAME` to the exact enrolled iPhone MagicDNS peer name in the current PowerShell session. Optionally set `PERSONAL_DATA_DIR`, `PERSONAL_STORAGE_DIR`, `PERSONAL_DB_PORT`, `PERSONAL_BIND_PORT`, and `PERSONAL_COMPOSE_PROJECT` before initialization. Keep paths local and owner-controlled. Do not use the ordinary development `.env` for personal credentials.
4. Initialize storage, the database schema and restricted roles, and the personal runtime settings:

   ```powershell
   powershell.exe -NoProfile -File infra/personal/personal.ps1 initialize
   ```

   This creates the dedicated Compose project/volume, random role passwords under the protected storage directory, migrations, restricted roles, owner/iPhone deployment settings, and DPAPI-protected owner secret. When PostgreSQL is already running, the lower-level schema/role setup is `powershell.exe -NoProfile -File infra/personal/initialize.ps1 -ProvisionDatabase`. Migration 014 adds persistent monthly model-budget reservations. Never use development reset, test truncation, demo seeding, or destructive Compose commands with the personal project.
5. Retrieve the generated owner password in a private local console and store it in the owner's password manager:

   ```powershell
   powershell.exe -NoProfile -File infra/personal/personal.ps1 owner-password
   ```

6. The launcher records the iPhone peer selector and loopback ports in owner-protected `deployment.json`. It derives the exact HTTPS origin, Tailscale owner login and authorized desktop/iPhone addresses at runtime. The app also requires HTTP Basic authentication as user `owner` with the generated owner password. The launcher manages only its own HTTPS `9443` route to the designated loopback listener, which defaults to `127.0.0.1:13002`. Inspect existing Serve status first. [Tailscale Serve identity headers](https://tailscale.com/docs/features/tailscale-serve#identity-headers)
7. Configure and verify encrypted backups as described in [Disaster recovery](DISASTER_RECOVERY.md) before admitting notebook data. Configure BitLocker or explicitly record the owner's acceptance of unencrypted local storage; do not treat acceptance as a claim that encryption is enabled.
8. Create the dedicated OpenAI project, configure its USD 25 monthly project limit and enable **Enforce a hard limit** in project spend settings, disable data sharing for that project where supported, and create a project-scoped key. OpenAI distinguishes a monitoring budget from a hard limit and notes enforcement may not be instantaneous; see [OpenAI project spend limits](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform). Install the key only into the private `%LOCALAPPDATA%\MonolithPersonal\provider.env` file as one `OPENAI_API_KEY=...` line. Do not make a provider request as part of setup. The runtime default is AI-off until the admission and provider gates are satisfied.
9. Install owner-session scheduled tasks and verify status:

   ```powershell
   powershell.exe -NoProfile -File infra/personal/personal.ps1 install-tasks
   powershell.exe -NoProfile -File infra/personal/personal.ps1 start
   powershell.exe -NoProfile -File infra/personal/personal.ps1 status
   ```

   Open only the configured private HTTPS URL on the desktop and authorized iPhone. Verify the signed-in owner can reach the app and that unauthenticated or non-owner requests are denied. Do not use development authentication on this runtime.

### Local configuration files

`personal.ps1 initialize` writes owner-protected `%LOCALAPPDATA%\MonolithPersonal\deployment.json` with `iphoneDnsName`, `storageDirectory`, `databasePort`, `bindPort`, and `composeProject`. It derives the desktop's Tailscale DNS name/login and the enrolled devices' current Tailscale addresses when starting. Do not check in this generated file; it contains device-specific deployment values. The sanitized [deployment example](../infra/personal/deployment.example.json) is a field reference, not a populated live configuration.

`admission.json` is also local and owner-controlled. Its gate fields are `setupVersion`, `storageEncryptionVerified`, `ownerAcceptsUnencryptedDisk`, `offDeviceKeyVerified`, `backupRecipient`, `backupDirectory`, `independentStorageVerified`, `providerHardLimitVerified`, and `providerSharingDisabled`. Copy the sanitized [admission example](../infra/personal/admission.example.json) to the local data directory, then set values only after checking them on that computer and account. An owner may explicitly accept unencrypted storage by setting `storageEncryptionVerified` false and `ownerAcceptsUnencryptedDisk` true; this records a decision, not evidence of encryption. Set verification fields true only after performing their checks. This owner decision is not a waiver of recovery-key custody, independent storage, a fresh archive, or deletion-ledger gates. Provider gates stay false until the dedicated project has the hard limit and data-sharing settings verified. The runtime remains closed until the backup artifacts and other required gates are valid.

`provider.env` is optional and contains the project-scoped key only when remote AI is intentionally activated. To select a compatible model or roll back without changing code, create owner-protected `%LOCALAPPDATA%\MonolithPersonal\model.env` using the sanitized [model settings example](../infra/personal/model.example.env). Only allowlisted model and recall settings may be overridden; provider endpoints, credentials and spending ceilings are not configurable here. Keep rate values matched to the selected provider model/tier. Older deployments without a cached-input rate use the uncached input rate for conservative accounting. The launcher fixes both daily and monthly internal cost ceilings at USD 24, does not load a second key or endpoint from this file, and validates the resulting settings at runtime. `owner.secret`, database password files, `deployment.json`, `admission.json`, provider keys, model.env, recovery identities, and backup artifacts are machine-specific runtime state and are never committed.

## AI and operating budget

### Evidence recall preview (not yet approved for personal rollout)

The `RECALL_PROFILE=intact-evidence-preview` setting in the protected `model.env` exposes the existing Recall Lab 002 E recall flags as one reversible selection. It enables intact, speaker-aware evidence delivery, the deterministic intent selector and the existing evidence-reading prompt with the measured 48,000-byte ceiling; the optional bridge search stays off. It changes neither admission nor provider, model, privacy, budget or processing settings. It is incompatible with `RECALL_PASSAGE_ANSWERS=true` and conflicting explicit research flags. Omit the setting for existing behavior. Restarting the application with the setting removed restores the previous recall path. The launcher clears any inherited profile before reading protected settings, including on pause.

The [frozen delivery results](../tests/recall-lab/RESULTS.md) report 461/470 intact evidence sets and 466/470 fully covered conversations, up from 341 and 422 with the B packer, with zero paired losses against B on those measures. [Lab 002](../tests/recall-lab-002/RESULTS.md) reproduced the delivery result on the application adapter; these are exposed imported-chat benchmarks, not independent answer accuracy or a guarantee for the personal notebook or its provider. The benchmark also used disabled embeddings; the preview leaves the installed embedding settings unchanged. E disables the imagined-note and gather steps; mixed sources, corrections, context and retries use the existing evidence packer. No Phase III experimental reader is included. The 99% research gate stays HOLD. Before considering activation, verify this PR, compare against the actual existing recall route using isolated synthetic records and free local inference if already available, check citations, abstentions, corrections, deletion, owner isolation, resource limits and rollback, obtain D006 review, and obtain separate deployment and provider-usage authority. Do not enable on the personal installation merely because the profile is supported.

When enabled, the runtime defaults to `gpt-6.2-sol` at medium reasoning for extraction and `text-embedding-3-small` at 1536 dimensions for embeddings. The standard short-context rate snapshot is USD 2.00 per million uncached input tokens, USD 0.10 per million cached input tokens, USD 10.00 per million output tokens (including reasoning tokens), and USD 0.02 per million embedding tokens ([GPT-6.2 Sol model](https://developers.openai.com/api/docs/models/gpt-6.2-sol), [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [text-embedding-3-small](https://developers.openai.com/api/docs/models/text-embedding-3-small)). The request output cap and service input cap remain below the model's long-context threshold. API and worker must report matching processing versions before the worker processes jobs. Chat Completions requests set `store:false`; confirm the provider project's retention and sharing settings separately. Each ledger row snapshots the model unit prices used for its reservation; upgrades do not reprice completed historical rows. Existing pre-upgrade rows retain their recorded cost/reservation as the authoritative conservative amount.

Every model operation uses a persistent PostgreSQL reservation before the provider request. The concurrency-safe UTC calendar-month internal limit is USD 24, and reservations that are pending or have unknown outcomes remain counted conservatively. The separate provider-side hard project limit must be set to USD 25; it is an additional enforced ceiling and is not automatically raised. Check `GET /api/intelligence/budget` while authenticated for recorded and reserved usage. Provider billing remains authoritative. When AI is paused or the internal limit is reached, capture, editing, and keyword search remain available; semantic memory operations may be unavailable.

To pause or resume processing:

```powershell
powershell.exe -NoProfile -File infra/personal/personal.ps1 pause-ai
powershell.exe -NoProfile -File infra/personal/personal.ps1 resume-ai
```

Pause restarts the local runtime with remote AI disabled. A provider request already transmitted may still complete. Resume only after the local admission, backup, model-version, and provider-limit requirements are verified.

## Routine operation, upgrades and rollback

From the repository root, use these commands in PowerShell:

```powershell
powershell.exe -NoProfile -File infra/personal/personal.ps1 start
powershell.exe -NoProfile -File infra/personal/personal.ps1 restart
powershell.exe -NoProfile -File infra/personal/personal.ps1 stop
powershell.exe -NoProfile -File infra/personal/personal.ps1 status
```

The scheduled runtime starts after owner sign-in, opens Docker Desktop if it is not running and waits about three minutes for it; the database container has its own restart policy. A powered-off or signed-out desktop is not reachable from the iPhone. Verify backup tasks and newest archive/deletion record regularly. The lower-level scripts and Compose template are in `infra/personal/`.

### Upgrade from the original Windows personal installation

Perform this upgrade during a maintenance window. Keep the previous checkout,
its credentials and owner state, its scheduled-task definitions, and the existing
database volume for rollback. Verify a recent encrypted backup and deletion
ledger before proceeding. Prepare the reviewed new checkout with `npm ci` and
`npm run build --workspace=@monolith/web`.

1. Record the previous commit and the old task configuration locally. From the
   old Compose configuration, identify its exact project, port, and named
   volume. The original logical volume was `monolith_alpha_personal_pg`. Its
   Docker name was project-qualified. Inspect the old database container's
   mount metadata to confirm the actual name before proceeding.
2. Suspend the old scheduled tasks and wait for any running backup or deletion
   export to finish before switching launchers. The original and upgraded backup
   scripts use different lock mechanisms. Stop the old runtime with its own
   launcher, then stop the old Compose `db` service. Keep the named volume.
3. In the reviewed checkout, set the local variables below to the actual
   installation values. Use new protected directories outside both checkouts.
   Run the migration as the same Windows owner. The previous owner password
   and backup password are tied to that Windows account through DPAPI.

   ```powershell
   $env:PERSONAL_DATA_DIR = $newOwnerData
   $env:PERSONAL_STORAGE_DIR = Join-Path $newOwnerData 'storage'
   $env:PERSONAL_COMPOSE_PROJECT = $oldComposeProject
   $env:PERSONAL_DB_PORT = $oldLoopbackPort
   $env:PERSONAL_PG_VOLUME = $oldDockerVolumeName
   $env:PERSONAL_IPHONE_DNS_NAME = $enrolledIphoneDnsName
   powershell.exe -NoProfile -File infra/personal/migrate-legacy.ps1 -LegacyRepo $oldCheckout -LegacyStorage $oldDatabaseStorage -LegacyDataDirectory $oldOwnerData -DataDirectory $env:PERSONAL_DATA_DIR -Storage $env:PERSONAL_STORAGE_DIR -ProjectName $oldComposeProject -VolumeName $oldDockerVolumeName
   powershell.exe -NoProfile -File infra/personal/personal.ps1 initialize
   ```

   Migration verifies the PostgreSQL cluster at the original mount root and
   records the exact volume in the protected `database-layout.json`. The
   initializer rejects a legacy volume without explicit adoption. The new
   Compose file treats the selected volume as external, and both initialization
   and scheduled startup reject a missing cluster. The migration copies the
   original role credentials into the new protected directory, converts the
   backup password from same-owner DPAPI for the current launcher, and carries
   forward the protected owner secret, admission settings, AI pause marker,
   and ignored provider key when present. Keep these copies out of Git.
4. Review the copied admission settings and configure the exact Tailscale peer.
   Re-register the tasks from the new checkout and start Monolith. Verify it
   uses the existing database, and check owner-only HTTPS, existing notes and
   revisions, backup/deletion jobs, API/worker version agreement when AI is
   enabled, and budget status before regular use.

For subsequent upgrades, use the same data and credential directories and the
same Compose project. The layout receipt pins the database volume across
scheduled starts. Do not remove or recreate the volume to resolve a startup
error. Keep the last reviewed checkout and task definitions.

To roll back, stop the upgraded runtime and suspend its tasks. Stop only its
database service, then start the previous Compose definition with its original
project, credentials, and unchanged volume. Restore the old task definitions
and start the previous checkout with its original owner data. Roll back in place
only when the previous application supports the current schema. If compatibility
is uncertain, restore the verified backup and latest deletion record into an
isolated recovery project following [Disaster recovery](DISASTER_RECOVERY.md).

## Reconstruction dependencies

Reconstruction requires the reviewed repository commit, Windows owner account, Docker Desktop, Tailscale access and authorization, the iPhone's owner-account peer enrollment, owner password or a controlled reinitialization, PostgreSQL role credentials (or a new isolated database initialization), the provider project/key if AI is wanted, the age recovery identity, public age recipient, and an independent writable backup destination. The private Tailscale DNS name, owner login, peer addresses, local passwords and provider key are deliberately supplied locally and are not committed.

See [Disaster recovery](DISASTER_RECOVERY.md) and [data lifecycle](DATA_LIFECYCLE.md).
