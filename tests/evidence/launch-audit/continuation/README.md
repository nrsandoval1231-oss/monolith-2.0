# Live operation-first continuation — November 16, 2026

**CONDITIONAL GO — DISPOSABLE STAGING. Private personal-data pilot not accepted.**
This extends the parent audit with fresh operations evidence; it does not replace
historical failures or authorize a release.

Starting/fetched PR #27: `8f114da2e33fe94f687e7204153d1e050febd828` (draft).
Main unchanged at `d635c294ac48f613d543521f2a7a58e6cc4a8b3a`.

## Newly verified live state

- Application: https://monolith.sabrathena.com. Chrome reaches Access sign-in.
  The owner attempted sign-in; callback returned `invalid state`. A fresh flow
  was opened. No authenticated application acceptance is claimed yet.
- API version `76d495cd-1465-4cf6-9186-0ac994b1c234` serves 100% of traffic,
  deployed November 13. `MEMORY_MODE=remote`, OpenAI `/v1` endpoint,
  `gpt-6.1-sol`, `text-embedding-3-large`, 3072 dimensions, 30-second timeout.
  Secret presence is verified, not secret validity or provider compatibility.
- App daily reservations: 200,000 tokens / 5,000,000 micro-USD ($5). Configured
  rates are $2/$10 per million extraction input/output tokens and $0.13 per
  million embedding tokens. These are configuration, not actual charges.
- One Monolith Worker exists (API); schedules are empty. No scheduled processor
  or processor Worker is deployed. A private CLI runner's current configuration
  and credentials are unavailable; API/processor agreement remains unverified.
- API Hyperdrive caching is explicitly disabled. Same-origin `/api/*` route is
  present; default Worker hostname and previews are disabled. Logpush is false,
  no tail consumers; full observability/Access/database/provider logging remains
  unverified. Zone Access policy inspection returned 403; account-level empty
  inventory is not proof of policy absence.
- Neon Console read-only transaction confirms staging migrations 001–008 only.
  Current repository migrations 009–010 are not applied. Both named runtime LOGIN
  roles lack superuser/create-role/create-database/bypass-RLS, schema CREATE,
  original-text UPDATE and tombstone DELETE privileges; capture DELETE is granted.
  These selected checks are not a complete privileges audit. Old preflight-owner
  role was not returned. No credential rotation was performed or inferred.
- Database timezone is GMT. `pg_stat_ssl` reports false for the console SQL proxy
  backend; this does not establish direct API/processor TLS settings. Direct
  runtime certificate validation and encryption/access terms remain unverified.
- Recovery console shows six-hour history, no snapshots and no snapshot schedule.
  No scratch restore or live-data mutation was performed. The historical partial
  restore drill and missing independent deletion journal remain material limits.

## Source mapping and release delta

Downloaded the existing API's script/source map read-only into ignored local
storage. The multipart download hash is retained in `deployment-details.json`;
its boundary can change, so it is not a canonical executable-only digest. All 21
first-party sources in the map match normalized LF Git blobs at four historical
commits, including processing PR #17 (`9dc268f…`) and latest matching
`dd28f4de5432482f0cf98f339229c7cea6c08090`. A matching source subset does not identify
one source SHA or certify dependency/build inputs. API uses `extract-v4` and has
no GitHub adapter routes. Current repository uses `extract-v5` with compatibility
rules and later recall/adapter fixes. Those fixes cannot be called deployed.

Pages canonical deployment remains `050931bd-1981-4447-b412-104cc6bc9ff7`.
Metadata names `21507f781b5676a7642184c28e38c56ad5f0d594` **with commit_dirty=true**.
Exact deployed source SHA therefore remains unknown; no redeploy was used merely
to establish provenance. Any approved update must coordinate schema 009–010,
reviewed GitHub grants, matching API/processor versions and selected disabled-mode
acceptance configuration. GitHub imports must remain gated on privacy/recovery.

## Fresh local verification and review

- `npm run verify`: exit 0; 221 tests across 33 files, typecheck, web production
  build and two Worker dry-run builds. Dedicated disposable local pgvector DB;
  unrelated existing databases/containers were not reused or restarted.
- Standalone intelligence fixture acceptance: final exit 0, including exact
  citations, direction/interface expectations, deletion/reprocessing/isolation,
  export and PostgreSQL restart. Historical acceptance JSON restored byte-for-byte;
  this run's synthetic JSON is retained here.
- Failed attempt retained: Docker's dynamic host port changed after the harness
  restarted the DB; subsequent connections to the old port were refused. Fixed
  the ignored Compose configuration to an inspected free fixed port and reran;
  no source assertion changed. An earlier Compose startup also encountered an
  occupied candidate port; no listener or unrelated container was modified.
- Independent `gpt-6-astra` high-reasoning review found no material issue in PR #27.
  Scope and limitations: `independent-review.md`. No browser suite or live-provider
  evaluation was rerun in these receipts. Prior browser results remain historical.

## Provider/account and remaining decisions

Official [OpenAI pricing](https://developers.openai.com/api/docs/pricing) checked
November 16 matches configured standard Sol extraction rates. Official
[data controls](https://developers.openai.com/api/docs/guides/your-data) say API
data is not used for training by default, with default abuse-monitoring retention
up to 30 days for chat completions/embeddings. Account opt-ins, Zero Data Retention
eligibility/settings and provider-side spending limits were not inspected. Public
terms do not establish this account's controls or satisfy the runbook's approval
gate. No provider calls were made; all 20-memory/24-question live results remain
NOT RUN. No Monolith GitHub App import was made.

Monthly total remains UNKNOWN: service subscriptions, provider invoices/usage and
account controls are unavailable. A $5/day reservation ceiling is not a monthly
invoice estimate. For now, use only disposable synthetic/nonessential text after
owner sign-in; capture/reload/export must be verified live before relying on it.
Do not entrust valuable personal knowledge until recovery and all live gates pass.

No merge, deployment, migration, grant change, production configuration change,
credential rotation, paid service or owner-content access occurred. Next required
input is a completed owner browser sign-in. Later release/configuration changes
require explicit owner authorization under AGENTS.md and the current request.
