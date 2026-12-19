# Cloudflare boundary — private staging deployed

## Hosted AI staging activation (2026-11-17)

The owner authorized the reviewed candidate plus a hosted cumulative-budget
safeguard, disposable staging AI and live acceptance under the same USD 20 total.
Keep production and merge untouched. Prior USD 0.316587 evaluation usage remains
in this staging database and counts toward that authorization.

(Alpha, owner choice 2026-12-16: the lifetime cap is the maximum, `MODEL_TOTAL_COST_MICROUSD=100000000`,
on both the API Worker and the VPS processor; `infra/vps/README.md`. The USD 20 below records the staging run.)

Set MODEL_TOTAL_COST_MICROUSD=20000000 on **both** API and scheduled processor,
with identical pinned models and nonzero prices. The optional guard uses all
model_usage owners and dates, validated completed costs and conservative full
pending/failed reservations. A global lock and READ COMMITTED transaction reserve
before provider work. Hyperdrive query caching must remain disabled. Never reset
the ledger through user deletion, TRUNCATE, database replacement or old restore.
This is a Monolith-call cap, not a provider-account or unrelated-key-usage cap.

Deploy matching clean source SHAs to both Workers and the staging Pages project,
initially disabled. Verify source maps, bindings, budget and revision metadata.
Install only an owner-confirmed replacement credential using secret stdin;
never output secret files, whole bindings or environment objects. A redaction
failure during this activation requires credential replacement before any call.
Enable remote mode only after the replacement, independent review and final
checks. GitHub import stays unapproved. On partial failure or rollback, disable
remote processing before selecting any older code; preserve the usage ledger.

The live HTTP harness is hosted-ai-acceptance.ts (the disabled-mode harness below
is unchanged). It takes the normal cloudflared owner token in process-only
MONOLITH_ACCESS_JWT, sends the documented Cf-Access-Token edge header, and checks
the exact release. It creates only its synthetic source, observes scheduled
processing/correction/reprocess, validates provenance and exports, and removes
its own source. Its overall wait is bounded at 20 minutes for three five-minute
cron cycles. Authentication dialogs are completed manually by the owner.
See [Cloudflare CLI authentication](https://developers.cloudflare.com/cloudflare-one/tutorials/cli/).

New receipts belong in tests/evidence/hosted-ai-activation; earlier receipts stay
unchanged. Browser acceptance is a separate real-UI check, not implied by HTTP
or fixture success. Any intentional expired-lease fault must be labeled simulated,
restricted to the exact synthetic job and followed by observed real cron recovery.

## Disposable activation (2026-11-16)

The owner separately authorized a disposable staging update. Its exact execution
and readiness outcome are recorded in `tests/evidence/staging-activation/`.
Use the new empty `monolith_activation_staging` database, distinct restricted
API/processor roles and cache-disabled, verify-full Hyperdrive bindings. Do not
copy the older database. Local private deploy configurations are ignored.

Release both binaries from the same clean Git commit. Set `RELEASE_SHA` to the
full commit SHA on both. Authenticated API responses expose
`X-Monolith-Revision`; invalid/missing values are omitted. Retain uploaded artifact
hashes and Cloudflare version metadata as supporting provenance, not just a
self-reported header. The web artifact may include an ignored-build-output
`release.json` carrying the same commit and asset hashes, protected by Access.

The scheduled-only processor has no HTTP route. It reports content-free batch
outcomes, throws stable errors for platform-visible failures, and closes its pool.
With `MEMORY_MODE=disabled`, it creates no DB pool and performs no provider calls.
An installed cron in this mode proves scheduled invocation only; it does not
prove extraction or live AI quality. Keep both API and processor disabled until
provider calls are explicitly authorized. GitHub imports remain separately gated.

`infra/cloudflare/staging-acceptance.ts` exercises the authenticated disabled-mode
HTTP lifecycle using only its own synthetic capture. Supply the owner Access JWT
through process-only `MONOLITH_ACCESS_TOKEN`, exact
`MONOLITH_STAGING_ORIGIN=https://monolith.sabrathena.com`, and optional
`MONOLITH_ACCEPTANCE_RECEIPT`. The runner verifies disabled mode before mutation,
rejects redirects, retries ambiguous creates with the same key for cleanup, and
retains only status/check/timing metadata. Never print the JWT, owner data or full
exports. Browser acceptance is a separate check.

Logical backup restoration on isolated Neon scratch has been rehearsed with
processed fixture sources. A Neon dump can contain vendor column storage metadata
that ordinary PostgreSQL rejects (`pg_attver`); restore to compatible Neon scratch
rather than silently stripping schema metadata. Preserve tombstones and pending
object-deletion tasks securely before any planned restore; reconcile before
application access. Six-hour history and no independent deletion journal still
prevent treating this as durable storage for important memories. No paid retention
or production rollback is authorized by this activation.

Rollback is a deliberate staging operation: retain the previous API version,
Pages deployment and original Hyperdrive binding IDs. Stop the new cron before
changing processing versions. Never replace/roll back schema in place; restore
and reconcile on isolated scratch, verify it, then explicitly select the binding.
Do not blindly restore an old remote-enabled configuration while provider calls
are unauthorized. Legacy staging data remains in its original database.

## Historical deployment baseline

The repository builds the API as a Worker and web as a Pages static bundle.
Private synthetic staging is deployed at https://monolith.sabrathena.com with
processing disabled. Resource bindings and the owner subject stay in ignored
local deployment configuration; credentials are not committed. Local verification
does not require a Cloudflare account. Current results, resource/version IDs and
remaining real-data gates: [deployment receipts](../../tests/evidence/deploy/README.md).

Before any production use, an operator must:

1. Provision PostgreSQL with pgvector, TLS and encryption at rest. Run migrations
   with an administrative role; keep runtime credentials private to the API.
   Use a separate role with USAGE on the public schema only — no CREATE or other
   schema permissions — and these exact table grants:
   SELECT on users, captures, audit_events, corrections, capture_tombstones,
   object_deletion_tasks, artifacts, processing_jobs, memories, memory_embeddings,
   memory_relationships, memory_reviews and model_usage; INSERT on
   users, captures, audit_events, corrections, capture_tombstones and
   object_deletion_tasks; DELETE on captures; UPDATE **only the state column**
   on captures. PostgreSQL requires an UPDATE column privilege for SELECT FOR
   UPDATE row locks; original columns receive no UPDATE grant. Export needs
   SELECT even on presently empty scaffold tables. The restricted-role test
   verifies this lifecycle without superuser permissions. No API role receives
   UPDATE on originals/corrections/audits or DELETE on tombstones/audits. These read grants also cover graph/source/export requests while processing is
   disabled. Grant processing write permissions only for the explicitly enabled
   rollout described below.
   Configure backups: Neon's history window plus nightly dumps from the VPS (`infra/vps/`, D016),
   with a tested restore and deletion reconciliation (`infra/vps/restore.ts`).
2. Create a Hyperdrive configuration with **query caching disabled** and bind it
   as `HYPERDRIVE` in `apps/api/wrangler.jsonc` using its real configuration ID.
   Query caching must be off for read-after-write durability and private reads.
3. Configure one private Cloudflare Access self-hosted application over the whole
   application hostname, including `/api/*`. Allow only the consenting user through
   an identity provider/one-time PIN. Set Worker vars `APP_ORIGIN` (exact HTTPS
   origin), `ACCESS_ISSUER` (team URL), `ACCESS_AUDIENCE` (application audience),
   and `ACCESS_SUBJECT` (allowlisted immutable Access subject). Verify these against
   real signed identity before use. Missing/mismatched identity fails closed.
4. Keep the native `CAPTURE_LIMITER` binding (30 writes/minute/subject/edge), choosing
   an account-unique namespace ID if `1001` is already used. It is not a global
   quota. Restrict admission at Access and apply additional edge abuse controls
   as needed. No extra rate-limiting service is required.
5. Route the Worker on the same hostname at `/api/*`, and serve `apps/web/dist`
   from Pages for other paths. Prevent bypass through alternative hostnames and
   previews; disable the API's default workers.dev route or protect it with the
   same identity policy. Do not expose local development servers or auth mode.
6. Check the Pages `_headers` security policy, HTTPS, absence of token/content
   logging, browser sign-in/session expiry, owner isolation, capture/reload,
   duplicate retry, database recovery and desktop/mobile behavior on the live
   configured origin. These checks are **not yet performed**.
   The CSP (`script-src 'self'`, `connect-src 'self'`) blocks scripts and requests Cloudflare
   can inject, so keep Web Analytics auto-injection, Rocket Loader, Zaraz, Email
   Obfuscation and Bot Fight Mode JavaScript detections **off** for the Pages hostname.
   `npm run test:browser:csp` checks the policy against a local Pages emulation only; fetch
   the headers from the live origin after the first deploy and confirm the app still loads.

The Worker pins production Access mode regardless of environment variables.
Build with `npm run build`; its Worker command uses `--dry-run` and never deploys.
Deployment requires explicit user approval. R2, Queues and processing workers are
not provisioned. Before a real-data pilot, verify deletion/export on the live origin and choose and verify backup retention
and deletion reconciliation before restoring backups. See docs/DATA_LIFECYCLE.md.
R2 object cleanup still requires a verified consumer before enabling uploads.


## Memory processing rollout (not provisioned)

Apply pending migrations through 013 with workers stopped, then run matching API and worker
code. Configure MEMORY_MODE=remote only after choosing and live-testing an
approved model endpoint, explicit models/dimensions/prices/timeouts and owner
budgets. Use secret MODEL_API_KEY, never a key in a URL. Fixture mode is rejected
by both production entries. PROCESSOR_OWNER_ID must be the intended verified
subject; a worker never scans other owners' queues.

The scheduled worker needs its own Hyperdrive binding (query caching disabled),
explicit scheduling frequency and runtime CPU/memory/connection limits. No cron or
resource is automatically created. Validate provider latency and lease recovery
under those limits before real data. The chosen runner is the worker CLI in a container on
a VPS (D016; compose file and runbook in `infra/vps/`), using the restricted processor role
and the grants below. The Cloudflare scheduled entry stays in the code but unscheduled: it is
bundled/dry-run only, not live-verified, and must not be scheduled alongside the VPS.

For an initial combined private runtime role, extend the original table grants:
SELECT on memory_embeddings, memory_relationships, memory_reviews and model_usage;
INSERT on processing_jobs, memories, memory_embeddings, memory_relationships,
memory_reviews and model_usage; DELETE on memory_relationships for reconciliation;
UPDATE only is_current/review_state on memories; UPDATE only status on memory_relationships
(the owner's accept/reject of a suggested connection); UPDATE only processor_version (approved upgrade adoption), status, attempts,
lease_token, lease_expires_at, available_at, error_code and finished_at on jobs;
UPDATE only status/input_tokens/output_tokens/embedding_tokens/cost_microusd on
model_usage. Retain UPDATE(state) on captures and no original/correction/audit
content update grants. The processor reads `note_revisions` and
`current_note_organization` for extraction and catch-up. It also reads GitHub
connections, repositories, documents, versions and observations for shared source
eligibility and reconciliation. It inserts and updates generated organization and grounded relationship
fields. The API role uses notebook grants to append relationship review events. A separate API role can use `notebook-grants.sql` for revision and owner
override writes, and `github-grants.sql` for approved GitHub import writes.
`infra/cloudflare/processing-grants.sql` applies exactly this delta to an existing runtime role and verifies the
effective privileges (including forbidden ones) in one transaction:
`psql "$ADMIN_DATABASE_URL" -v app_role=<role> -f infra/cloudflare/processing-grants.sql`;
without psql (e.g. Windows) use `node infra/cloudflare/apply-processing-grants.mjs <role>` with `ADMIN_DATABASE_URL` set.
For staging, `node --import tsx infra/cloudflare/enable-processing.ts` does it in one step: it prompts (hidden) for the admin
connection string, forces the `monolith_staging` database, applies pending migrations, then runs the grants check.
The restricted intelligence-role integration test runs the actual staging helper on a disposable database. Runtime
roles have no schema permissions and browsers never receive database credentials.

Choose provider-side spend/no-training/retention controls as well as application
reservations. App budgets use configured prices and are not a guarantee about a
provider's invoice. Do not confuse fixture retrieval metrics with live quality.
Backups have two layers (owner decisions 2026-11-16 and 2026-11-22; see DATA_LIFECYCLE.md):
Neon's history window (6 hours on the Free plan) and nightly encrypted `pg_dump` files from the
VPS, kept 30 days (`infra/vps/README.md`). A deleted memory remains in the dumps for up to 30
days. A tested live restore, restoration/deletion reconciliation and the
8 MiB/100,000-record export boundary remain production gates. See
MEMORY_INTELLIGENCE.md, RETRIEVAL_EVALUATION.md and DATA_LIFECYCLE.md.

---

# Deployment runbook (private single-owner pilot)

Ordered steps with a gate after each. Private synthetic staging execution is
recorded under `tests/evidence/deploy/`; this does not approve real personal data.
The live dump and the restore/deletion-reconciliation drill against real infrastructure remain open.
Each gate needs its own evidence under `tests/evidence/deploy/`
(text output, no real memories, no screenshots of private content). Never deploy,
merge or run a destructive command without explicit owner approval (AGENTS.md).
Use a **staging** copy first: separate Postgres database, Worker names, Access
application and hostname, loaded only with synthetic data.

## 0. Preconditions (local, before any account change)

1. `npm ci && npm run db:up && npm run db:migrate && npm run verify` on a machine
   with Docker. Keep the output. The database-backed tests must actually run
   (not skip); a run without Postgres proves nothing about isolation or deletion.
2. `npm run test:retrieval`, `npm run test:browser`, `npm run test:browser:csp`,
   `npm run format:check`, `npm audit --omit=dev`.
   Gate: all pass; outputs saved.

## 1. Database

1. Create Postgres with pgvector, enforced TLS, encryption at rest and
   point-in-time recovery, in a region near the Worker.
2. Run migrations 001-007 as an **admin role**, with workers stopped
   (`npm run db:migrate` with `DATABASE_URL` set for that run only).
3. Create the **runtime role** with exactly the grants listed above (usage on the
   public schema only; no CREATE; column-level UPDATE only where listed). Keep the
   admin credential off the Workers.
4. Backup retention: Neon history (6 hours on Free) plus 30 days of nightly dumps
   (DATA_LIFECYCLE.md, D016). Create the read-only backup role with
   `infra/vps/backup-role.sql` (never in the Neon console, which adds `neon_superuser`).
   Gate: the restricted-role test passes against this database
   (`TEST_DATABASE_URL` must end in `_test`; use a scratch database, never the
   live one), and a manual attempt by the runtime role to UPDATE a capture's
   `original_text` is refused.

## 2. Identity

1. Create one Cloudflare Access self-hosted application over the **whole**
   hostname (including `/api/*`). Policy: only you, via passkey or one-time PIN,
   short session.
2. Record issuer (team URL), application audience and your immutable subject.
   Gate: a request without a valid token is rejected; a token for another
   subject returns 401 (the auth tests cover this locally; repeat on the live
   origin).

## 3. Hyperdrive

Create two Hyperdrive configs (API, processor) pointing at the runtime role,
**query caching disabled**. Bind each as `HYPERDRIVE` in the matching
`wrangler.jsonc` using the real configuration ID (do not commit account IDs if
they are private to you; keep local overrides uncommitted).
Gate: write a capture then read it back immediately (read-after-write).

## 4. Secrets and vars

- Vars on the API Worker: `APP_ORIGIN` (exact HTTPS origin), `ACCESS_ISSUER`,
  `ACCESS_AUDIENCE`, `ACCESS_SUBJECT`.
- Secrets via `wrangler secret put` only (never files, URLs or the repo):
  `MODEL_API_KEY` if and only if remote processing is being enabled.
- Leave `MEMORY_MODE` unset for the first deploy: capture, keyword search,
  correction, delete and export work with no provider calls.

## 5. Deploy order

1. API Worker: `npm run build -w @monolith/api` (dry-run bundle), then
   `npx wrangler deploy` from `apps/api` after owner approval. Keep `workers_dev`
   and preview URLs off (already set in `wrangler.jsonc`).
2. Web: `npm run build -w @monolith/web`, then publish `apps/web/dist` to
   Cloudflare Pages on the same hostname. `_headers` ships CSP, HSTS and no-store.
3. Route the Worker at `/api/*` on that hostname.
   Gate (live origin): `curl -I` shows the CSP, HSTS, `Cache-Control: no-store`;
   the page loads with Cloudflare analytics/Rocket Loader/Zaraz off; the
   alternative `*.pages.dev` and `workers.dev` hostnames are blocked or behind
   the same Access policy.

## 6. Live acceptance (staging first, then production with one test capture)

1. Capture text; reload; confirm it persists. Resubmit the same draft; confirm no
   duplicate.
2. Correct the interpretation; confirm history and version conflict handling.
3. Export; confirm the file is complete (`"complete":true`) and contains no
   `owner_id`.
4. Delete; confirm it disappears from list, search, graph and a **new** export,
   and the receipt reports `backups: operator_retention`.
5. Second identity (staging only): confirm it cannot read the first's data.
6. Confirm logs contain no capture text, tokens or SQL.

## 7. Enabling processing (separate, later change)

Only after steps 1-6 pass. Choose a provider with a no-training/zero-retention
agreement you have actually read. Set the model vars and budgets from
`.env.example`, the processor Hyperdrive and `PROCESSOR_OWNER_ID`, apply the
processor grants, then add a cron trigger at a conservative frequency.
Gates: one synthetic capture processes end to end; the daily token/cost cap
rejects the next call when set artificially low; a stuck job becomes visible in
`/api/intelligence/status`. Measure real latency and cost on the 100-capture
pilot before trusting quality (fixture numbers are not live quality).

Staging currently runs the processor from an operator machine, not a cron:
`node --env-file=private/processor.env --import tsx apps/worker/src/cli.ts --once`
with `DATABASE_URL` (the processor role on the staging database, direct) and
`MODEL_API_KEY` set for that shell only. Each run prints
`{"processed":N,"failed":[...]}`: `processed` counts attempts, and `failed` lists
each failed attempt's generic code (plus provider HTTP status and operation for
`model_http_error`). `{"processed":0}` with work visibly waiting means the wrong
database, role or `PROCESSOR_OWNER_ID`; check `current_database()` before retrying.
A retryable failure still shows as `waiting` in `/api/intelligence/status`.

Helpers (all prompt for or read credentials at run time; none store them):
`enable-processing.ts` (migrate, apply and verify grants for a role),
`apply-processing-grants.mjs` (grants only, no psql), and
`pull-staging-config.mjs` (rebuild the git-ignored `private/api-staging.jsonc`
from the live API Worker's own vars and bindings so another machine can deploy;
read-only, refuses unknown binding types). Deploy with
`npx wrangler deploy --config private/api-staging.jsonc`; replace the model key
with `npx wrangler secret put MODEL_API_KEY --name <worker>`.

Provider requests use `redirect: "manual"` and reject any non-2xx: the Workers
runtime throws on `redirect: "error"`, which silently disabled semantic recall.

## 8. Backups and restore drill (do before real memories, then quarterly)

Two layers: Neon's history window and the VPS nightly dumps, 30 days (`infra/vps/README.md`, "Backups" and
"Restore"). The drill proves that a dump restores and that deletions made since it are re-applied:

1. Take a dump (`backup.sh --once` on the VPS, or wait for the nightly one) and copy it, with the age
   private key, to a trusted computer. Never keep the key on the VPS.
2. Create a **new, empty** database (a new Neon project is cleanest). Never restore over live.
3. Run `infra/vps/restore.ts restore ... --live-from-env` (or `--tombstone-file` from `export-tombstones`).
   It loads the dump in one transaction, then re-applies every recorded deletion by id **and** by
   `(owner_id, idempotency_key)` through the application delete path, restores pending object-deletion tasks,
   and verifies. A stale offline retry creates a new capture id under the deleted key, and the
   `captures_no_resurrection` trigger uses tombstones to refuse an old key, so deleting rows alone is not
   enough; the tool handles both.
4. Gate: it prints `SAFE TO USE` (exit 0), none of the deleted captures, memories or embeddings exist, every
   tombstone is present, and re-submitting a deleted key is rejected (`GET /api/submissions/:key` reports
   `deleted: true`). Save the output (counts only) in `tests/evidence/deploy/restore-drill.txt`.
   Rehearse first with `npm run test:restore-drill` (throwaway database; `tests/evidence/backup-restore/`).
   It is not a substitute for the live drill.

## 9. Operations

- Monitoring (content-free only): HTTP 5xx rate, `/api/intelligence/status` queue
  `waiting`/`failed`, oldest waiting age, model spend vs cap. Alert on stuck jobs.
- Releases: one change at a time; run migrations with workers stopped; deploy
  matching API and worker versions together (see MEMORY_INTELLIGENCE.md).
- Rollback: redeploy the previous Worker version with
  `npx wrangler rollback`; migrations are forward-only, so take a dump (`backup.sh --once`) before
  each migration and do not roll back schema without the restore drill steps.
- Rotate `MODEL_API_KEY` and database credentials on exposure or yearly.
- Single owner: a second user needs a new decision (D012) before access.
