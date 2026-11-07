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
