# Handoff — 2026-12-18, staging live on synthetic data; remaining gates before personal data

Operational continuity record under D011/D018 (replaced, not accumulated). Read `AGENTS.md`,
`docs/PRD.md`, `docs/DECISIONS.md` and `docs/ARCHITECTURE.md` first. It adds no product scope and
omits the VPS address and every credential.

## Bottom line

- **Staging is live on synthetic data.** Go-live stages 1–8 ran on 2026-12-17 (UTC) at release
  `946935449a55c85e182f28bfa13debc1fff4a703` against `monolith_activation_staging`. Per-stage results,
  deployment ids, rollback targets, cost and latency: `tests/evidence/deploy/staging-go-live-2026-12-17.md`
  (the receipt; this record does not repeat its tables).
- **Private alpha with personal data: still NO-GO** until the remaining steps below pass, each with its
  own owner "go". No personal data has been admitted and the GitHub connector stays off.
- **A deployment labelled `82cce82` (the recall fix) is live, but unverified and not proven live.** The
  `medium` evaluation wrongly abstained on Q11, Q14 and Q19 (Q04 partial). PR #49 (merge `82cce82`, change
  `9192b3e`, `packages/db/src/recall.ts`) fixes that in recall. A read-only inspection on 2026-12-18 found
  deployments labelled `82cce82` on the API Worker (deployment message), Pages (source) and the VPS (release
  folder), made on 2026-12-17 with no receipt from the time
  (`tests/evidence/deploy/staging-redeploy-82cce82-observed-2026-12-18.md`). Their content was not checked.
  The fix itself is verified only by an offline replay and 13 new database tests; it has **not been run
  against the live model**. The processing version is unchanged, so no reprocessing is needed. Known limit:
  names typed entirely in lowercase are not shortened and can still be missed.

## Current state (2026-12-18)

| Item | State |
| --- | --- |
| `main` | `1051608` when this was written, plus PR #52 (harness owner scope) and this correction. PRs #44–#51 are merged. Nothing after `82cce82` changes runtime code. |
| Deployed release | Labelled `82cce82` (API `2561cf1a-…`, Pages `3e1dd75a-…`), observed read-only on 2026-12-18; deployed 2026-12-17 without a receipt, so its content and gates (served assets match the build, status `processingVersion`) are not recorded. The go-live release before it was `9469354` (API `fe4d47c3-…`, Pages `695e4dd9-…`; gates in the go-live receipt). |
| Database | Neon `monolith-preflight`, database `monolith_activation_staging` (migrations 001–010, roles `monolith_activation_api` / `_processor`). The `UPDATE (status)` grant was applied and verified (receipt stage 3). The evaluation owner holds 0 captures after cleanup (20 of 20 deleted); whether the stage 7 synthetic capture was deleted is not recorded. The legacy `monolith_staging` is not the release target. Not re-inspected since 2026-12-17. |
| VPS processor and backups | Release staged and settings verified (stage 4); first live run `processed:1` (stage 7); nightly backup service healthy and a restore into a new empty Neon project ended `SAFE TO USE` (stage 2). Both containers run from the `82cce82` release folder since 2026-12-17 (observed 2026-12-18); the worker reports the expected version and `idlePollSeconds` 1200, the lower-cost Neon setting in the readiness cost table, so a new capture can wait about 20 minutes before it is processed. Images are tagged `:local` and each build overwrites the tag. Shared with n8n/Traefik (D019). Hardening plan written, not applied. Hardening state not re-inspected. |
| Cloudflare | `monolith-staging-api` and Pages on `82cce82` (observed 2026-12-18). The old `monolith-staging-processor` cron trigger is removed and its model key removed (stages 1 and 6). Hyperdrive caching, `workers_dev` and `preview_urls` settings, and the Access policy were not re-inspected in the receipt. |
| OpenAI | Both models answered on the new key (stage 6). Owner confirmed on 2026-12-17 that the balance is prepaid with auto-recharge off; not independently checked. **Terms (no-training/retention) not yet recorded.** |

## Remaining steps (each needs its own owner "go"; stop at any failed gate)

Commands and gates live in `infra/vps/README.md` and `infra/cloudflare/README.md`.

1. **Stage the harness release on the VPS.** PR #52 moves the harness owner scope to
   `live-evaluation-20261218`: the harness throws `state_missing_for_existing_owner_data` when its owner has
   prior rows and no state file, and the first run's state file is gone (not on the VPS root file system or
   in its containers, 2026-12-18). The retired scope `live-evaluation-20261217` keeps its user row, 20
   tombstones and about USD 0.29 of usage rows; do not reuse it. Each new scope starts the harness's USD 20
   cap at zero, which is why the scope is a reviewed constant. Stage the merge SHA under
   `/opt/monolith/releases/<SHA>` and build. Building re-points the `:local` image tags: the running
   processor keeps its old image until its next restart. Gate: the release files match the SHA; record the
   new image ids; state whether the processor was restarted on them (if so, its `memory_worker_started`
   version is unchanged). The change is test-only; redeploying the API Worker and Pages for it is optional
   and is the owner's call.
2. **Re-run the `medium` live evaluation harness** (about USD 0.30 at the configured prices; reported tokens
   times configured prices, not an invoice), in the release image under the processor role, as in the
   go-live receipt. Mount a persistent host directory (owned by the `monolith` user, mode 700) at the
   container's `.tmp`, remove any earlier report file first, and keep the state file afterwards: the last
   run's state was lost with its throwaway container. Before the run, close the gates the `82cce82`
   deployment left unrecorded: the served manifest matches the build, and `GET /api/intelligence/status`
   `processingVersion` equals the worker's `memory_worker_started` version
   (`extract-v7:gpt-6.2-astra:text-embedding-3-small:1536:effort=medium`).
   Gate: Q11, Q14 and Q19 answer from their expected sources; Q04 cites its expected sources; Q21, Q22 and
   Q24 still abstain; the other answered questions are unchanged; every citation is valid; 0
   `model_timeout`; cleanup deletes 20 of 20.
3. **Owner action 7:** Access whole-hostname policy and session expiry, denial of a foreign identity, the
   API Worker variables matching the VPS (including `MODEL_TOTAL_COST_MICROUSD`, which the receipt does not
   show checked equal on both), and the OpenAI no-training/retention terms recorded in a dated note
   (owner action 5, still open).
4. **Owner action 8:** on the physical iPhone with synthetic data: capture → ready → recall with citation →
   reject and undo one connection → correction → export → delete → not findable; then the owner signs off
   iPhone use and Explore.
5. **Owner action 9:** the owner names the pilot start date; the 100-capture pilot begins
   (`MONOLITH_PRIVATE_PILOT_READINESS.md`, "Owner pilot").

## Not verified / open risks

- Restoring a real note from a backup was not exercised: live held 0 captures at the drill.
- The prepaid-balance hard stop is owner-confirmed, not independently checked.
- Second-identity denial and WebKit / physical-device behavior.
- PR #49 against the live model (step 2 above), and the unrecorded gates of the `82cce82` deployment.
- Compound recall questions can abstain; accepted for the alpha (see below).
- No tool reconciles deletions after a Neon instant restore; it is a manual procedure (VPS runbook,
  "Backups").

## Deferred housekeeping

- D015's Windows task `MonolithStagingBackup`: the owner's condition ("after VPS backups pass") is now met
  by receipt stage 2, so removal can be discussed. Nothing has been changed.
- VPS shared-host hardening: plan written (`infra/vps/README.md`, "Shared-host hardening plan"), nothing
  applied.
- Merged branches can be deleted by the owner.

**Rollback.** Processor: `docker compose stop` (data stays queued). Model spend: revoke the OpenAI key.
App: `wrangler rollback` on the API Worker and roll Pages back to the previous deployment. Targets: the
`9469354` deployments (API `fe4d47c3-…`, Pages `695e4dd9-…`; the go-live receipt's "Deployed" ids). VPS:
rebuild and start compose from `/opt/monolith/releases/9469354…` (the `:local` image tags are overwritten
by each build). All model calls: remove `MEMORY_MODE` from the API Worker **and** stop the VPS processor (it has its own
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
- Connection review (PRD P0 item 7) was built early and shipped with PR #47.

## Known traps (still current)

- `enable-processing.ts` defaults to the legacy `monolith_staging`; always name `monolith_activation_staging`
  and its roles explicitly.
- Real Neon dumps can contain `pg_attver` options; restore strips and counts only those lines.
- Reconcile needs the restore marker and refuses after 24 hours; drop the marker before promoting.
- The VPS holds only the age public key; anyone who can write the backup folder can plant a forged dump.
- Model/embedding/dimension/effort changes alter the processing version; adopt old versions only via an
  explicit `PROCESSING_COMPATIBLE_VERSIONS` list.
- The 30 s provider timeout, 35 s bound and 90 s lease change together, never one alone. At `medium`, the
  go-live run saw 0 `model_timeout` in 21 notes (receipt).
- `--once` is a live run, not a dry run.
- Playwright runs overwrite tracked evidence PNG/JSON; restore them with `git checkout -- tests/evidence`.
- The acceptance scripts restart Postgres via `docker compose`; without Docker, use a local shim (see
  `tests/evidence/alpha-completion/acceptance.txt`).
- Do not run Prettier over `docs/*.md`.
