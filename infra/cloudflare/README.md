# Cloudflare boundary — not deployed

The repository builds the API as a Worker and web as a Pages static bundle.
No account IDs, managed resources or credentials are committed. Local verification
does not require a Cloudflare account.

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
   Configure backups and a tested recovery/deletion-reconciliation path.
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

Apply migrations 004/005 with workers stopped, then run matching API and worker
code. Configure MEMORY_MODE=remote only after choosing and live-testing an
approved model endpoint, explicit models/dimensions/prices/timeouts and owner
budgets. Use secret MODEL_API_KEY, never a key in a URL. Fixture mode is rejected
by both production entries. PROCESSOR_OWNER_ID must be the intended verified
subject; a worker never scans other owners' queues.

The scheduled worker needs its own Hyperdrive binding (query caching disabled),
explicit scheduling frequency and runtime CPU/memory/connection limits. No cron or
resource is automatically created. Validate provider latency and lease recovery
under those limits before real data. A local CLI is the verified async runner;
Cloudflare scheduled execution is bundled/dry-run only, not live-verified.

For an initial combined private runtime role, extend the original table grants:
SELECT on memory_embeddings, memory_relationships, memory_reviews and model_usage;
INSERT on processing_jobs, memories, memory_embeddings, memory_relationships,
memory_reviews and model_usage; DELETE on memory_relationships for reconciliation;
UPDATE only is_current/review_state on memories; UPDATE only processor_version (approved upgrade adoption), status, attempts,
lease_token, lease_expires_at, available_at, error_code and finished_at on jobs;
UPDATE only status/input_tokens/output_tokens/embedding_tokens/cost_microusd on
model_usage. Retain UPDATE(state) on captures and no original/correction/audit
content update grants. Separate API/processor credentials can narrow this further.
The restricted intelligence-role integration test exercises these grants. Runtime
roles have no schema permissions and browsers never receive database credentials.

Choose provider-side spend/no-training/retention controls as well as application
reservations. App budgets use configured prices and are not a guarantee about a
provider's invoice. Do not confuse fixture retrieval metrics with live quality.
Backup retention remains unset; restoration/deletion reconciliation and the
8 MiB/100,000-record export boundary remain production gates. See
MEMORY_INTELLIGENCE.md, RETRIEVAL_EVALUATION.md and DATA_LIFECYCLE.md.
