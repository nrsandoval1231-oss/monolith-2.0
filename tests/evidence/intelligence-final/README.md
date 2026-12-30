# PR #4 final merge-readiness repairs

> Historical excerpt. Totals apply to the original run.

Starting head: `e45cc87be4b5cdb6911d68e29fba63280d82e67c`.
Reviewed runtime repair: `b0152d41cf1eccf77a1cef4d3608d44974e03ced`.
Existing branch and PR retained. No merge, deployment, new dependency or provider call.
All captures in receipts/screenshots are synthetic.

## Latest review disposition

All 13 inline threads were rechecked, including the three added after the original
ten. All three new defects were confirmed and fixed. IDs: findings.json.

- **Terminal lease expiry:** source-first row locks (`SKIP LOCKED`) precede job
  recovery, matching source mutation/publication lock order. A separate post-lock
  statement clears both lease fields; expired attempts at cap get `finished_at`.
  In the same transaction, only the latest generation at the current source
  revision can fail its capture. Newer pending/running/completed work and corrected
  sources retain their state. Below-cap attempts stay retryable, never reset.
  Recovery neither calls the model nor changes terminal rows on repeated ticks.
- **Browser accuracy:** assertions inspect `.basic-label` temporal state and the
  corresponding rendered review-history versions, not button text or server-only
  version polls. The first refreshed detail response is gated and later responses
  are delayed 600 ms. Actions wait for actual React refresh. Real HTTP 409 and
  injected 429/network-after-commit failures still verify stable request bodies
  and idempotency keys; reprocessing 429 retries also preserve their body/key.
- **Notices:** review/reprocess clear old notices before dispatch; 409 refreshes
  after showing one status message and returns without duplicating an alert.
  Network/429 errors preserve pending review input and keys.
- **Export documentation:** MEMORY_INTELLIGENCE.md now consistently describes
  embedding metadata only; full numeric vectors are excluded from standard export.

## Observed RED → GREEN

- `lease-red.txt`: original recovery code, **7 failing new regressions / 13 passing
  existing processing tests**. `lease-green.txt`: **20/20 pass**. New real-PostgreSQL
  cases cover third-attempt terminal state, below-cap clearing/recovery, owner
  isolation, exact idempotence/no model calls, newer pending/running/completed and
  corrected-source states, and a concurrent transaction holding the source lock
  while committing a newer request.
- `ui-red.txt`: gated detail refresh exposes duplicate 409 alert/status before fix.
- `stale-notice-red.txt`: with notice clearing reverted, the next 429 retains an
  old success notice; regression fails. `ui-green.txt`: corrected delayed-response
  review/retry flow passes. Full `browser.txt` also passes it on desktop/mobile.
- `stale-notice-preflight.txt` records an initially passing probe: cross-tab
  self-notifications could remount the panel and hide stale local state. The final
  single-page test exercises the supported unavailable-BroadcastChannel fallback;
  this prevents remounts from masking notice bugs. Other browser tests retain real
  cross-tab coverage. No acceptance HTTP response is mocked.

## Final results and reproduction

| Command/check | Receipt | Result |
| --- | --- | --- |
| `npm ci` | install.txt | Clean committed-lockfile install; 152 packages |
| `npm run verify` | verification.txt | Strict typecheck; **91 tests / 14 files**; production web build pass |
| Fresh database migrations | migrations.txt | All five migrations applied on monolith_pr4_final_test |
| `npm run db:migrate` on existing DB | existing-migrations.txt | Pass; no migration SQL changed |
| `npm run test:browser` | prior-browser.txt | **30 desktop/mobile checks pass** |
| `npm run test:browser:intelligence` | browser.txt | **6 desktop/mobile checks pass** |
| `npm run format:check` | format.txt | Pass |
| `npm audit --omit=dev` | security.txt | Zero known production dependency vulnerabilities |
| `npm run test:retrieval` | retrieval.txt, retrieval-quality.json | Fixture thresholds pass |
| `npm run test:intelligence:acceptance` | acceptance.txt, acceptance.json | Real HTTP/persisted deletion, reprocessing exclusion, owner isolation, export and PostgreSQL restart pass |
| `npm run test:restart` (with `npm run dev` running) | restart.txt | Existing API reconnect/recovery passes |
| Non-author review and isolated tests | independent.txt | **32/32 tests pass; no material finding** |

`npm run db:up` and existing local environment configuration are prerequisites.
The full suite used `TEST_DATABASE_URL` pointing to dedicated newly created
`monolith_pr4_final_test`; the reviewer used `monolith_final_independent_test`.
Existing testing safeguards require database names ending in `_test`.
The reviewer independently ran processing, intelligence API and model-adapter
suites. It inspected the bounded final repair diff with particular attention to
source-first recovery locking, fresh snapshots, authoritative capture state,
owner/revision/generation fences, below-cap retries and UI request identity.
Final exact-head attestation is reported on PR #4 after its evidence-only commit.

Retrieval metrics remain fixture macro recall@8 **1.0000**, precision among returned
sources at k=8 **0.9524**, source attribution **1.0000**; thresholds 1.0/0.8/1.0.
Nine synthetic sources and fixed vectors do not establish live-model quality.
The extra unassigned Cedar decision remains disclosed. Recall/evidence screenshots
are retained here. ANSI styling and trailing whitespace were removed from text
receipts without changing outcomes. Earlier milestone receipts remain intact.

Production blockers are unchanged: backup retention/restore-deletion reconciliation
is unresolved, production infrastructure/auth/grants/scheduler are unverified,
and provider privacy/pricing/budgets/live quality/cost/latency need validation.
Processing defaults disabled; fixtures are forbidden in production. Export stays
capped at 8 MiB/100,000 records. No physical backup/provider erasure is claimed.
