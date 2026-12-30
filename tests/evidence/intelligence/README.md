# PR #4 verification receipts

> Historical excerpt. Totals apply to the original run.

All application data shown is synthetic. Baseline main: `fa142f3a` (merged PR #3).
No deployment, merge or production provisioning was performed.

| Check | Receipt | Actual result |
| --- | --- | --- |
| Clean committed-lockfile install | final-install.txt | 152 packages installed |
| Typecheck, DB/API/unit tests, production web build | verification.txt | 64 tests / 13 files pass; builds pass |
| Fresh database migration | fresh-migrations.txt | All five migrations applied in monolith_intelligence_final_test |
| Formatting | format.txt | Pass |
| Production dependency audit | security.txt | No known vulnerabilities |
| Prior desktop/mobile browser regressions | prior-browser.txt | 30 pass |
| New desktop/mobile intelligence browsers | browser.txt | 4 pass |
| Deterministic retrieval evaluation | retrieval-evaluation.txt, retrieval-quality.json | Thresholds pass |
| Real HTTP acceptance and PostgreSQL restart | acceptance.txt, acceptance.json | Pass |
| Existing restart recovery | restart.txt | Pass |
| Restricted-role lifecycle | grants.txt, verification.txt | Pass |
| Independent review and disposition | review.md | Both P2 findings fixed with RED/GREEN regressions |

Run from repository root after `npm ci` and local database configuration:

```sh
npm run db:up
npm run db:migrate
npm run verify
npm run format:check
npm audit --omit=dev
npm run test:browser
npm run test:browser:intelligence
npm run test:retrieval
npm run test:intelligence:acceptance
npm run test:restart
```

Tests use `TEST_DATABASE_URL`; fresh verification set it to the dedicated
`monolith_intelligence_final_test` database. Browser harnesses use real local
API/worker/database services. Acceptance uses two authenticated local development
identities and persists/processes the exact three requested Monolith captures;
it deletes the new direction while reprocessing is pending, denies another owner,
restarts PostgreSQL and checks surviving evidence and exports. No UI responses
are mocked. See tests/README.md for prerequisites and isolated fixture identities.

Fixture metrics: macro recall@8 1.0000; macro precision among returned top-eight
sources 0.9524; source attribution accuracy 1.0000. Thresholds are 1.0 / 0.8 / 1.0.
One extra project-unassigned decision is returned for Cedar; uncertainty is exposed.
Nine fixed synthetic sources and deterministic embeddings do not measure live-model
quality. No provider credentials were available and no live model was contacted.

Screenshots: desktop-recall.png, mobile-recall.png, desktop-evidence.png and
mobile-evidence.png show the new experience; prior-* images retain regression
views. baseline-* records the pre-change results, including the existing formatting
failure subsequently fixed. regressions.txt preserves intermediate raw command
outputs; explicit review-attribution-* and review-refresh-* show review regressions.
ANSI styling and trailing whitespace were removed from transcripts for readability;
reported outcomes were not changed. Final full runs supersede intermediate counts.

Production gates remain: operator-selected backup retention and restore/deletion
procedure, verified infrastructure/auth/scheduler/runtime grants, explicitly approved
provider privacy terms and configured prices/budgets, live quality/performance tests.
Default model mode is disabled. Fixture mode supports only the documented corpus
and is forbidden in production. Export remains capped at 8 MiB / 100,000 records.
See docs/MEMORY_INTELLIGENCE.md and docs/RETRIEVAL_EVALUATION.md for operational
bounds, fixture definitions and remaining limitations.
