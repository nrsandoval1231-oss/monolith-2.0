# Handoff — 2026-12-16, private-alpha completion audit and continuation

Operational continuity record under D011/D018 (replaced, not accumulated). Read `AGENTS.md`,
`docs/PRD.md`, `docs/DECISIONS.md` and `docs/ARCHITECTURE.md` first. It adds no product scope and
omits the VPS address and every credential.

## Bottom line

- **Engineering: ready.** On main `1e4ae35` + PR #44 + PR #46 + the continuation PR, every local suite
  passes (receipts: `tests/evidence/alpha-completion/README.md`).
- **Private alpha: NO-GO** until the live steps below run with their own approvals. The
  integrated release has never been deployed. The database is back on (2026-12-16) but still on the
  pre-alpha schema.

## Recovered state (2026-12-16)

| Item | State |
| --- | --- |
| `main` | `1e4ae35` (PR #45). PRs #39–#43 merged. |
| PR #44 `ops/vps-preparation` | Open. VPS preparation receipts plus **D019** (share the VPS with n8n/Traefik). Merge first. |
| PR #46 completion audit | Open. Contains #44. Dependency fixes, stale-test repairs, shared-host notes, this record. Merge second. |
| Continuation PR (stacked on #46) | Open. Connection accept/reject (PRD P0 item 7), two rollback corrections from the #46 review. Merge third. |
| Hostinger VPS | Prepared 2026-11-22: `monolith` user, `/opt/monolith`, source `e113c19` staged, 2/2 images built, 0 Monolith services, 0 secret files. n8n + Traefik running. UFW inactive, root/password SSH on; a host listener on 5432 was observed. Not re-inspected (no SSH route from this session). |
| Neon `monolith-preflight` (PG 17) | **Back on.** The owner disabled the endpoint on 2026-12-12 (cost review) and it was re-enabled 2026-12-16 23:14 UTC, not by this builder. Active, fixed 0.25 CU, default idle suspend. **The deployed app uses `monolith_activation_staging`, not `monolith_staging`** (corrected 2026-12-17 by read-only queries: both Workers' Hyperdrives point there and `monolith_activation_processor` was connected). It has migrations 001–010, 21 tables, 0 captures, 0 jobs, 0 connections; `monolith_activation_api` and `monolith_activation_processor` already hold the `github_*` grants; `monolith_activation_api` lacks the new `UPDATE (status)` grant. The legacy `monolith_staging` (001–008, 2 synthetic captures, roles `monolith_staging_app`/`_processor`) is not the release target. Earlier state: The API reports the org on **Launch** (`launch_v3`), not "Free + $5 add-on" as D017 records. Staging cannot reach its database. |
| Cloudflare | `monolith-staging-api` / `-processor` last deployed 2026-11-18, the pre-alpha release with the 5-minute cron runner. Hyperdrive caching disabled. |
| OpenAI | The key connected to the builder's cloud session is **rejected by OpenAI** (`invalid_api_key`, 2026-12-16), so neither model id could be confirmed to exist and no live call was made. Whether the staging Worker holds the same key is unknown. Terms and hard stop still unrecorded. |

Live details: `tests/evidence/alpha-completion/live-inspection.txt` (metadata only, nothing changed).

## Fixed and verified in this session

1. **Dependency advisories:** a non-breaking `npm audit fix` (lockfile only) cleared vite (critical,
   dev-server RCE), wrangler/miniflare/ws (high) and cross-spawn (critical, Windows; the only
   production-tree advisory). `npm audit --omit=dev` = 0. Three test-runner advisories remain
   (vitest/tinypool) and need a vitest major upgrade, deferred as its own change. Wrangler is now
   4.175.0 for deploys.
2. **Stale intelligence tests:** the browser test and the intelligence acceptance script had not been
   re-run since the 2026-11-17 grounding rules. Both asked questions that recall now correctly
   abstains on. The probes were rewritten so they still prove correction invalidation, deletion,
   isolation and restart. Recall code unchanged; the compound-question limitation is documented.
3. **Shared host:** both VPS services carry `traefik.enable=false`; the runbook says to skip the
   empty-host SSH/firewall steps on the shared VPS and how releases/env files are laid out there.
4. **Config consistency:** the lifetime Monolith cost cap `MODEL_TOTAL_COST_MICROUSD` (set to USD 20 on
   hosted staging) was missing from the VPS example and the agreement table. A processor configured
   from the example would have run with no lifetime cap. Added to both.

5. **Connection review (PRD P0 item 7, continuation PR):** each link under a capture's "Connected
   memories" can be confirmed, rejected or reopened. Rejected links leave recall and Explore, stay
   listed for undo and stay in the export; the decision survives reprocessing when the link is the
   same. No migration (the status column existed). **One new grant:** `UPDATE (status)` on
   `memory_relationships`, applied by `processing-grants.sql`; without it the control returns an error.
6. **Rollback corrections (from the PR #46 review):** removing `MEMORY_MODE` from the API Worker does
   not stop the VPS processor, and a Neon instant restore to a past moment brings deleted captures
   back. The runbook and `DATA_LIFECYCLE.md` said otherwise; both now state the safe order.

Found, not fixed: compound recall questions can abstain (readiness record, "Alpha completion audit").
No tool reconciles deletions after a Neon instant restore; it is a manual procedure (VPS runbook,
"Backups"). Three dev-only test-runner advisories need a vitest major upgrade.

Verified locally by two independent sessions on 2026-12-16 (synthetic data, PostgreSQL 16 + pgvector,
Chromium): typecheck, 347/347 tests, 3 builds, format; browsers 78 standard + 39 iPhone-15 emulation +
10 intelligence + 4 canonical/Explore + 4 pilot + 1 CSP; pilot and intelligence HTTP acceptance;
retrieval fixture gate; restore drill 33/33; the grants script against a scratch role. Not verified:
anything live, WebKit/physical iPhone, medium-effort quality, the model ids at the provider.

## Go-live sequence (each stage needs its own owner "go")

Commands, gates and details live in `infra/vps/README.md` and `infra/cloudflare/README.md`. This is the
order. Stop at any failed gate.

0. **Merge** PR #44, then PR #46, then the continuation PR. Note the final merge SHA: it is the only
   release to stage.
1. **Neon is on (done 2026-12-16).** If the old processor Worker's 5-minute cron is still scheduled it
   keeps the compute awake around the clock; remove it (step 4) or accept that cost. Confirm the plan; it sets `PROCESSOR_IDLE_POLL_SECONDS` (15 if compute is paid
   for always-on, 1200 if not). Gate: a read-only query answers; record which migrations are applied.
2. **Backups first** (VPS runbook "Backups → One-time setup"): backup role via `backup-role.sql`, age
   key generated on the owner's computer (public half only on the VPS), first `--once` dump, then the
   live restore drill into a new empty Neon project. Gate: `backup_ok`, then `SAFE TO USE` and a
   deleted synthetic capture stays deleted. Counts-only receipt in `tests/evidence/deploy/`.
3. **Roles** (after the step-2 dump, workers stopped). Target database: `monolith_activation_staging`;
   roles `monolith_activation_api` and `monolith_activation_processor`. Use these names in every
   command, in `BACKUP_PGDATABASE` and in the VPS `DATABASE_URL`: `enable-processing.ts` defaults to
   the legacy `monolith_staging` and would prepare the wrong database. **No migration is pending**
   (001–010 applied, checked 2026-12-17) and both roles already hold the `github_*` grants, so
   `github-grants.sql` is not needed. The one change: run
   `apply-processing-grants.mjs monolith_activation_api` for the new `UPDATE (status)` on
   `memory_relationships`. Gate: it prints `privilege verification passed`,
   `pg_has_role('monolith_activation_processor','neon_superuser','member')` = false (it is today), and a
   read-only recall question through the API role returns without a permission error.
4. **Release** (owner machine, `wrangler login`): stage the merge SHA on the VPS under
   `/opt/monolith/releases/<SHA>` and build. Remove the processor Worker's cron trigger (the cutover).
   Deploy the API Worker and Pages at the same SHA with the model variables from the agreement
   table. Gate: served manifest matches the build; `GET /api/intelligence/status` returns
   `processingVersion` = `extract-v7:gpt-6.2-astra:text-embedding-3-small:1536:effort=medium`.
5. **OpenAI controls:** a **new, working key** (the one tried on 2026-12-16 is rejected), set on the API
   Worker and in `processor.env`, never in Git or chat; confirm `gpt-6.2-astra` and
   `text-embedding-3-small` answer for that account; terms recorded; a real hard stop (prepaid balance with auto-recharge off, or
   key revocation as the stop procedure; owner chose prepaid with auto-recharge off);
   `MODEL_TOTAL_COST_MICROUSD=100000000` (USD 100, the maximum; owner choice) on both API and VPS.
6. **First live run:** queue empty → one synthetic capture → `--once` → `processed:1` → start the
   service. Gate: worker `version` equals the API `processingVersion`; record latency,
   `model_timeout` count and the **actual cost per note at `medium`** (the USD 0.0033 figure was
   measured at `low`), then correct the cost estimate in the readiness record; synthetic recall cites the capture.
7. **Synthetic acceptance on the phone:** Access denial for a foreign identity; capture → ready →
   recall with citation → reject and undo one connection → correction → export → delete → not findable. Then the `medium` re-run of
   the live evaluation harness. Owner signs off iPhone use and Explore.
8. **Admit personal data:** owner names the start date; the 100-capture pilot begins
   (`MONOLITH_PRIVATE_PILOT_READINESS.md`, "Owner pilot").

**Rollback.** Processor: `docker compose stop` (data stays queued). Model spend: revoke the OpenAI key.
App: `wrangler rollback` on the API Worker and roll Pages back to the previous deployment. All model
calls: remove `MEMORY_MODE` from the API Worker **and** stop the VPS processor (it has its own
`MEMORY_MODE` and keeps calling the provider otherwise). Database: Neon instant restore within the
6-hour window, else a dump restore (never over live). **Either way deletions made after the restore
point come back:** export the deletion record before restoring, keep the app and processor stopped,
re-apply and verify before reconnecting (automated for a dump; manual for an instant restore, VPS
runbook "Backups"). Migrations are forward-only; old Workers must not run against a newer schema, so
roll back code only to a release that shares the schema.

## Owner decisions recorded 2026-12-16

- Neon stays on; monthly cost to be confirmed on the billing page (readiness record, cost table).
- Lifetime model cap: the maximum the code allows on both sides; OpenAI hard stop by prepaid balance.
- VPS hardening: plan written (`infra/vps/README.md`, "Shared-host hardening plan"); nothing applied.
- The multi-part question limit is accepted for the alpha; revisit after the pilot's first week.
- Connection review: the owner's note said to accept the gap and schedule it after week one, but it
  was already built in the continuation PR. Merging that PR ships it; leaving it unmerged defers it.

## Known traps (still current)

- Real Neon dumps can contain `pg_attver` options; restore strips and counts only those lines.
- Reconcile needs the restore marker and refuses after 24 hours; drop the marker before promoting.
- The VPS holds only the age public key; anyone who can write the backup folder can plant a forged dump.
- Model/embedding/dimension/effort changes alter the processing version; adopt old versions only via an
  explicit `PROCESSING_COMPATIBLE_VERSIONS` list.
- Medium-effort latency is unmeasured live; the 30 s provider timeout, 35 s bound and 90 s lease
  change together, never one alone.
- `--once` is a live run, not a dry run.
- Playwright runs overwrite tracked evidence PNG/JSON; restore them with `git checkout -- tests/evidence`.
- The acceptance scripts restart Postgres via `docker compose`; without Docker, use a local shim (see
  `tests/evidence/alpha-completion/acceptance.txt`).
- Do not run Prettier over `docs/*.md`.
- D015's Windows task `MonolithStagingBackup` stays until VPS backups pass; then discuss removal.
