# Handoff to the local builder — 2026-11-22

For the Claude session that works in the owner's local checkout ("Monolith 2.0" on the Windows PC `DESKTOP-6R3MFCG`).
It continues a cloud session that could not reach the owner's servers. Read `AGENTS.md`, `docs/PRD.md`, `docs/DECISIONS.md`
and `docs/ARCHITECTURE.md` first and follow `AGENTS.md`: bounded PRs, retained evidence for any test claim, no merge or
deploy without the owner's explicit approval, no GitHub Actions, no committed credentials, private captures or personal data.
This file is an operational continuity record under D011/D018; it adds no product scope.

## Where things stand

- **Goal:** an **owner-only alpha** (one user, the PRD's 100-capture pilot; D012 unchanged; Write capture only, no image or
  audio). Status: **NO-GO** until the owner's live actions below have pass artifacts. The checklist, daily routine and stop
  criteria are in `docs/MONOLITH_PRIVATE_PILOT_READINESS.md`, section "Owner-only alpha: go/no-go".
- **`main` contains everything built so far:** the earlier staging stack (live staging, hosted AI activation, actual-usage
  budget, source-read deadlines, expired-session message, live evaluation harness, the Windows backup drill) merged with the
  cloud session's work (model settings, VPS processor, encrypted backups and restore, truncated-usage accounting,
  `processingVersion` on the status endpoint). Merge commit `d013448`; docs follow-ups `73fa556` and the PR that adds this file.
- **Local verification (cloud sandbox, PostgreSQL 16, no Docker daemon):** typecheck, 50 test files / 346 tests, builds,
  `format:check` and `npm run test:restore-drill` (33/33) all pass. Receipts: `tests/evidence/alpha-candidate/`.
  **Nothing is deployed.** Merging to `main` deploys nothing.
- Draft PRs #27–#35 (the staging stack) are fully contained in `main`; the owner may close them. Closed PRs #36–#38 are too.

## Decisions to know (full text in `docs/DECISIONS.md`)

- **D012** single owner. **D013** evidence rules. **D014** GitHub project intelligence (disabled, gated).
- **D015** (2026-11-17) Windows-PC daily backup, 14 days — **superseded for alpha by D016**. `infra/backup/` and
  `npm run backup*` remain, unscheduled in intent. **The owner's PC may still have the scheduled task
  `MonolithStagingBackup`** (created by `npm run backup:schedule`). Ask the owner whether to keep it until the VPS backups are
  proven, then remove it with `schtasks /Delete /TN MonolithStagingBackup /F`.
- **D016** (2026-11-22) hosting and providers: app stays on Cloudflare Pages + API Worker + Access, Neon is the database.
  A Hostinger VPS runs two things only: the memory processor (`apps/worker/src/cli.ts`) and nightly encrypted dumps kept 30
  days. OpenAI: extraction `gpt-6.2-astra` (temporary) at reasoning effort `medium`, embeddings `text-embedding-3-small` at
  1536. Budget caps at the code's maximums; a real spend control at OpenAI is the backstop. **A deleted memory stays in
  backups for up to 30 days.**
- **D017** (2026-11-22) Neon Free **plus the $5/month add-on** (console: "run one project 24/7", 250 compute-hours). The
  add-on's exact terms were not verified; read the owner's Neon Billing page. Processor polls every **15 seconds**
  (`PROCESSOR_IDLE_POLL_SECONDS`); on Free alone it must be 1200.

## Facts about the owner's live systems (from the owner's screenshots, 2026-11-22)

- **Neon:** project `monolith-preflight`, branch `production`, AWS us-east-2, **Postgres 17** (so `PG_MAJOR=17`), compute
  0.25 to 2 CU, history 6 hours. Usage since Oct 31: 32.46 of 100 compute-hours, storage 61 MB, network 60 MB. The 24-hour
  graph showed the database awake continuously, consistent with the staging cron (every 5 minutes) keeping it awake (about 6
  CU-hours/day). The add-on was bought afterwards. Consider capping maximum compute at 0.5 or 1 CU.
- **Hostinger VPS:** KVM 4, Ubuntu 24.04, **running, nothing set up on it yet.** Root access exists through hPanel's Web
  console. Whether an SSH key is installed is unknown. The address is in hPanel; it is deliberately not recorded here.
- **Cloudflare staging** (`https://monolith.sabrathena.com`, details in `tests/evidence/staging-activation/` and
  `tests/evidence/hosted-ai-activation/`): remote AI mode enabled on an earlier source with a shared USD 20 cap; processor
  Worker on a 5-minute cron. Those receipts contain Cloudflare resource IDs (not credentials); review before making the repo public.
- **Quality evidence is at effort `low`** (`tests/evidence/live-ai-evaluation/`: 20 memories, 24 questions, about USD 0.32).
  The target is `medium`, which changes extraction output; the evaluation must be re-run (owner authorizes the spend).

## What only the owner can do (nine actions, pass artifacts in the readiness doc)

Approve the deploy; set up the VPS; create the backup role and age key; a live restore; OpenAI terms and a spend control that
really stops requests (project budgets may only alert; prepaid balance or key revocation are the hard stops); first live run and
the `medium` re-run; Access and Worker variable checks; physical-device acceptance; the date real captures begin. Never ask the
owner to paste a password, key or `.env` content into chat.

## Suggested next steps for you (in order)

1. **Verify what the cloud sandbox could not.** With Docker Desktop on the PC:
   `npm ci`, `npm run db:up` (compose is pgvector **pg17**), `npm run db:migrate`, `npm run verify`,
   `npm run test:restore-drill` (needs `pg_dump`/`pg_restore`/`psql` **17** and `age` on PATH; the backup script refuses a
   client whose major version differs from the server's), and from `infra/vps`:
   `docker compose --profile backup build` (builds both the `processor` and `tools` images; the PGDG apt install and the
   read-only filesystem with `tsx` have never run). Retain text receipts under `tests/evidence/`, not PNGs (D013).
2. **VPS setup** per `infra/vps/README.md` ("First-time setup"), with the owner. The cloud session could not SSH in (raw SSH is
   blocked there and it holds no credentials). If the owner's PC can SSH to the VPS, run the steps there, and have the owner
   approve each. The processor role must be created with SQL, not in the Neon console (console roles join `neon_superuser`).
   Compare `GET /api/intelligence/status` → `processingVersion` with the processor's `memory_worker_started` `version`.
3. **Cut over the runner:** stop the Cloudflare cron trigger on the processor Worker (a deployment: needs approval), then start
   the VPS. Job leases make an overlap safe, but it wastes database wake-ups.
4. **Backups:** create the read-only role with `infra/vps/backup-role.sql`, keep the age private key off the VPS, take the first
   live dump (`backup.sh --once`) and do a live restore into a new empty database ending `SAFE TO USE`.
5. **Measure** at `medium`: provider latency and the `model_timeout` count on the first live run. The 30 s provider timeout, 35 s
   processing bound and 90 s lease change together or not at all (`docs/MEMORY_INTELLIGENCE.md`).

## Map of the repository for this work

| Area | Where |
| --- | --- |
| Model settings and version string | `packages/memory/src/config.ts`, `packages/memory/src/model.ts` (`extract-v7:<model>:<embedding>:<dims>:effort=<effort>`) |
| Usage reservation and budget | `packages/db/src/model.ts` |
| Processor CLI, idle poll, retry delay | `apps/worker/src/cli.ts`, `apps/worker/src/runner.ts` |
| VPS packaging and runbook | `infra/vps/` (`README.md`, `compose.yaml`, `Dockerfile`, `*.env.example`) |
| Backups and restore | `infra/vps/backup.sh`, `backup-role.sql`, `restore.ts`, `reconcile.ts`, `neon-dump.ts` |
| Earlier Windows backup (superseded) | `infra/backup/` |
| Tests for this work | `tests/model-config.test.ts`, `tests/worker.test.ts`, `tests/vps-backup.test.ts`, `tests/restore-drill.ts` and `.test.ts` |
| Evidence | `tests/evidence/model-config/`, `vps-processor/`, `backup-restore/`, `alpha-candidate/` |

## Known limits and traps

- Real Neon dumps carry `ALTER ... SET (pg_attver=N)` lines that plain PostgreSQL rejects; `restore.ts` strips and counts them.
- `reconcile` works only on a database that `restore` created (marker table; refuse after 24 hours); drop the marker before promoting.
- A forged dump is possible for anyone who can write to the dump directory (the VPS holds only the public key).
- If backups fail for long, expired dumps are not pruned. `unhealthy` on the `backup` service is urgent.
- Reasoning effort is part of the processing version: the API Worker and the processor must carry identical extraction model,
  embedding model, dimensions and effort. Changing any of them strands queued jobs until `PROCESSING_COMPATIBLE_VERSIONS` lists the old version.
- Each model call reserves at least 20,000 tokens at the highest configured price: about USD 0.80 at USD 40 per million output
  tokens, so the USD 100 daily cap admits about 125 calls. Budget now counts actual usage for completed calls.
- Do not run Prettier over `docs/*.md`: the project's check covers code files only, and it re-pads existing tables.
