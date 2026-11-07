# Cloudflare boundary — not deployed

The repository builds the API as a Worker and web as a Pages static bundle.
No account IDs, managed resources or credentials are committed. Local verification
does not require a Cloudflare account.

Before any production use, an operator must:

1. Provision PostgreSQL with pgvector, TLS and encryption at rest. Run the
   migrations with an administrative role; use a separate least-privilege API
   role (SELECT/INSERT on users/captures/audit_events, no schema permissions and
   no UPDATE/DELETE grants). Grant only future processing permissions when those
   capabilities are implemented. Configure backups and a tested recovery path.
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

The Worker pins production Access mode regardless of environment variables.
Build with `npm run build`; its Worker command uses `--dry-run` and never deploys.
Deployment requires explicit user approval. R2, Queues and processing workers are
not provisioned. Before a real-data pilot, complete deletion/export and choose
and verify object/backup retention rather than imply those controls exist.
