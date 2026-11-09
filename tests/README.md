# Verification harness

One implementation coordinator and one independent final reviewer. The canonical UI
request explicitly authorized bounded parallel builders with exclusive file ownership;
this supersedes the earlier no-parallel-implementation convention for that task.
No additional CI services.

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
Lifecycle tests exercise implemented active-data deletion; opt-in interpretations
remain separate from source originals. Mobile emulation is not a physical-device certification.

PR #3 adds real-DB lifecycle tests for owned deletion, cascades and rollback,
concurrent retry/non-resurrection, immutable version history, export completeness,
tenant isolation, pagination and a blocked-cursor consistent-snapshot test.
Browser checks cover the acceptance journey, discarded deletion confirmation,
export download/failure, lost deletion/correction responses, draft cleanup and
reconciliation, delayed stale reads, and unsaved interpretation navigation guards.
Current receipts are in [lifecycle evidence](evidence/lifecycle/README.md); Phase 1
receipts remain intact. Regression screenshots are written into the new folder.

PR #4 adds real PostgreSQL processing/retrieval/model-boundary tests, deterministic
quality gates, source-deletion/reprocess races, actual HTTP acceptance plus restart,
and separate desktop/mobile fixture browser checks. `npm run test:retrieval` reports
fixture-only relevance and attribution separately. No live quality metric is claimed.
Current receipts: [intelligence evidence](evidence/intelligence/README.md).

Canonical UI adds real-DB graph security/bounds tests, deterministic layout/expansion
tests, and a separate fixture browser journey (`npm run test:browser:canonical`)
with actual WebGL and accessible-list verification, screenshots and measured timings.
Development fixture quality is not live-provider quality; mobile emulation is not
physical-device performance. See [canonical evidence](evidence/canonical-ui/README.md).

`npm run test:browser:csp` (needs local Postgres and `.env`, like the other
browser suites) builds the production web app and serves it with `wrangler pages dev`, so Pages'
own header handling applies the shipped `apps/web/public/_headers`. It then runs capture, list,
detail, export, Remember, the WebGL Explore scene and reload in Chromium and fails on any CSP violation, console message or page error,
so a policy change that breaks the production build is caught by those violations. It does not cover
the live Cloudflare origin, Cloudflare-injected scripts, or other browsers.
