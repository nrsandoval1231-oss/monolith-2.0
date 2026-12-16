# Handoff — 2026-12-16, private-alpha completion audit

Operational continuity record under D011/D018 (replaced, not accumulated). Read `AGENTS.md`,
`docs/PRD.md`, `docs/DECISIONS.md` and `docs/ARCHITECTURE.md` first. It adds no product scope and
omits the VPS address and every credential.

## Bottom line

- **Engineering: ready.** On main `1e4ae35` + PR #44 + this branch, every local suite passes
  (receipts: `tests/evidence/alpha-completion/README.md`).
- **Private alpha: NO-GO** until the live steps below run with their own approvals. The
  integrated release has never been deployed, and the live database is currently **off**.

## Recovered state (2026-12-16)

| Item | State |
| --- | --- |
| `main` | `1e4ae35` (PR #45). PRs #39–#43 merged. |
| PR #44 `ops/vps-preparation` | Open. VPS preparation receipts plus **D019** (share the VPS with n8n/Traefik). This branch contains it; merge #44 first. |
| Hostinger VPS | Prepared 2026-11-22: `monolith` user, `/opt/monolith`, source `e113c19` staged, 2/2 images built, 0 Monolith services, 0 secret files. n8n + Traefik running. UFW inactive, root/password SSH on; a host listener on 5432 was observed. Not re-inspected (no SSH route from this session). |
| Neon `monolith-preflight` (PG 17) | **Compute endpoint disabled** since 2026-12-12; branch archived 2026-12-13. The API reports the org on **Launch** (`launch_v3`), not "Free + $5 add-on" as D017 records. Staging cannot reach its database. |
| Cloudflare | `monolith-staging-api` / `-processor` last deployed 2026-11-18, the pre-alpha release with the 5-minute cron runner. Hyperdrive caching disabled. |
| OpenAI | Not inspectable from here. Terms and hard stop still unrecorded. |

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

Found, deliberately not fixed (no feature expansion in this mission): connections (relationships) have
no accept/reject control, a PRD P0 item 7 gap; the owner corrects through interpretation review.
Compound recall questions can abstain. Both are listed in the readiness record's "Alpha completion audit".

Verified locally (synthetic data, PostgreSQL 16 + pgvector, Chromium): typecheck, 346/346 tests,
3 builds, format; browsers 78 standard + 39 iPhone-15 emulation + 10 intelligence + 4 canonical/Explore
+ 4 pilot + 1 CSP; pilot and intelligence HTTP acceptance; retrieval fixture gate; restart drill;
restore drill 33/33. Not verified: anything live, WebKit/physical iPhone, medium-effort quality.

## Go-live sequence (each stage needs its own owner "go")

Commands, gates and details live in `infra/vps/README.md` and `infra/cloudflare/README.md`. This is the
order. Stop at any failed gate.

0. **Merge** PR #44, then this PR. Note the merge SHA: it is the only release to stage.
1. **Neon back on.** Owner re-enables the endpoint (console, or approve the builder doing it through the
   Neon connection). Confirm the plan; it sets `PROCESSOR_IDLE_POLL_SECONDS` (15 if compute is paid
   for always-on, 1200 if not). Gate: a read-only query answers; record which migrations are applied.
2. **Backups first** (VPS runbook "Backups → One-time setup"): backup role via `backup-role.sql`, age
   key generated on the owner's computer (public half only on the VPS), first `--once` dump, then the
   live restore drill into a new empty Neon project. Gate: `backup_ok`, then `SAFE TO USE` and a
   deleted synthetic capture stays deleted. Counts-only receipt in `tests/evidence/deploy/`.
3. **Migrations and processor role** (after the step-2 dump): `enable-processing.ts` migrates and
   grants. Gate: `pg_has_role('<processor role>','neon_superuser','member')` = false.
4. **Release** (owner machine, `wrangler login`): stage the merge SHA on the VPS under
   `/opt/monolith/releases/<SHA>` and build. Remove the processor Worker's cron trigger (the cutover).
   Deploy the API Worker and Pages at the same SHA with the model variables from the agreement
   table. Gate: served manifest matches the build; `GET /api/intelligence/status` returns
   `processingVersion` = `extract-v7:gpt-6.2-astra:text-embedding-3-small:1536:effort=medium`.
5. **OpenAI controls:** terms recorded; a real hard stop (prepaid balance with auto-recharge off, or
   key revocation as the stop procedure); `MODEL_TOTAL_COST_MICROUSD` set equal on API and VPS.
6. **First live run:** queue empty → one synthetic capture → `--once` → `processed:1` → start the
   service. Gate: worker `version` equals the API `processingVersion`; record latency,
   `model_timeout` count and actual cost; synthetic recall cites the capture.
7. **Synthetic acceptance on the phone:** Access denial for a foreign identity; capture → ready →
   recall with citation → correction → export → delete → not findable. Then the `medium` re-run of
   the live evaluation harness. Owner signs off iPhone use and Explore.
8. **Admit personal data:** owner names the start date; the 100-capture pilot begins
   (`MONOLITH_PRIVATE_PILOT_READINESS.md`, "Owner pilot").

**Rollback.** Processor: `docker compose stop` (data stays queued). Model spend: revoke the OpenAI key.
App: `wrangler rollback` on the API Worker and roll Pages back to the previous deployment. Model
calls only: remove `MEMORY_MODE` from the API Worker. Database: Neon instant restore within the 6-hour
window, else a dump restore with deletions re-applied (never over live). Migrations are forward-only;
old Workers must not run against a newer schema, so roll back code only to a release that shares the schema.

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
