# Private pilot readiness — operator checklist

Assessment date: 2026-11-08. Reviewed baseline: `c512206624dde4e5574850f52233951c0fd7d47b` (PR #5). **Real-provider pilot is blocked; production enablement is not approved.** This requested checklist consolidates operational gates from the existing PRD, architecture, intelligence and lifecycle contracts; it adds no product specification, runtime registry, service or policy decision. No merge, deployment, provisioning, provider call or Cloudflare login was performed for this inventory.

Status meanings: **Verified** = the stated local property has source/retained evidence; **Partially verified** = local proof exists but the live boundary remains untested; **Blocked** = a prerequisite or operator decision is absent; **Deferred** = outside this pilot and must stay unavailable. Checked boxes attest only their stated scope. Operators must replace role owners with named people and attach sanitized pass artifacts before closing unchecked boxes. Never put secrets, raw captures, JWTs or provider bodies in artifacts.

## Inventory and gates

| Check | Status | Accountable owner | Evidence / artifact required to pass |
| --- | --- | --- | --- |
| [x] Production entries pin production mode; API pins Access authentication; processor forbids development owner fallback; fixture mode is rejected in production. | Verified locally | Security reviewer | `apps/api/src/index.ts`, `apps/worker/src/index.ts`, `apps/worker/src/runner.ts`, `packages/config/src/env.ts`, `packages/memory/src/config.ts`. Access verifies RS256, issuer, audience, subject, exp and iat in `apps/api/src/auth.ts`. |
| [ ] Bind a specific Cloudflare account, private application origin and consenting subject. Verify Access covers the whole hostname and `/api/*`; verify issuer/audience/immutable subject against signed identity, session expiry and denial for missing/invalid/foreign identity. | Blocked | Infrastructure operator + consenting owner | Redacted account/application configuration and live signed-identity negative/positive test receipt. No account binding exists in committed Wrangler configuration; remote state is unknown. |
| [ ] Verify hostname routing and prevent alternate-host/preview bypass. Keep `workers_dev: false` and `preview_urls: false` on both Workers; keep local development servers private. | Partially verified | Infrastructure operator | Both Wrangler files set those flags locally. Pass requires live route/preview/alternate-host denial checks and same-origin Pages/API capture/reload receipt. |
| [ ] Provide `HYPERDRIVE` to the API (and to the scheduled processor only if it is ever enabled; the chosen VPS runner connects directly instead), with query caching explicitly disabled on each configuration. | Blocked | Database/infrastructure operator | Sanitized binding IDs and authoritative cache-disabled configuration, plus live read-after-write/delete test. Both entries require the binding and supply its connection string to pg; neither committed config contains it. Missing binding cannot fall back to direct production `DATABASE_URL`. |
| [ ] Provision private PostgreSQL/pgvector with TLS, encryption at rest, UTC day boundaries, correct migrations and restricted runtime credentials. Keep administrative migration credentials separate. | Partially verified | Database operator | Local migrations and restricted-role tests exist; pass requires live role/schema/column privilege inventory, TLS/encryption settings and synthetic lifecycle/processing/export/graph receipt under actual runtime roles. No live database grants were inspected. |
| [ ] Confirm managed secret and variable presence for each selected runtime, with names/presence only. | Blocked | Infrastructure operator | Environment management reports no configured secrets/runtime variables; local ignored `.env` is development configuration, disabled by default, not managed-secret evidence. Pass requires redacted per-runtime presence checklist and validated configuration; never list values. |
| [ ] Select provider endpoint/models, privacy terms, retention/deletion and no-training controls before sending even synthetic test material. | Blocked | Consenting owner + privacy/operator owner | Recorded endpoint/model compatibility and explicit provider terms/settings approval; actual retention and deletion behavior must come from provider commitments, not application assumptions. |
| [ ] Set approved prices, application token/cost caps, provider-side spending cap and stop owner. | Partially verified | Budget owner + operator | Local reservations are persistent, owner locked, retained on failures/deletion, and use configured prices. Local rehearsal (tests/staging-gates.test.ts, [receipt](../tests/evidence/staging-gates/README.md)) proves, with a fake provider and no network, that a token or cost cap below one call's reservation fails the job with a generic code and no provider call or usage row, that a cap fitting one call rejects the next call and defers the job without burning attempts, and that restored caps resume processing. Pass still requires chosen numerical caps/prices, provider cap receipt, live synthetic quota-denial/actual-usage reconciliation and stop procedure. App reservations are not invoice guarantees or a global Cloudflare quota. |
| [ ] Verify the chosen runner's limits for a bounded controlled run. | Partially verified | Runtime operator | **Runner selected (D016): the worker CLI in a container on a VPS, `infra/vps/`; the Cloudflare scheduled Worker stays unscheduled.** Local receipts: CLI start/stop, idle interval and SIGTERM (`tests/worker.test.ts`), version-mismatch log, workspace-only install rehearsal (`tests/evidence/vps-processor/`). Still required: image build and run on the real VPS, owner, memory/connection/timeout/lease limits under real latency, a stop (`docker compose stop`) and restart drill, and a synthetic recovery receipt. |
| [ ] Verify live write/recall admission limits and edge abuse controls. | Partially verified | Infrastructure operator | `CAPTURE_LIMITER` is configured at 30/minute/subject/edge with namespace `1001`; confirm account uniqueness and live 429/retry behavior. It is not a global spending cap. |
| [ ] Set backup retention and rehearse restore with deletion reconciliation before restored data can become readable. | Partially verified | Database operator + consenting owner | **Retention selected (D016): two layers — Neon's history window (6 hours on Free) plus nightly encrypted dumps from the VPS kept 30 days.** A deleted memory remains in dumps for up to 30 days (`docs/DATA_LIFECYCLE.md`). Local receipts (PostgreSQL 16, synthetic data, `tests/evidence/backup-restore/`): the shipped backup job, read-only role, encryption, 30-day pruning, restore into an empty database and automated reconciliation (`infra/vps/restore.ts`), covering all three KNOWN GAPs, stale retries and the object-task path. Still required for the box to be ticked: a live dump from Neon (direct host, matching `pg_dump` major version, read-only role created with SQL on the real database), a live restore into a new empty database ending `SAFE TO USE`, VPS disk/key-custody/access review and encryption terms, recovery point/time targets, and a recent deletion record available when the live database is lost (there is no journal). Restart receipts prove persistence/reconnection only. |
| [ ] Rehearse correction, delete, export and deletion while processing is pending/running against the selected private runtime. | Partially verified | Acceptance owner | Retained local synthetic API/browser receipts exist. Pass requires live synthetic evidence that originals/derivatives/relationships/graph/search/export disappear appropriately, repeated delete is safe, stale submission returns 410, and in-flight processing cannot republish deleted evidence. Content-free usage/tombstones/audits remain by documented policy. Locally, deleting a processed synthetic capture is proven to remove its memories, embeddings, relationships, graph evidence and export rows while content-free model usage and tombstones remain; the live check is still open. |
| [ ] Confirm bounded export and secure oversized-account fallback. | Partially verified | Data operator | Export is bounded to 8 MiB/100,000 records, metadata-only embeddings and a complete snapshot; pass requires selected pilot dataset within limits, successful live JSON completion and documented operator-assisted secure export route if exceeded. |
| [ ] Verify privacy logging across Worker/Pages/Access/database/provider and operator tooling. | Partially verified | Security/privacy operator | Worker configs disable observability; explicit application logs are generic event/count messages, provider redirects are rejected and error bodies are not exposed. Pass requires platform logging/settings review and sanitized synthetic request/error traces demonstrating no credentials, prompts, responses or raw captures in logs. Infrastructure logging is unknown. Browser drafts are unencrypted local/session storage; record device/site-data handling consent. |
| [ ] Verify exact release build, dependency integrity and served CSP/headers. | Partially verified | Release/security owner | Existing receipts show lockfile install, builds/dry-runs and zero reported production advisories at receipt time. Static `_headers` specifies self-only scripts/styles/fonts/connect, no framing/objects and private no-store. Pass requires final-commit verification receipt, release artifact hashes, served header checks and live Home/Remember/Explore without CSP failures. Vite hashes are cache identifiers, not SRI; no script SRI attribute is claimed. Local tests do not establish Pages applies headers or CSP permits every deployed interaction. |
| [ ] Obtain explicit 04 Sage & Clay visual acceptance; verify physical mobile use and performance. | Blocked | Product owner + acceptance owner | Use [D021](BRAND.md) and the [current asset dependencies](MONOLITH_UI_CANONICAL.md#approved-assets-and-visual-sign-off). Pass requires approved assets and board comparison, retained desktop/mobile evidence, owner sign-off and physical-device timing/accessibility receipts. Headless emulation does not certify physical devices, dense projections or long-session GPU behavior. |
| [ ] Establish live-provider quality, latency, actual cost and user trust with synthetic sources before real personal data. | Blocked | Acceptance owner + consenting owner | Retained corpus/query manifest, grounded citations/abstentions, relevance/false-memory review, failure/timeout behavior, latency and provider actual-usage/cost evidence. Select numeric acceptance thresholds after baseline, as required by PRD; fixture scores are not live quality. |
| [ ] Keep audio/image/file uploads, R2, connected ingestion, public sharing and autonomous external actions unavailable. | Deferred | Product/runtime owner | Existing capability boundaries remain unavailable. Uploads require a verified R2 deletion consumer and explicit policy before a later rollout; no consumer exists. No account-deletion workflow is delivered; operator must separately define/verify removal before promising it. |

## Exact configuration prerequisites

Read from `packages/config/src/env.ts`, `packages/memory/src/config.ts`, `packages/db/src/model.ts` and both runtime entries. Populate the selected runtime only through its approved secret/variable mechanism; no key belongs in a URL or browser bundle.

| Runtime/configuration | Names and constraints |
| --- | --- |
| API production identity | `APP_ORIGIN` exact HTTPS origin; `ACCESS_ISSUER` exact HTTPS Cloudflare Access team issuer; `ACCESS_AUDIENCE`; `ACCESS_SUBJECT`. `NODE_ENV=production` and `AUTH_MODE=access` are pinned in the Worker. `DEV_USER_ID` is development-only. |
| Database/admission bindings | API: `HYPERDRIVE`, `CAPTURE_LIMITER`. Scheduled processor: its own `HYPERDRIVE`. Runtime `DATABASE_URL` is derived from Hyperdrive; the chosen VPS CLI requires a private `DATABASE_URL` for the restricted processor role (direct Neon host, `sslmode=verify-full`) in a mode-600 git-ignored `infra/vps/processor.env`. Exact API-versus-VPS variable list: `infra/vps/README.md`. |
| Real provider, API and processor | `MEMORY_MODE=remote`; secret `MODEL_API_KEY`; `MODEL_BASE_URL` HTTPS without userinfo/query/fragment; `EXTRACTION_MODEL`; `EMBEDDING_MODEL`; `EMBEDDING_DIMENSIONS` decimal integer 1–4096; `MODEL_TIMEOUT_MS` 100–30000; optional `MODEL_REASONING_EFFORT` (`none|minimal|low|medium|high|xhigh|omit`, default `medium`; part of the processing version, so API and processor must match) and `MODEL_MAX_OUTPUT_TOKENS` (integer 256–16000, default 8192). Timeouts are unmeasured at medium effort. Endpoint must support JSON `/chat/completions` and `/embeddings`, bounded valid usage and configured dimensions. |
| Application budgets/prices, API and processor | `MODEL_DAILY_TOKENS` 10000–10000000; `MODEL_DAILY_COST_MICROUSD` 1–100000000; `MODEL_INPUT_MICROUSD_PER_MILLION`, `MODEL_CACHED_INPUT_MICROUSD_PER_MILLION`, `MODEL_CACHE_WRITE_MICROUSD_PER_MILLION`, `MODEL_OUTPUT_MICROUSD_PER_MILLION`, `MODEL_EMBEDDING_MICROUSD_PER_MILLION` each 0–100000000. Decimal digit strings only. All rates are required for remote processing; cache writes are reported separately from ordinary input and cached reads. Reserve at least 20000 tokens per call (potentially more by payload); a smaller daily ceiling admits none. Zero prices are accepted by parsing but require deliberate pricing approval and cannot establish a spending guarantee. |
| Processor scope/version | `PROCESSOR_OWNER_ID` must equal the verified intended owner. Optional `PROCESSING_COMPATIBLE_VERSIONS` is a JSON array of at most 32 explicit nonempty trimmed versions, each at most 512 characters; default is the exact same-model `extract-v4` and effort-less `extract-v5` predecessors (`[]` disables adoption). Optional `PROCESSOR_IDLE_POLL_SECONDS` (VPS only; 1–3600, default 1, example 1200 so Neon Free can suspend). Match API/worker model versions; approve compatibility explicitly, never infer from version ordering. Production has no `DEV_USER_ID` fallback. |

Disabled-mode read prerequisite: graph/source/export requests also reference memory_embeddings, memory_relationships, memory_reviews and model_usage. The base SELECT list in infra/cloudflare/README.md has been corrected to include those existing tested read grants; do not postpone them until remote processing. No database grants were changed by this documentation repair.

Least-privilege comparison: `infra/cloudflare/README.md` base grants plus combined processing grants match the explicit SQL exercised by `tests/least-privilege.test.ts` and `tests/intelligence-grants.test.ts`: schema USAGE only; SELECT on the documented owned tables; narrowly listed INSERT/DELETE; UPDATE(state) on captures, UPDATE(is_current,review_state) on memories, the documented job lifecycle/version columns, and status/usage/cost columns on model_usage. No runtime schema CREATE or source/correction/audit content updates are required. These disposable NOLOGIN-role tests do not prove live login roles lack inherited, PUBLIC, ownership or administrator privileges; inspect effective privileges in the real database. Separate API/processor roles may narrow permissions further but are not a delivered policy.

## Operator decisions to fill before admission

- Named consenting participant / operator / security reviewer / budget owner / stop contact: **UNSET**.
- Selected private account, origin, Access identity and database: **UNSET**. Runner: **SELECTED 2026-11-22** (D016): worker CLI on a Hostinger VPS; VPS host, OpenAI project and spend limit values still **UNSET**.
- Provider/models/dimensions: **SELECTED 2026-11-22** (D016): OpenAI, `gpt-6.2-astra` (temporary) at medium effort, `text-embedding-3-small` at 1536. Approved privacy terms/settings (no-training/retention) and provider deletion route: **UNSET**.
- Prices, daily token/cost limits, provider hard cap, run/corpus size and immediate stop criteria: **UNSET**.
- Backup retention: **SELECTED** by the owner: 2026-11-16 Neon Free 6-hour history window, extended 2026-11-22 (D016) with nightly VPS dumps kept 30 days (see `docs/DATA_LIFECYCLE.md`). Recovery point/time targets, deletion-record custody and the live restore test location: **UNSET**. A partial live restore drill ran 2026-11-16 (branch from a past point in time plus manual tombstone reconcile; `tests/evidence/deploy/restore-drill.txt`); the checklist row stays open because a live dump and a full live restore of one were not exercised.
- Live baseline and subsequently approved quality/citation/relevance/latency/cost thresholds: **UNSET**.
- Earlier reference JPEGs and metallic M vectors are retained in the [historical register](design-reference/README.md). Sage & Clay asset validation, visual sign-off and physical-device acceptance remain open.

Do not substitute suggested budgets, retention periods or privacy approval for these decisions.

## Controlled launch order (requires later explicit deployment approval)

1. Retain final-commit local verification and independent security/lifecycle/source-attribution review. Resolve visual acceptance separately and retain its disposition. Existing receipts are under `tests/evidence/canonical-ui/`; no fresh tests were run for this inventory because shared database verification was in progress.
2. Name owners and fill the decisions above. Approve the synthetic corpus and provider disclosure; no personal or connected-source data is allowed in this stage. Keep `MEMORY_MODE=disabled` until provider/spending gates pass.
3. Under explicit later infrastructure/deployment authorization, configure private database, effective runtime grants, backup/restore reconciliation, Access, routes, Hyperdrive cache-off, bindings and secrets. Validate private disabled-mode identity, origin, headers, capture/reload/retry/export/delete and denial paths first. No scheduler is necessary if the approved existing CLI is selected.
4. Validate configuration presence for both API and chosen processor, matching models/versions, owner and caps. Enable remote mode only for the approved bounded synthetic run; process at most the existing two-job batch per tick. Verify provider compatibility, source attribution, owner isolation, timeout/quota failures, pending/running deletion, restart/lease recovery and usage reconciliation. Stop provider work on a breached cap, privacy anomaly, unexpected disclosure or source-attribution failure; retain only sanitized evidence.
5. Keep a no-go until all applicable blocked/partial rows have named pass artifacts. Review synthetic baseline and agree numeric gates. Only after separate informed consent and explicit approval admit real personal captures; then conduct the PRD's 100-capture longitudinal pilot. Do not claim that synthetic or fixture runs complete that pilot.
6. Wider/production launch remains separately gated. This document authorizes no merge, deployment, production enablement or expansion of unavailable capabilities.

Canonical references: [PRD](PRD.md), [architecture](ARCHITECTURE.md), [Cloudflare operations](../infra/cloudflare/README.md), [intelligence](MEMORY_INTELLIGENCE.md), [lifecycle](DATA_LIFECYCLE.md), [canonical UI](MONOLITH_UI_CANONICAL.md), and [retained local receipts](../tests/evidence/canonical-ui/README.md).

## Fresh acceptance evidence

The pre-PR #6 merge continuation retained 105 automated tests/builds and 74 desktop/mobile browser checks; those receipts are historical. The final main integration passed 127 automated tests/builds and 78 browser cases (including explicitly split canonical runs), preserving prior assertions. It reruns the actual fixture intelligence/retrieval journey, the five-source disabled-provider HTTP journey, correction/deletion/export and PostgreSQL restarts. The actual production bundle/Pages-header smoke remains a local renderer test with explicit API stubs. Source-backed and 120/200 renderer-mock timings are separately scoped; adverse software frame intervals are reported, not called physical-device FPS. See [current receipts and independent review](../tests/evidence/merge-acceptance/README.md). Provider, device, aesthetic product approval and operational gates remain open. The owner separately authorized engineering merge continuation; no deployment or production processing follows from that authorization.

## Subsequent main integration

Main advanced to `e015e87f38e2548c3d946b62733ebe9ca9e081a3` (PR #6) before the authorized UI merge. The integration preserves carried owner-review provenance, adds capture-local monotonic review ordering for a reproduced concurrency defect, and introduces migration 007 after main's migration 006. Before any later deployment, explicitly stop all older API/worker/CLI writers, apply the reviewed migrations through the existing migrator, start matching current binaries and rerun synthetic review/reprocess/retry/export/delete checks. Old writers intentionally fail the NOT NULL order constraint rather than silently lose ordering. No production database was migrated here. Current integration receipts/review are in [main-integration](../tests/evidence/main-integration/README.md); earlier 105/74 receipts above are historical to the pre-PR #6 runtime.

Final local HTTP/retrieval/restart and built-bundle checks also passed on the integrated runtime. Current receipts and independent review: [main-integration](../tests/evidence/main-integration/README.md). These close local engineering checks, not real-provider, physical-device, aesthetic or live operational gates.

## Owner-only alpha: go/no-go (added 2026-11-22; D016)

Scope (owner decision): **owner only** — one person, real use over time, the PRD's 100-capture pilot. Multi-user stays out
of scope under D012. Write capture only: See (image) and Speak (audio) are deliberately unavailable. **Status: NO-GO until
the "Owner actions" below have named pass artifacts.** This section sorts the rows above by who can close them; it
adds no policy and ticks nothing.

### Engineering state (merged to `main` on 2026-11-22, merge commit `d013448`; receipts in `tests/evidence/alpha-candidate/`)

Integrates the earlier staging stack (live staging, hosted AI activation, budget on actual usage, source-read deadlines,
expired-session message, live evaluation harness) with PRs #36–#38 (model configuration, VPS processor, encrypted
backups and restore). Local verification: typecheck, 50 test files / 344 tests, builds and format pass; the restore drill
passes 33/33. Synthetic data, local PostgreSQL 16, no provider, no live database. **Nothing here is deployed**: merging to
`main` does not deploy (there are no GitHub Actions; deployment stays a manual, owner-approved step). Later changes since the
first receipts: truncated replies are recorded at actual usage, and `GET /api/intelligence/status` returns `processingVersion`
(346 tests / 50 files, `verify-second.txt`).

### Work still open in code (no live access needed)

1. **Runner cutover.** Staging runs the processor as a Cloudflare cron Worker (every 5 minutes). D016 makes the VPS CLI the
   runner. Job leases make an overlap safe (each job is claimed once; at most two run per owner), but it defeats the idle
   interval and doubles database wake-ups, so cut over cleanly: (a) stop the cron trigger on the processor Worker (a
   deployment, needs approval), then (b) start the VPS. Also check Neon usage: a query every 5 minutes keeps a Free compute awake
   (suspend is after 5 idle minutes), the same CU-hour problem the VPS idle interval avoids.
2. **Live quality was measured at effort `low`.** The retained evaluation (20 memories, 24 questions, about USD 0.32) ran
   with the old fixed `low` effort. The target configuration is `medium`, which changes extraction output (so it is in the
   processing version). Re-run the evaluation harness at `medium` before relying on those results.
3. ~~Truncated responses and usage.~~ **Done:** a reply cut off by the output cap is recorded at its actual billed usage
   (not as an unknown failure that keeps its worst-case reservation); `tests/processing-model.test.ts`.
4. **Timeouts at medium effort are unmeasured** (30 s provider timeout, 35 s processing bound, 90 s lease); judge by the first
   live run's `model_timeout` count and change the three together, never one.
5. **Version agreement.** The API Worker and the processor must carry identical extraction model, embedding model,
   dimensions and `MODEL_REASONING_EFFORT` (`infra/vps/README.md`); deploy them together. **Check on day one:**
   `GET /api/intelligence/status` now returns `processingVersion` (what the API stamps); it must equal `version` in the
   processor's `memory_worker_started` line. Before this, a mismatch only showed as stuck jobs.

### Owner actions (live; nothing below can be done or verified from the repository)

| # | Action | Pass artifact |
| --- | --- | --- |
| 1 | Approve and deploy the integrated release to staging (API Worker, Pages, processor cutover) | Receipt with exact SHA and served-manifest match |
| 2 | Hostinger VPS: set up per `infra/vps/README.md`; processor role created with SQL (not a console role: `neon_superuser` membership is admin) | `docker compose ps`, `memory_worker_started` line, `pg_has_role(...)` = false |
| 3 | Backups: backup role (`backup-role.sql`), `PG_MAJOR` = the Neon project's version, age key kept off the VPS, first live dump | `backup_ok` line, dump listed, `unhealthy` not shown |
| 4 | Live restore into a new empty database ending `SAFE TO USE`, then check that a deleted synthetic capture stays deleted | Counts-only receipt in `tests/evidence/deploy/` |
| 5 | OpenAI: no-training/retention terms read and recorded; a spend control that really stops requests (a prepaid balance or key revocation; project budgets can be alerts only) | Dated note, no key material |
| 6 | First live run on the final configuration (one synthetic capture), then the re-run evaluation at `medium` | Latency, `model_timeout` count, actual cost |
| 7 | Access: whole-hostname policy, session expiry, foreign-subject denial; Cloudflare API Worker variables match the VPS | Redacted settings list, denial test result |
| 8 | Physical iPhone/desktop use, visual acceptance, performance (Explore) | Owner sign-off and device receipt |
| 9 | Personal-data admission: decide when real captures begin; start the 100-capture pilot with daily checks (below) | Written start date and stop contact |

### Alpha daily routine and stop criteria (owner-only)

Daily (two minutes): `docker compose ps` (processor running, `backup` healthy), a glance at the Neon usage page and the
provider spend page, and one recall question about yesterday's capture that should cite it. Weekly: a keyword search
for a deleted synthetic capture (must not appear), and a dump listing (30 days of files, none older).

**Stop and pause the processor** (`docker compose stop`; runbook "Emergency pause") on any of: a citation that points at
the wrong or a missing source, an answer asserting something the sources do not say, a deleted capture reachable by search
or recall, provider spend above plan, `backup` unhealthy for more than a day, or any sign of private text in a log.

### Housekeeping after the merge (2026-11-22)

- The earlier draft PRs #27-#35 (the staging stack) and the closed PRs #36-#38 are fully contained in `main`; the remaining drafts
  can be closed by the owner. Branches are kept until then.
- Decision numbering: D015 is the 2026-11-17 Gate 1 backup decision (Windows PC, 14 days; superseded for alpha, code kept in
  `infra/backup/`, unscheduled); D016 is the 2026-11-22 hosting, provider, VPS and backup decision.
- The retained staging receipts contain Cloudflare resource identifiers (Hyperdrive/binding IDs). They are not credentials, but
  review them before ever making the repository public.
- Next, in order: owner actions 1-3 in the table above (deploy approval, VPS, backup role and key), after checking the Neon usage
  page for compute-hours burned by the 5-minute staging cron.

## Alpha completion audit (2026-12-16)

**Status: engineering GO, private alpha NO-GO.** Receipts: `tests/evidence/alpha-completion/`. Go-live order,
rollback and live state: `docs/HANDOFF_LOCAL_BUILDER.md`. **Update 2026-12-17:** go-live stages 1–8 ran on staging; the
[receipt](../tests/evidence/deploy/staging-go-live-2026-12-17.md) covers the go-live; rows 1–6 below were updated from it and from the 2026-12-18 observation record.

| # | Owner action | State (updated 2026-12-18 from the go-live receipt and the observation record) |
| --- | --- | --- |
| 1 | Deploy the integrated release | Done 2026-12-17 (UTC) at `946935449a55c85e182f28bfa13debc1fff4a703` (receipt stages 1, 4, 5: cron removed, VPS release matches the commit, 64 of 64 served assets match the build). Deployments labelled `82cce82` (PR #49) were made later the same day without a receipt; observed read-only on 2026-12-18, content not verified ([record](../tests/evidence/deploy/staging-redeploy-82cce82-observed-2026-12-18.md)). |
| 2 | VPS processor | Done 2026-12-17 (receipt stages 3, 4, 7): grants verified, release staged and settings verified, first live run `processed:1`. Both containers run from the `82cce82` release since 2026-12-17 (observed 2026-12-18). |
| 3 | Backups | Done 2026-12-17 (receipt stage 2): `backup_ok`, encrypted, checksum matched; nightly service healthy. |
| 4 | Live restore drill | Done 2026-12-17 (receipt stage 2): `SAFE TO USE` in a new empty Neon project. Live held 0 captures, so restoring a real note was not exercised. |
| 5 | OpenAI key, terms + real hard stop | Partly done 2026-12-17 (receipt stage 6): both models answered on the new key. Prepaid balance with auto-recharge off is owner-confirmed, not independently checked. **Open:** OpenAI no-training/retention terms not yet recorded (dated note); `MODEL_TOTAL_COST_MICROUSD=100000000` on the API Worker not shown equal to the VPS (checked under action 7). |
| 6 | First live run + `medium` evaluation | Run 2026-12-17 (receipt stages 7, 8): 0 `model_timeout` in 21 notes; 3 of 24 evaluation questions wrongly abstained. Fix merged as PR #49; a deployment labelled `82cce82` is live (content not verified); re-run live on 2026-12-19 from the VPS release: 0 wrong abstentions, 0 `model_timeout` in 20 notes ([receipt](../tests/evidence/deploy/medium-evaluation-rerun-2026-12-19.md)). |
| 7 | Access/denial + settings agreement | Open. |
| 8 | Physical iPhone + Explore sign-off | Open. iPhone 15 emulation in Chromium passes 39/39; that is not Safari or a device. |
| 9 | Personal-data admission | Open. Owner names the start date; stop contact is the owner. |

**Note 2026-12-19:** PR #49 (merge `82cce82`, change `9192b3e`) fixes the three wrong abstentions (Q11, Q14, Q19; Q04
partial) in recall. The live `medium` re-run on 2026-12-19 confirmed it from the VPS release: all four answer from their
expected sources. Of 24 questions, only Q23 lacks an expected source (M03). The original independent tally
accounts for 23 grades. The receipt reconciles the full set of outcomes separately. Deployments labelled
`82cce82` were found on 2026-12-18 (made 2026-12-17, no receipt from the time); their content is still not verified,
and the re-run did not go through the deployed API Worker. Names typed entirely in lowercase are not shortened.

**Known limitations to tell the owner before the pilot.** (1) Compound questions can abstain: "what did we
decide X should become, what interface should we keep, and why?" returns "insufficient evidence" even when
each part is answerable alone. Ask one thing at a time. **Accepted by the owner for the alpha (2026-12-16);
revisit after the pilot's first week.** Abstention is PRD-permitted; the rule is from the
2026-11-17 live grounding repairs and was not retuned. (2) Write only: See/Speak are unavailable. (3) A new
capture is processed within seconds only with `PROCESSOR_IDLE_POLL_SECONDS=15`; with 1200 it can wait about
20 minutes. (4) Deleted memories persist in encrypted VPS dumps for up to 30 days (D016). (5) A Neon instant restore to a
past moment brings back captures deleted after it, and no tool re-applies those deletions; it is a manual
procedure (VPS runbook, "Backups"). Prefer it only for damage noticed at once.

**Closed in the continuation (2026-12-16):** the PRD P0 item 7 gap. Connections can now be confirmed, rejected
and reopened from a capture's "Connected memories" list; rejected ones leave recall and Explore. Verified with
synthetic data only (API test with two mutation checks, browser test on desktop and mobile emulation).

**Expected monthly cost (owner-only alpha; estimates, not invoices).**

| Item | Estimate | Basis |
| --- | --- | --- |
| Neon | About USD 5–7 with the processor polling every 1200 s; about USD 19–20 if the compute never sleeps (15 s polling, or the old 5-minute cron left scheduled). Observed 2026-12-18: the worker log reports 1200 s and the cron was removed at go-live | The org is on Launch (API, 2026-12-16), billed by use. Measured: 15.1 CU-hours in the 2.5 days after the plan change, which is the 0.25 CU compute awake the whole time. The per-CU-hour price (about USD 0.106 assumed) must be read on the Neon billing page. Storage is ~58 MiB, a few cents. |
| OpenAI | USD 2–5 at 5–10 short captures/day; longer notes cost more | Measured live at `medium` on 2026-12-17 (USD 0.0139 on the 2026-12-19 re-run): average **USD 0.0147 per short note** (20 synthetic notes, range 0.0081–0.0212; the first live note was 0.0128), about 4.5x the USD 0.0033 measured at `low`. Reported tokens at configured prices, not an invoice. |
| Hostinger VPS | USD 0 incremental | Already paid; shared with n8n (D019). |
| Cloudflare Workers/Pages/Access | USD 0 incremental | Single owner within free allowances; the plan was not inspected. |
| **Total** | **about USD 7–25 / month** | Neon polling interval decides most of the spread. Model spend is bounded by the OpenAI prepaid balance and the USD 100 lifetime cap (`MODEL_TOTAL_COST_MICROUSD`). |

### Owner pilot (100 real captures)

**Entry:** the remaining steps in the handoff pass (the open `82cce82` deployment gates, owner actions 7 and 8), then the owner writes a start date here. **Daily (2 minutes):**
capture naturally (target 3–10 a day, about 3–4 weeks to 100), plus the existing daily routine above.
**Weekly review (15 minutes), logged privately, never in this repository:** ask 10 recall questions whose
answers you know are in your captures, and score each:

| Metric | How it is measured | Proposed threshold (owner confirms after week 1 baseline; PRD 9) |
| --- | --- | --- |
| Grounded answer accuracy | Answer says only what the cited sources say | ≥ 90% of answered questions |
| Citation validity | Every citation opens the right original | 100%; any miss is a stop condition |
| Retrieval recall | The capture you had in mind is among the evidence | ≥ 80% |
| Correct abstention | "Insufficient evidence" only when it really is missing | Track; no threshold until baseline |
| Connection usefulness | Weekly: on 5 captures, confirm or reject each connection shown; count confirmed / rejected | ≥ 50% confirmed; any connection asserted without a defensible reason is logged |
| Processing latency | Capture → interpretation ready | p95 ≤ 2 min with 15 s polling |
| Cost | OpenAI usage page and Neon usage page | Within the monthly plan above |
| Trust | 1–5 weekly self-rating: "I'd rely on it" | Trend, no threshold |

**Stop and pause the processor** on any condition in "Alpha daily routine and stop criteria" above, plus: two
weekly reviews in a row below a confirmed threshold, a processing failure rate above 10% in a week, or any
cross-owner or deleted-content exposure. **Exit at 100 captures:** fill the table with actuals, decide
keep/adjust/stop, and record numeric launch thresholds as a decision (PRD 9).
