# API

Hono runs locally on Node and bundles as a Cloudflare Worker. All `/api/*` routes
require identity; no client-supplied owner field is accepted. Production pins
Access authentication and verifies RS256 signature, issuer, audience, expiry
and the configured allowed subject. No plaintext identity header is trusted.

- `GET /api/session`: authenticated subject and auth mode.
- `POST /api/captures`: `{originalText, capturedAt, idempotencyKey}`. Timestamp
  is ISO 8601 with millisecond precision; key is a UUID. Original whitespace is
  preserved. Max 10,000 JS characters, 32 KiB request body. Returns 201 on first
  commit, 200 on exact replay, 409 on different payload under an existing key.
- `GET /api/captures?q=&cursor=`: literal, case-insensitive substring matching,
  30 results per page, opaque `nextCursor`. No synthesis or semantic ranking.
- `GET /api/captures/:id`: original or 404 (including a different owner's ID).

Mutations require the configured exact Origin and JSON. Responses are `no-store`;
errors expose stable codes and safe messages. The production native Cloudflare
limiter allows 30 submission attempts per minute per subject per edge location;
it is abuse protection, not a global quota. Local development omits that edge
limiter. Infrastructure/JWT providers are not contacted during deterministic
signed-JWT tests. Live Access authentication remains an operator verification.

## Ownership and lifecycle

- `DELETE /api/captures/:id`: 200 deletion receipt for an owned source or its
  tombstone; 404 for missing/foreign IDs. The receipt distinguishes active-data
  deletion, pending future object cleanup, and operator-managed backup retention.
- `POST /api/captures/:id/corrections`: strict JSON
  `{text, expectedVersion, idempotencyKey}`; appends a user-authored version.
  `text` may be empty to clear the current note. Returns the same version on an
  exact retry; stale/different payloads return 409. The original never changes.
- `GET /api/captures/:id/corrections?before=`: newest 30 versions and
  `nextVersion`; 404 for missing/foreign sources. Pass the returned version as
  `before` to inspect older versions.
- `GET /api/submissions/:key`: owner-scoped `{deleted:boolean}` for browser draft
  reconciliation; foreign/unknown keys both report false. It never returns text.
- `GET /api/export`: consistent snapshot attachment. See the documented
  [v1 format and limits](../../docs/DATA_LIFECYCLE.md).

Deleted capture submission keys return 410, even when retried with changed text.
Mutations require exact Origin; JSON is required only for bodies, not DELETE.
The native edge limiter now covers lifecycle mutations and export preparation.
All responses remain `no-store`; errors never include SQL, tokens or raw text.

## Memory intelligence

- `GET /api/intelligence/status`: disabled/fixture/remote mode and feature state;
  no credentials or private provider config returned.
- `POST /api/recall`: strict `{question}` up to 500 characters; eight structured
  evidence results at most, cited extractive answer, suggestions/uncertainties.
- `GET /api/captures/:id/intelligence`: owner-only processing/current/history,
  relationships and human review history; a missing/foreign source returns 404.
- `POST /api/captures/:id/reprocess`: `{idempotencyKey}`; owner-only durable 202 job.
- `POST /api/memories/:id/review`: `{decision,expectedVersion,idempotencyKey}`;
  accepted/rejected/active/superseded human override; optimistic conflict is 409.

All new mutations/recall use existing identity, Origin, limits and privacy-safe
errors. Jobs are transactionally enqueued only when processing is opted in.
Model mode defaults disabled; the Worker forbids fixture mode in production.
