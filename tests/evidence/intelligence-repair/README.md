# PR #4 review repairs

> Historical excerpt. Totals apply to the original run.

Reviewed baseline: `ccccf64c27a35e9d46d35300e8b0213af5086dd1`.
Existing branch/PR preserved. No merge, deployment, provider call or provisioning.
All shown capture data is synthetic; no live-model validation is claimed.

## Review disposition

Every originally unresolved inline thread was inspected against the latest code.
All ten were valid; two independently report the same review-version defect.
Machine-readable thread/comment IDs: [findings.json](findings.json).

| Finding | Repair and regression |
| --- | --- |
| Export vectors consume portability limit | Standard export omits vectors, retains stable embedding metadata, and declares `capabilities.embeddings: "metadata"`. Real API test uses 4096-dimensional vectors with a scaled 20 KB limit and checks original/source completeness and isolation. |
| Older-version jobs stranded after upgrades | Explicit bounded `PROCESSING_COMPATIBLE_VERSIONS` predecessor allowlist; adopted jobs record actual worker version. Versions are opaque, never lexically ordered. Tests cover pending jobs and correction queued before current-version reprocessing; incompatible old workers cannot claim newer jobs. |
| Per-memory review version hidden by 30-history limit (Codex + CodeRabbit) | Each displayed current/history memory returns its independent latest `reviewVersion`; UI uses it. Regression crowds one memory's review out with 32 newer reviews and verifies another review succeeds; historical memory proceeds beyond version 30. |
| Embedding response cap | Operation-specific bounded size supports eight 4096-dimensional vectors; extraction cap remains 256 KiB. Oversized responses still fail. |
| Recall loses keyword/entity matching on provider failure | Invalid vectors/provider failures/timeouts degrade with explicit uncertainty; persisted exact evidence remains. Owner budget still maps to API 429 `model_budget`; admission limits unchanged. |
| Futile stale job retries | Pre-call generation check plus publication fences; invalid source/revision/generation finishes terminally with real attempts preserved. Replaced leases cannot change successful recovery state. |
| UI stale HTTP 409 | Clear stale pending request and refresh detail, keep conflict notice. Browser regression commits another review first, observes real conflict, then succeeds with refreshed version. 429 and ambiguous network-after-commit retries reuse exactly the same input/key. |
| Integer coercion | Decimal digits, safe integer, min/max; blank/space/hex/exponent/sign/fraction/unsafe values rejected. Explicit zero pricing remains supported. |
| Evaluation cleanup on seeding failure | Seed and repository setup moved inside try/finally. Regression creates owner/capture then throws and verifies both are removed. |
| CodeRabbit top-level docstring warning | Added 43 concise JSDoc descriptions of nontrivial intelligence functions, trust boundaries and bounds; no remote coverage percentage invented. |

The fresh independent review additionally caught stale queued work changing a
completed capture back to processing. Its disposition and final reviewed commit
are recorded in independent-review.md.

## Verification

Reproduce with existing test database/dev configuration:

```sh
npm ci
npm run db:up
npm run db:migrate
npm run db:migrate
npm run verify
npm run test:browser
npm run test:browser:intelligence
npm run test:retrieval
npm run test:intelligence:acceptance
# Keep npm run dev running for the legacy API restart check:
npm run test:restart
npm run format:check
npm audit --omit=dev
```

Fresh-schema verification uses `TEST_DATABASE_URL` pointing to the newly created
`monolith_pr4_repair_test` database. All five migrations applied; existing database
migration reruns also pass. Migration SQL from the reviewed head is unchanged.
No credentials are included in receipts.

Final results: **84 automated tests across 14 files; 30 prior and 6 intelligence
desktop/mobile browser checks pass.** Fresh independent review reran 46 targeted
tests and found no material issue after the state-guard repair.

`verification.txt` contains strict typecheck, full tests, and production web build. `prior-browser.txt` and `browser.txt` contain desktop/mobile
results. `acceptance.txt`/`acceptance.json` exercise real authenticated local HTTP
APIs, PostgreSQL persistence, deletion/pending reprocessing, owner isolation,
export and database restart. `restart.txt` repeats legacy reconnect recovery.
`retrieval.txt`/`retrieval-quality.json` repeat deterministic quality evaluation.
`format.txt`, `security.txt`, `install.txt` retain the other required checks.

Fixture metrics remain macro recall@8 1.0000, macro precision among returned
sources at k=8 0.9524, source attribution 1.0000; thresholds 1.0/0.8/1.0.
Nine synthetic sources and fixed vectors do not measure live-model quality.
One extra unassigned Cedar decision remains disclosed in the evaluation.

Targeted RED/GREEN outputs preserve confirmed failures and repairs. Additional
retained development failures are transparent: grants-integration-red.txt exposed
the required processor_version column grant (fixed without original write grants);
quota-test-contract-correction.txt records a test expecting the internal rather
than existing public budget error code (test corrected, public contract retained);
browser-artifact-collision.txt records simultaneous Playwright runs deleting each
other's artifact files (independent sibling output directories added). Final
complete passing runs supersede these intermediate transcripts. ANSI decoration
and trailing whitespace were removed without altering reported outcomes.

Production gates remain unchanged: backup retention/restore-deletion reconciliation
is unset; production infrastructure/auth/runtime grants/scheduler are unverified;
provider privacy, prices/budgets, live quality/cost/latency need explicit validation.
Processing defaults disabled; fixtures prohibited in production. Standard export
remains bounded at 8 MiB/100,000 records. Upgrade allowlists are explicit operator
configuration. Physical backup/provider erasure is not claimed.
