# Memory processor on the VPS — operator runbook

Decision: D015 (`docs/DECISIONS.md`). The VPS runs **the memory processor and nothing else**
(nightly backups are added separately). The website, API, Access and the live database stay on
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
   `node --import tsx infra/cloudflare/enable-processing.ts <processor_role> <database>`
   (see `infra/cloudflare/README.md`, "Memory processing rollout"). It asks for the admin
   connection string (hidden), applies migrations, runs `infra/cloudflare/processing-grants.sql`,
   and checks that the role can do what it needs and nothing more. Give the role a password in the Neon
   console. The VPS gets only this role's connection string — **never an admin or owner credential**.
4. Your allowlisted Access subject (`ACCESS_SUBJECT` on the API Worker) for `PROCESSOR_OWNER_ID`.

## Important: Neon Free and the idle poll

Neon Free gives 100 compute-hours (CU-hours) a month and suspends the database after 5 idle minutes. If
the compute runs out, **it is suspended until the next billing period — the whole app goes down, not
just processing.** A processor that checks every second would keep the database awake day and night
(about 180 CU-hours a month at the smallest size). So `processor.env.example` sets
`PROCESSOR_IDLE_POLL_SECONDS=1200`: when the queue is empty it checks every 20 minutes, and drains a backlog
quickly once it finds work.

Trade-off: a new capture can wait up to about 20 minutes before it is interpreted (keyword search and
the original text work immediately). Lower the number for faster processing at the cost of more
compute-hours; check **Neon console → Billing/Usage → Compute** weekly for the first month.

## First-time setup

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
(`extract-v5:<extraction model>:<embedding model>:<dimensions>:effort=<effort>`) and embeds recall
questions. The processor only claims jobs carrying a version it lists. If the two disagree, jobs sit
unprocessed (never wrongly processed).

| Setting                                                                                                | API Worker                                          | VPS `processor.env` | Must be identical?                                  |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------- | --------------------------------------------------- |
| `MEMORY_MODE=remote`                                                                                   | var                                                 | yes                 | yes                                                 |
| `MODEL_API_KEY`                                                                                        | **secret** (`wrangler secret put`)                  | yes                 | same OpenAI project (a key per place is fine)       |
| `MODEL_BASE_URL`                                                                                       | var                                                 | yes                 | yes                                                 |
| `EXTRACTION_MODEL`                                                                                     | var                                                 | yes                 | **yes — in the version**                            |
| `EMBEDDING_MODEL`                                                                                      | var                                                 | yes                 | **yes — in the version and the vector space**       |
| `EMBEDDING_DIMENSIONS`                                                                                 | var                                                 | yes                 | **yes — in the version and the vector space**       |
| `MODEL_REASONING_EFFORT`                                                                               | var                                                 | yes                 | **yes — in the version**                            |
| `MODEL_TIMEOUT_MS`                                                                                     | var                                                 | yes                 | no, but keep equal                                  |
| `MODEL_DAILY_TOKENS`, `MODEL_DAILY_COST_MICROUSD`                                                      | var                                                 | yes                 | keep equal (usage is counted once, in the database) |
| `MODEL_INPUT/OUTPUT/EMBEDDING_MICROUSD_PER_MILLION`                                                    | var                                                 | yes                 | keep equal (they size each reservation)             |
| `MODEL_MAX_OUTPUT_TOKENS`                                                                              | not used (the API never extracts); may be set equal | yes                 | no                                                  |
| `PROCESSOR_OWNER_ID`                                                                                   | no                                                  | yes                 | the same person as `ACCESS_SUBJECT`                 |
| `PROCESSOR_IDLE_POLL_SECONDS`, `PROCESSING_COMPATIBLE_VERSIONS`, `DATABASE_URL`, `NODE_ENV=production` | no                                                  | yes                 | VPS only                                            |
| `APP_ORIGIN`, `ACCESS_ISSUER`, `ACCESS_AUDIENCE`, `ACCESS_SUBJECT`, `HYPERDRIVE`, `CAPTURE_LIMITER`    | yes (unchanged)                                     | no                  | API only                                            |

Only the API Worker holds Access settings; only the VPS holds the database URL of the processor role.
Do not set `GITHUB_*` on either side. Changing the API Worker's settings is a deployment and needs your
approval each time.

**How a mismatch shows up.** The processor logs at start:
`{"event":"memory_worker_started","version":"…","compatibleVersions":[…],"idlePollSeconds":1200}`.
When it is idle and finds waiting jobs it cannot claim, it logs (at most once a minute):
`{"event":"memory_worker_unclaimable_jobs","count":N,"oldestSeconds":S,"workerVersion":"…","waitingVersions":["…"]}`.
If `waitingVersions` differs from `workerVersion`, the API and the VPS disagree about a setting in the table.
Fix the setting that is wrong; do not guess. The lines contain no capture text.

## First run

1. `cd ~/monolith-2.0/infra/vps && docker compose build`
2. **Dry check, one pass, then exit** (prints the same lines as the live service):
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
   your approval).

To resume: undo the step, then `docker compose up -d`. Check logs for the `memory_worker_started` line.
A paused queue is safe: jobs keep their place and retry limits, and quota-deferred jobs wait for the next
database day.

## Security notes

- The container runs as a non-root user, with a read-only filesystem, no added capabilities and no
  published ports. Secrets live only in `processor.env` (mode 600), read at start; nothing is baked into the image.
- The processor role cannot change originals, corrections, audit records or tombstones, and cannot create
  schema objects (verified by `processing-grants.sql`, which aborts on any surprise).
- Logs hold counts, versions and error codes only. `docker compose logs` is safe to share with a helper,
  but `processor.env` and `docker compose config` output (which prints the environment) are not.
- Rotate `MODEL_API_KEY` and the processor password if either is ever exposed, and yearly.

## Not verified yet

The Docker image has not been built here (no Docker daemon in the build sandbox); the install and CLI start were
rehearsed with the same `npm ci` commands outside Docker. Nothing has run on Hostinger, against Neon, or against
OpenAI. Those are first-run checks for you.
