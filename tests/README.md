# Verification harness

One implementation coordinator and one independent final reviewer; no parallel
implementation agents or CI services.

- Vitest integration tests use a real PostgreSQL/pgvector disposable `_test`
  database. They exercise reconnect persistence, concurrent duplicate writes,
  conflicting retries, immutable originals, transactional rollback, derivative
  ownership, signed JWTs, request validation, authorization, rate-limit handling,
  search, pagination and safe database-outage responses.
- Playwright uses the running development API and database on desktop Chromium
  and mobile emulation. It verifies draft recovery after reload, a response lost
  after a real database commit, duplicate-safe retry, original retrieval in a
  fresh browser context, basic search, keyboard entry and narrow layout.
- Typecheck, formatting and production web/Worker dry-run builds are repeatable
  npm commands. No tests contact an AI provider or a production identity service.

See [evidence](evidence/README.md) for retained commands, screenshots and review.
Tests do not exercise implemented deletion/AI functionality: neither exists in
this slice. Mobile emulation is not a physical-device certification.
