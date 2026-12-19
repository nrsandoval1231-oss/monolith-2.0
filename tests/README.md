# Verification harness

Follow [AGENTS](../AGENTS.md) for ownership, verification and handoff. One
coordinator integrates changes and an independent reviewer records the review of
the submitted head.

## Fast local checks

Run `npm run verify:fast` during development. It compares the working branch
against the merge base with the local `origin/main`, including staged, unstaged
and untracked changes. It prints the selected checks and reports checks that
need an explicit database or browser opt-in. Use `npm run verify:fast -- --plan`
to inspect the selection and `npm run verify:fast -- --base HEAD` to focus on
uncommitted work.

- `npm run verify:fast -- --db` includes mapped PostgreSQL integration tests.
  Set `TEST_DATABASE_URL` to an explicit disposable loopback database ending in
  `_test`.
- `npm run verify:fast -- --browser` includes mapped Playwright specs. Set
  `DATABASE_URL` to a separate migrated disposable loopback `_test` database.
  The runner starts development servers and uses disabled processing or the
  suites' deterministic fixtures.
- Keep `npm run verify`, the applicable browser suites and restore verification
  as delivery gates. The fast check covers mapped paths and aims to finish in
  under a minute on the default path.

## Comprehensive coverage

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

## Sprint 002B organization

The synthetic Riverside journey runs in `tests/organization.test.ts` and in the
intelligence browser suite. It covers the two project notes, the unrelated
garden note, keyword search before processing and owner overrides after
reprocessing. The standard browser suite covers writing and retrieval with
processing disabled and guards against late organization responses during note
switches. `tests/organization-model.test.ts` exercises grounded labels and
conservative people grouping without a live provider.
