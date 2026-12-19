# Memory processor and backups on the VPS — operator runbook

Decision: D016 (`docs/DECISIONS.md`). The VPS runs **the memory processor and nothing else**
and **nightly database backups**. The website, API, Access and the live database stay on
Cloudflare and Neon. The **VPS CLI (`apps/worker/src/cli.ts`) is the chosen runner**. The Cloudflare
scheduled-worker entry (`apps/worker/src/index.ts`) is still in the code but has no schedule and
must stay that way, or two runners would compete for the same jobs.

What the processor does: every so often it looks in the database for captures waiting to be
interpreted, sends their text to OpenAI, and saves the result. It reaches out to Neon and OpenAI. Nothing
connects in to it: the compose file publishes no ports.

> **Status.** Written and checked locally only. No VPS, Neon database or OpenAI account was touched while
> preparing this. The first live run is yours; follow "First run" and keep your OpenAI limits and alerts on.

## What you need first

1. A Hostinger VPS with Ubuntu 24.04 LTS (or 22.04), at least 1 vCPU and 2 GB RAM, and an SSH key.
2. An **OpenAI API key** for this project, with spending limits set in the OpenAI dashboard. **Check in your own
   dashboard whether a limit actually stops requests or only sends an alert**: project budgets can be alert-only. The
   app's own budget only estimates. The reliable hard stops are a prepaid balance with auto-recharge off (if your
   account uses one) and revoking the key (see "Emergency pause").
3. The **processor database role**, created from your own computer (never the VPS):
   **Migration boundary:** the helper below applies pending migrations as well as
   grants. Run it only after an approved pre-migration backup exists and the owner
   has separately approved the live migration/role changes. Role creation or VPS
   preparation alone does not authorize this helper. If the backup is not ready,
   stop before running it.

   `node --import tsx infra/cloudflare/enable-processing.ts <processor_role> <database>`
   (see `infra/cloudflare/README.md`, "Memory processing rollout"). It asks for the admin
   connection string (hidden), applies migrations, runs `infra/cloudflare/processing-grants.sql`,
   and checks that the role can do what it needs and nothing more. Give the role a password in the Neon
   console. **Check it is not a member of `neon_superuser`:** Neon gives roles created in its console or API
   that membership, which carries admin privileges and defeats "restricted". If it is (run
   `SELECT pg_has_role('PROCESSOR_ROLE','neon_superuser','member');` as admin), create the role with SQL
   (`CREATE ROLE ... LOGIN PASSWORD ...`) and re-run the grants script instead. The VPS gets only this role's connection string — **never an admin or owner credential**.

4. Your allowlisted Access subject (`ACCESS_SUBJECT` on the API Worker) for `PROCESSOR_OWNER_ID`.

## Important: Neon compute-hours and the idle poll

Neon meters compute while the database is awake and suspends it after 5 idle minutes. The Free plan gives 100
compute-hours (CU-hours) a month; if they run out, **the database is suspended until the next billing period, so the
whole app goes down, not just processing.** A database kept awake day and night uses about 180 CU-hours a month at the
smallest size (0.25 CU).

**Chosen setup (D017):** the Free plan plus Neon's $5/month add-on (the owner bought it on 2026-11-22; it is shown in the
console as "run one project 24/7" with 250 compute-hours). 250 covers an always-awake database with about 70 hours to
spare, so `processor.env.example` sets `PROCESSOR_IDLE_POLL_SECONDS=15`: new captures are picked up within seconds. The
add-on's exact terms (what happens at the limit; whether it is per project) have **not** been verified by the repository
authors; read them in your Neon Billing page. Also consider capping the project's maximum compute (it shows 0.25 to 2 CU):
at 2 CU a busy hour uses 8 times the hours.

If the add-on is ever removed (Free plan only), set `PROCESSOR_IDLE_POLL_SECONDS=1200` so the database can sleep between
checks; a new capture then waits up to about 20 minutes. Check **Neon console → project Overview → Usage → Compute**
weekly for the first month either way.

## First-time setup

> **Shared host (D019, the actual Hostinger VPS).** That VPS already runs n8n and Traefik and was
> prepared on 2026-11-22 (`tests/evidence/local-verification/vps-*.txt`): a password-locked `monolith`
> user in the `docker` group, `/opt/monolith`, and source staged under
> `/opt/monolith/releases/<COMMIT>` from a verified `git archive` (no deploy key, no clone).
> **Skip steps 1–5 below there.** Steps 1–2 would change SSH and firewall settings that n8n, Traefik
> and the owner's admin access depend on; they need a separate shared-host hardening plan and approval.
> Stage each approved release into its own `/opt/monolith/releases/<COMMIT>` directory and run the
> compose commands from that release's `infra/vps`; keep `processor.env` and `backup.env` in
> `/opt/monolith` (mode 600) and symlink them into the release's `infra/vps` (`ln -s /opt/monolith/processor.env processor.env`),
> so one copy of each secret file exists. Both services carry
> `traefik.enable=false`, publish no ports and use their own compose project (`monolith-processor`),
> so they share nothing with the existing stacks except the Docker daemon. Docker-group membership is
> host-root-equivalent: it is not an isolation boundary from n8n.

Run these on the VPS over SSH. Replace values in CAPS.

1. **Create a normal user and lock down SSH** (as root, once):
   ```
   adduser monolith && usermod -aG sudo monolith
   rsync --archive --chown=monolith:monolith ~/.ssh /home/monolith
   ```
   Open a second terminal and confirm `ssh monolith@VPS_IP` works **before** continuing. Then in
   `/etc/ssh/sshd_config.d/50-hardening.conf` set `PasswordAuthentication no` and `PermitRootLogin no`,
   and run `systemctl restart ssh`.
2. **Firewall.** In Hostinger's VPS panel, allow inbound only SSH (port 22), ideally only from your own IP.
   On the server as well: `sudo ufw allow OpenSSH && sudo ufw --force enable`. Nothing else should
   be reachable from the internet.
3. **Updates:** `sudo apt update && sudo apt -y upgrade && sudo apt -y install unattended-upgrades git`.
4. **Docker:** follow https://docs.docker.com/engine/install/ubuntu/ (apt repository method), then
   `sudo usermod -aG docker monolith`, log out and back in, and check `docker compose version`.
5. **Get the code (read-only).** Create a key and add it as a read-only **deploy key** in the GitHub
   repository (Settings → Deploy keys; leave "Allow write access" off):
   ```
   ssh-keygen -t ed25519 -f ~/.ssh/monolith_deploy -N ""
   cat ~/.ssh/monolith_deploy.pub        # paste into GitHub
   GIT_SSH_COMMAND='ssh -i ~/.ssh/monolith_deploy -o IdentitiesOnly=yes' \
     git clone git@github.com:nrsandoval1231-oss/monolith-2.0.git
   cd monolith-2.0 && git config core.sshCommand 'ssh -i ~/.ssh/monolith_deploy -o IdentitiesOnly=yes'
   ```
   Check out the reviewed commit you approved, not an arbitrary branch (`git checkout COMMIT`).
6. **Create the secrets file.**
   ```
   cd infra/vps
   cp processor.env.example processor.env
   chmod 600 processor.env
   nano processor.env        # fill DATABASE_URL, PROCESSOR_OWNER_ID, MODEL_API_KEY
   ```
   Use the **direct** Neon host (no `-pooler`). `processor.env` is git-ignored; never commit, email or
   paste it anywhere.
7. **Make the Cloudflare API Worker agree** (next section) **before** starting.

## Settings that must agree (Cloudflare API Worker vs VPS)

The API stamps each new capture with the **processing version**
(`extract-v8:<extraction model>:<embedding model>:<dimensions>:effort=<effort>`) and embeds recall
questions. The processor only claims jobs carrying a version it lists. If the two disagree, jobs sit
unprocessed (never wrongly processed).

| Setting                                                                                                | API Worker                                          | VPS `processor.env` | Must be identical?                                                                                                              |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `MEMORY_MODE=remote`                                                                                   | var                                                 | yes                 | yes                                                                                                                             |
| `MODEL_API_KEY`                                                                                        | **secret** (`wrangler secret put`)                  | yes                 | same OpenAI project (a key per place is fine)                                                                                   |
| `MODEL_BASE_URL`                                                                                       | var                                                 | yes                 | yes                                                                                                                             |
| `EXTRACTION_MODEL`                                                                                     | var                                                 | yes                 | **yes — in the version**                                                                                                        |
| `EMBEDDING_MODEL`                                                                                      | var                                                 | yes                 | **yes — in the version and the vector space**                                                                                   |
| `EMBEDDING_DIMENSIONS`                                                                                 | var                                                 | yes                 | **yes — in the version and the vector space**                                                                                   |
| `MODEL_REASONING_EFFORT`                                                                               | var                                                 | yes                 | **yes — in the version**                                                                                                        |
| `MODEL_TIMEOUT_MS`                                                                                     | var                                                 | yes                 | no, but keep equal                                                                                                              |
| `MODEL_DAILY_TOKENS`, `MODEL_DAILY_COST_MICROUSD`                                                      | var                                                 | yes                 | keep equal (usage is counted once, in the database)                                                                             |
| `MODEL_TOTAL_COST_MICROUSD` (lifetime cap)                                                             | var (alpha: `100000000`, USD 100, the maximum)      | yes                 | **keep equal**: unset on one side means no lifetime cap there. Once reached, processing stops until it is changed on both sides |
| `MODEL_INPUT/OUTPUT/EMBEDDING_MICROUSD_PER_MILLION`                                                    | var                                                 | yes                 | keep equal (they size each reservation)                                                                                         |
| `MODEL_MAX_OUTPUT_TOKENS`                                                                              | not used (the API never extracts); may be set equal | yes                 | no                                                                                                                              |
| `PROCESSOR_OWNER_ID`                                                                                   | no                                                  | yes                 | the same person as `ACCESS_SUBJECT`                                                                                             |
| `PROCESSOR_IDLE_POLL_SECONDS`, `PROCESSING_COMPATIBLE_VERSIONS`, `DATABASE_URL`, `NODE_ENV=production` | no                                                  | yes                 | VPS only                                                                                                                        |
| `APP_ORIGIN`, `ACCESS_ISSUER`, `ACCESS_AUDIENCE`, `ACCESS_SUBJECT`, `HYPERDRIVE`, `CAPTURE_LIMITER`    | yes (unchanged)                                     | no                  | API only                                                                                                                        |

Only the API Worker holds Access settings; only the VPS holds the database URL of the processor role.
Do not set `GITHUB_*` on either side. Changing the API Worker's settings is a deployment and needs your
approval each time.

**Check it before any job is stuck.** While signed in, `GET /api/intelligence/status` returns `processingVersion`: the
version the API stamps on new captures. It must equal the `version` in the processor's `memory_worker_started` line.

**How a mismatch shows up otherwise.** The processor logs at start:
`{"event":"memory_worker_started","version":"…","compatibleVersions":[…],"idlePollSeconds":15}`.
When it is idle and finds waiting jobs it cannot claim, it logs (at most once a minute):
`{"event":"memory_worker_unclaimable_jobs","count":N,"oldestSeconds":S,"workerVersion":"…","waitingVersions":["…"]}`.
If `waitingVersions` differs from `workerVersion`, the API and the VPS disagree about a setting in the table.
Fix the setting that is wrong; do not guess. The lines contain no capture text.

## First run

**Live-action approval required.** The `--once` command is not a dry run: it connects to Neon,
claims up to two compatible queued jobs, writes results, and may send their text to OpenAI.
Before running it or starting the service, record the owner's provider-term/spending-control
decisions and obtain approval for the specific live run. Check queue counts and version agreement
under that approval. For a one-capture first run, establish that no other compatible work is waiting
before saving the approved synthetic capture; otherwise pause for an owner decision about that work.

1. `cd ~/monolith-2.0/infra/vps && docker compose build`
2. **Approved live processing, one batch, then exit** (prints the same lines as the live service):
   `docker compose run --rm processor node --import tsx apps/worker/src/cli.ts --once`
   Expect a `memory_worker_started` line and `{"processed":0,"failed":[]}` (or work done). An
   `memory_worker_unclaimable_jobs` line means a version mismatch (see above).
3. Save **one synthetic capture** in the app. Run step 2 again: expect `{"processed":1,…}` and the capture
   to become ready. Look at OpenAI's usage page for that one request.
4. Start the service: `docker compose up -d`, then `docker compose logs --tail 20`.
5. Record, for the pilot evidence (never any capture text): the number of `model_timeout` failures and
   how long a capture takes. If extraction times out, see "Timeouts" in `docs/MEMORY_INTELLIGENCE.md`.

## Everyday commands (run in `~/monolith-2.0/infra/vps`)

| Task                                    | Command                                                       |
| --------------------------------------- | ------------------------------------------------------------- |
| Is it running?                          | `docker compose ps`                                           |
| Watch the logs                          | `docker compose logs -f --tail 50` (Ctrl-C leaves it running) |
| Stop                                    | `docker compose stop`                                         |
| Start again                             | `docker compose up -d`                                        |
| Restart (after editing `processor.env`) | `docker compose up -d --force-recreate`                       |

Log lines to know (all content-free): `memory_worker_started`; `{"processed":N,"failed":[…]}` after work;
`memory_worker_unclaimable_jobs` (version mismatch); `memory_worker_processing_disabled` (`MEMORY_MODE`
missing/`disabled`: it stops and Docker keeps retrying); `memory_worker_invalid_configuration`
(a value in `processor.env` is wrong or missing: it stops and Docker keeps retrying — fix the file);
`memory_worker_tick_failed` (a pass failed, e.g. the database was unreachable; it retries within 30 seconds).

## Upgrading

Only after you approved and merged the change:

```
cd ~/monolith-2.0 && git fetch && git checkout APPROVED_COMMIT
cd infra/vps && docker compose up -d --build
docker compose logs --tail 20          # confirm the memory_worker_started line and its version
```

If the change touches model settings, update the API Worker (with your approval) **and** `processor.env` together.

### Changing the model or effort

`EXTRACTION_MODEL` is temporary and will change. A new model or effort means a new version, so captures
queued under the old one will not be claimed until you approve them. Steps: stop the processor; update the
API Worker and `processor.env`; set in `processor.env`
`PROCESSING_COMPATIBLE_VERSIONS=["OLD_VERSION_FROM_THE_LOG"]` (the old `version` value shown by
`memory_worker_started`); start; once the queue is empty and nothing is waiting, remove that line.

## Emergency pause

Do the quickest one that applies. None of them deletes data; waiting captures simply stay queued.

1. **Stop the processor** (stays stopped, even after a VPS reboot): `docker compose stop` on the VPS.
2. **VPS unreachable, or you want the database door shut:** in the Neon console, reset the processor role's
   password. Its connections then fail and it cannot process.
3. **Stop all OpenAI spending** (processor _and_ recall questions from the website): disable the key or
   revoke the key in the OpenAI dashboard (a spend limit may only alert). The website keeps working without
   semantic recall.
4. **Stop the website's model calls only:** remove `MEMORY_MODE` from the API Worker (a deployment; needs
   your approval). This does **not** stop the processor: it has its own `MEMORY_MODE=remote` in
   `processor.env` and keeps sending queued captures to OpenAI. To stop every model call, do step 1 as
   well (or step 3).

Pausing the processor does **not** stop backups (they keep running, which is what you want). To stop them
too: `docker compose --profile backup stop backup`.

To resume: undo the step, then `docker compose up -d`. Check logs for the `memory_worker_started` line.
A paused queue is safe: jobs keep their place and retry limits, and quota-deferred jobs wait for the next
database day.

## Backups (nightly dumps, kept 30 days)

Two layers protect the data, and they are different:

| Layer                                                      | Covers                                                     | Restore                                                                                                                      |
| ---------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Neon history** (6 hours on Free; up to 7 days on Launch) | The last few hours: a mistake or damage you notice quickly | Neon console "instant restore" to a chosen moment; **anything deleted after that moment comes back** (see the warning below) |
| **Nightly dump on this VPS** (30 days)                     | Anything older, or Neon itself being unavailable           | `restore.ts` into a **new empty database**, then deletions are re-applied (below)                                            |

**A deleted memory stays in the dumps for up to 30 days.** Deleting a capture removes it from the live
database at once, but every dump taken before the deletion still contains its text until that dump
expires (30 days after it was taken). Neon's history window adds the same for a few hours. Deletion
does not reach backups; that is why a restore must re-apply deletions before anyone can use it.
`docs/DATA_LIFECYCLE.md` states the policy.

**An instant restore needs the same care as a dump restore.** Rewinding the live branch to an earlier
moment also rewinds its deletion record, so a capture deleted after that moment returns with its text and
no trace that it was deleted. `restore.ts reconcile` deliberately refuses a database it did not create,
so no tool here repairs an instant restore. Until one exists, in this order: (1) stop the processor and
block the app (Access policy or Worker rollback) so nothing reads or writes; (2) **before** restoring,
save the current deletion record with `restore.ts export-tombstones --out FILE`; (3) restore; (4) with the
app still blocked, list every capture in the restored database that matches a record entry by
`capture_id` or `(owner_id, idempotency_key)` and delete each through the application's delete path;
(5) re-run the comparison until it returns nothing, then unblock. This is a manual, owner-approved
procedure, done once on a scratch branch (2026-11-16) and never against live data. If step 2 was
skipped, treat the restored database as unsafe to expose.

Each dump is dated (`monolith-20261122T020000Z.dump.age`), compressed, taken as one consistent snapshot, stored
mode 600 in a mode 700 directory, and **encrypted to a public key**: the VPS holds only the public half, so someone
who gets into the VPS cannot read the dumps. **Keep the private key (`age-key.txt`) on your own computer and in a
password manager or a printed copy at home; without it the dumps cannot be opened.** Dumps are also stored on
the same VPS; for protection against losing the VPS itself, copy them somewhere else now and then (for example
`scp` to your own computer). They stay encrypted in transit and at rest.

### One-time setup

1. **Find the Postgres major version** of your Neon project (Neon console → project Overview → Postgres → Version). **Confirmed 17** for `monolith-preflight` (owner screenshot, 2026-11-22).
   The backup image must carry the same `pg_dump` version, and `backup.sh` refuses to run if they differ.
   In `infra/vps/.env` (git-ignored) write `PG_MAJOR=17`.
2. **Create the read-only backup role** from your own computer (admin connection string, hidden prompts as in
   `enable-processing.ts`; never on the VPS):
   ```
   psql "$ADMIN_DATABASE_URL" -v backup_role=monolith_backup -f infra/vps/backup-role.sql
   psql "$ADMIN_DATABASE_URL" -c '\password monolith_backup'
   ```
   The script verifies the role cannot write, cannot create objects and is not a superuser or `neon_superuser`
   member, and rolls everything back if any check fails. Do not create this role in the Neon console.
3. **Create the encryption key** on your own computer (`age` is a free tool: https://age-encryption.org):
   `age-keygen -o age-key.txt`. It prints `Public key: age1...`. Put only that public line in `backup.env`.
4. **On the VPS**, create the dump folder and the settings file:
   ```
   sudo install -d -m 700 -o 1000 -g 1000 /var/backups/monolith
   cd ~/monolith-2.0/infra/vps
   cp backup.env.example backup.env && chmod 600 backup.env
   nano backup.env      # BACKUP_PGHOST (direct host), BACKUP_PGPASSWORD, BACKUP_PGDATABASE, BACKUP_AGE_RECIPIENT
   ```
   (The container user has id 1000, so only it, or root via `sudo`, can read the dumps.)
5. **Build and try one dump now:**
   ```
   docker compose --profile backup build backup
   docker compose --profile backup run --rm backup /app/infra/vps/backup.sh --once
   sudo ls -l /var/backups/monolith
   ```
   Expect `{"event":"backup_ok",...}` and one `.dump.age` file with a `.sha256` beside it. A
   `pg_dump_version_mismatch` message means `PG_MAJOR` is not your Neon version.
6. **Start the nightly service:** `docker compose --profile backup up -d backup`. It takes a dump once a day after
   02:00 UTC (and, after a restart, catches up the same day), then deletes dumps older than 30 days. It never
   deletes anything after a failed dump and never leaves fewer than 3 dumps.

### Checking backups

- `docker compose --profile backup ps`: `backup` should say `healthy`. **`unhealthy` means no dump in the last
  36 hours.** Nothing emails you; look at this weekly for the first month. A first check at the end of day one
  will say `starting` for up to 30 hours: that is normal.
- `docker compose --profile backup logs --tail 20 backup`: `backup_ok`, `backup_pruned` (counts only), or `backup_failed`
  with a short reason (`cannot_connect`, `pg_dump_version_mismatch`, ...). Logs never contain passwords or content.
- **If backups fail for a long time, expired dumps are not pruned** (pruning follows a successful dump and the newest
  three are always kept), so deleted memories can outlive 30 days in old dumps until it is fixed. Treat `unhealthy` as
  urgent.
- Anyone who can write to `/var/backups/monolith` can plant a forged dump (the VPS holds the public key). The restore
  checks the checksum for damage only; keep that directory root-only and compare a dump's checksum with one recorded
  elsewhere when it matters.
- A dump is only proven restorable by restoring it. Do the drill below once before real memories, then quarterly.
- Cost: one short database wake-up a day, plus the dump's download (counts toward Neon's 5 GB/month transfer on
  Free; a pilot-sized database is a few megabytes).

## Restore (new empty database, then re-apply deletions)

Do this **on your own computer** (or another machine you trust): the private key must not be on the VPS. You need
Docker, a copy of the dump (`scp` it from `/var/backups/monolith`), the `age-key.txt`, and **a new empty database**: a new
Neon project (free, and cleanest) or a new database in a project, or a local Postgres. **Never restore into the live
database**; the tool refuses if the target is the same host and database as the live one, or is not empty.

1. Make the **deletion record**, the list of what has been deleted since the dump. Restore reads it from the live
   database if that is still reachable (`--live-from-env`); otherwise use a file made earlier with
   `export-tombstones` (it holds ids, dates and keys only, no memory text). **If the live database is gone and you
   have no recent record, captures deleted since the dump will reappear.** In that case prefer Neon's own history
   if it still covers the moment before the damage, and say so plainly when you tell anyone what was recovered.
2. Build the tools image once (use your `PG_MAJOR`):
   `docker build -f infra/vps/Dockerfile --target tools --build-arg PG_MAJOR=17 -t monolith-tools .`
3. Restore and re-apply deletions in one step. Every remote URL **must end with `?sslmode=verify-full`** (private text
   travels over it) or the tool refuses. It also refuses a non-empty target, checks the dump's `.sha256` file, and refuses a
   deletion record older than the dump:
   ```
   export RESTORE_TARGET_URL='postgresql://ADMIN:PASSWORD@NEW-HOST/NEW_EMPTY_DB?sslmode=verify-full'
   export RESTORE_LIVE_URL='postgresql://monolith_backup:PASSWORD@LIVE-DIRECT-HOST/DATABASE?sslmode=verify-full'
   docker run --rm -it -v "$PWD/restore:/restore" -e RESTORE_TARGET_URL -e RESTORE_LIVE_URL monolith-tools \
     node --import tsx infra/vps/restore.ts restore \
     --dump /restore/monolith-20261122T020000Z.dump.age --identity /restore/age-key.txt --live-from-env
   ```
   (Put the dump and key in a folder named `restore` beside where you run this.) It restores into one transaction (rolled back if anything fails; Neon's `pg_attver` column options, which
   ordinary PostgreSQL rejects, are removed and counted, nothing else is changed),
   re-applies every recorded deletion through the application's own delete path (including stale retries
   written under new ids), restores pending object-deletion tasks, verifies, and prints counts only. The read-only backup
   role is enough to read the deletion record.
4. **Only if it ends with `SAFE TO USE (relative to the deletion record exported ...)` (exit 0)** may the restored
   database be used. It is only as current as that record: deletions after its export time are not reflected, so use a
   fresh record (`--live-from-env`) and cut over promptly. Exit 2 means the restore or verification failed; exit 3
   means it was restored with `--no-tombstones` and is **not safe**. The restored database holds one extra table,
   `monolith_restore_marker` (proof it came from this tool; `reconcile` works only on such a database, and only within 24 hours of the
   restore). **Before promoting the database to live, drop it** (`DROP TABLE public.monolith_restore_marker;`) so
   `reconcile` can never be pointed at live data; a later dump that still contains it restores fine anyway (the tool
   replaces it). A restored database has no roles or grants for the application: apply `infra/cloudflare/processing-grants.sql` (and
   the base grants) before pointing anything at it, and do not point the live app at it without your approval.
5. With the live database unreachable, use a file instead of `--live-from-env`:
   `--tombstone-file /restore/tombstones.json`. Make one any time with
   `restore.ts export-tombstones --out FILE` (needs `RESTORE_LIVE_URL`).

What a restore does **not** bring back: anything written after the dump other than deletions (new captures,
corrections, reviews). A dump is a point in time; Neon's history window is the better tool for "undo the last
few hours".

`npm run test:restore-drill` rehearses all of this on a throwaway local database with synthetic data; its latest
local Linux receipt is in `tests/evidence/local-verification/linux/` (33/33 against PostgreSQL 17).
Earlier PostgreSQL 16 receipts remain in `tests/evidence/backup-restore/`. These are rehearsals, not proof about Neon or Hostinger.

## Security notes

- The container runs as a non-root user, with a read-only filesystem, no added capabilities and no
  published ports. Secrets live only in `processor.env` (mode 600), read at start; nothing is baked into the image.
- The processor role cannot change originals, corrections, audit records or tombstones, and cannot create
  schema objects (verified by `processing-grants.sql`, which aborts on any surprise).
- Logs hold counts, versions and error codes only. `docker compose logs` is safe to share with a helper,
  but `processor.env` and `docker compose config` output (which prints the environment) are not.
- Rotate `MODEL_API_KEY`, the processor password and the backup password if any is ever exposed, and yearly. If
  the VPS is ever compromised, the encrypted dumps stay unreadable (the private key is not there), but rotate the
  database passwords and the OpenAI key anyway, and treat any dump taken with encryption disabled as exposed.

## Shared-host hardening plan (not applied)

**Plan only. Nothing here has been run.** D019 lets Monolith share this VPS but does not authorize
firewall or SSH changes; each phase below needs its own owner approval. The risk exists today whether
or not Monolith ships: on 2026-11-22 the host had UFW inactive, root and password SSH enabled, and
listeners on 22, 53, 80, 443, 4242, 4243, 5432, 5678, 20241, 48332 and 53397. Which of those are
reachable from the internet, and which process owns each, was not recorded. Monolith needs **no**
inbound port.

Goal: from the internet, only SSH (22) and web (80, 443 for Traefik) answer; 5432 is closed; SSH is
key-only; n8n and Traefik keep working.

**Why UFW alone is not enough.** Docker publishes container ports with its own NAT and forwarding
rules, which are evaluated before UFW's input rules. A port published as `5432:5432` stays open to
the internet with UFW enabled and set to deny. So the order below closes ports at the provider edge
and at the source first, and treats UFW as the last layer.

| Phase                       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                    | Check before moving on                                                                                                                                                                                                                      | Undo                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 0. Inventory (read-only)    | `ss -tlnp`, `docker ps --format '{{.Names}} {{.Ports}}'`, `iptables -S DOCKER-USER`, `sshd -T` for the root/password settings, the list of authorized keys, and a port scan of the VPS from another network. Note whether Hostinger's panel firewall is already on.                                                                                                                                                                       | Every listener has an owner and a verdict: public, local only, or remove. In particular: who owns 5432 (a host PostgreSQL, or n8n's database published by Docker), and whether 5678 (n8n) is published directly as well as through Traefik. | Nothing to undo.                                                                            |
| 1. Provider firewall        | In the Hostinger panel, a firewall for this VPS: allow inbound TCP 22, 80, 443; drop everything else. It filters before the host, so Docker cannot bypass it, and it cannot lock out the provider's browser console.                                                                                                                                                                                                                      | Scan from outside shows only 22, 80, 443. n8n loads through its normal address, a test webhook arrives, Traefik's certificate is still valid. A new SSH session opens.                                                                      | Disable the rule set in the panel.                                                          |
| 2. Close 5432 at the source | If Docker publishes it: change the mapping to `127.0.0.1:5432:5432`, or remove it and let n8n reach its database over the Docker network. If it is a host PostgreSQL: `listen_addresses = 'localhost'`. Same treatment for any other listener marked local only in phase 0 (5678 if Traefik already fronts n8n). Back up the n8n volume first; recreating its containers is a short n8n outage.                                           | `ss -tlnp` shows 5432 on 127.0.0.1 only. n8n starts, lists its workflows and runs one.                                                                                                                                                      | Restore the previous compose file and recreate the container.                               |
| 3. Key-only SSH             | First prove key login in a second session for the admin account and for `monolith`, and keep that session open. Then a drop-in that sorts first (for example `/etc/ssh/sshd_config.d/00-hardening.conf`, because the first value wins and Ubuntu's cloud-init file may set passwords on) with `PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `PermitRootLogin prohibit-password`. `sshd -t`, then reload.                | `sshd -T` shows the three values. A fresh key login works; a password attempt is refused.                                                                                                                                                   | Remove the drop-in and reload from the open session, or from the Hostinger browser console. |
| 4. Host firewall            | `ufw default deny incoming`, `ufw allow 22,80,443/tcp`, then `ufw enable`. For Docker-published ports add rules in the `DOCKER-USER` chain (kept in `/etc/ufw/after.rules` so they survive reboots) that drop new connections arriving on the public interface unless their original destination port is 80 or 443. Rules there see traffic after address translation, so match the original port with conntrack, not the container port. | Outside scan unchanged from phase 1 with the provider firewall briefly disabled. n8n, webhooks and Traefik certificate renewal still work after a reboot.                                                                                   | `ufw disable`; remove the `DOCKER-USER` block and reload.                                   |

Do the phases on a quiet day, one at a time, with the provider console open as the way back in.
Phases 1 and 3 remove most of the exposure and do not touch Docker. Phase 4 is defence in depth and the
one most likely to disturb n8n, so it goes last and can wait.

## Local evidence and remaining live checks

The owner's PC built both processor and tools images, including the PGDG install, and checked read-only
container startup and Linux graceful shutdown. Separately, an unchanged source copy in local Ubuntu WSL
passed all 50 files/346 tests, all 3 application builds, formatting, and 33/33 restore checks with actual
PostgreSQL 17 clients. Text receipts and independent review: `tests/evidence/local-verification/`.
Native Windows backup path/permission failures remain separately documented; Linux success does not
establish Windows ACL support.

This does not verify the target Hostinger machine or the integrated release against Neon/OpenAI.
Direct-host TLS, effective live role privileges, live backup transfer/compute use, first live dump and
isolated live restore still need the owner's specific approval and retained evidence. Earlier staging
receipts describe older live deployments; they do not certify this candidate. Real-data admission remains gated.
