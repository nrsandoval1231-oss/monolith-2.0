# Independent pre-enable review

Date: 2026-11-17. Scope: disposable staging only, under the owner's existing USD 20 total authorization. Production and merge remain outside scope.

## Verdict

No material implementation blocker remains in the reviewed cumulative-budget guard or hosted acceptance harness. This is a code-review clearance conditional on the operational gates below; it is not evidence that AI was enabled, deployed successfully, or accepted through the live browser.

Reviewed working-tree candidate based on `02b92dc71830cd7c76f04360e78a391e1ce30bc5`, identified by exact Git blob hashes:

| File | Reviewed blob |
| --- | --- |
| packages/db/src/model.ts | 2fb98d99dd47225df59aa41c6081f2e206a14a5b |
| packages/memory/src/config.ts | 089cedf6536c375f7b59deacd5fbd1b53c776794 |
| apps/worker/src/index.ts | e416ffda8fbdbc4256daf08df23f1c6bd84352b3 |
| tests/hosted-budget.test.ts | effbcb6104703ed132863ba42f4d87ad6ca3f2cb |
| infra/cloudflare/hosted-ai-acceptance.ts | e5d527f4505f15b385d3c03f9c9bcb3dfc5f0503 |
| tests/hosted-ai-acceptance-safety.test.ts | f27b64e6c1a5c8f6c54bb6151be22f8c97c4398e |

## Evidence and reasoning

The critic independently inspected the implementation and tests. The global advisory lock precedes the owner quota lock; the all-owner, all-date aggregate and reservation insert occur in one explicitly READ COMMITTED transaction before provider work. Completed usage must pass token, cost and reservation validation. Pending/failed usage retains at least the larger of its stored reservation and its reservation repriced at the configured maximum rate. No cleanup path in this change resets usage. The positive completed-credit boundary, cross-owner concurrency, malformed records and unresolved reservation cases are covered by database tests.

The HTTP harness is restricted to the approved staging origin and expected release SHA. It uses an owner Access token without persisting it in receipts, follows no redirects, and creates/cleans only its checkpointed synthetic source. Its provenance checks require valid Unicode span bounds, source hash and exact quote; reprocessing waits for the exact newer generation/job. Three scheduled processing phases have a 20-minute total bound. A completed HTTP journey does not itself prove the browser journey or a real provider outage.

The critic directly read `.tmp/hosted-budget-full-tests.txt`: 43 files, 296 tests passed against the final integrated source hashes. The critic separately ran the eight mocked acceptance-safety tests and `npm run typecheck` successfully. The full database suite was run by the designated test owner, not independently rerun by this critic. Prior synthetic answer-quality evidence remains in `../live-ai-evaluation/final-review.md`; it does not substitute for hosted acceptance of this candidate.

The count-only `preflight.json` reports 295 completed operations, USD 0.316587 accounted across all database owners/dates, zero unresolved operations, and no active capture/job/memory backlog. That is a receipt reviewed by the critic, not a direct critic query of staging. Its global 119 tombstones are a different scope from the historical evaluation owner's 100 tombstones.

## Conditions before enabling

1. Resolve the reported credential exposure through owner-confirmed revocation/replacement. Do not treat output redaction as revocation. Upload the replacement only through the approved secret mechanism; verify binding presence/type without reading or outputting values. Use a valid owner Access session for acceptance. An existing authenticated browser session is sufficient for UI checks; the HTTP harness separately needs a valid CLI token and must not reuse an expired login flow. No additional authorization is implied.
2. Commit and deploy the reviewed source to the disposable staging services; verify the exact release SHA. Before remote mode, verify both API and processor use `MODEL_TOTAL_COST_MICROUSD=20000000` as a string, identical pinned models and nonzero prices, the same staging database, and disabled Hyperdrive query caching. Ensure no older or uncapped caller concurrently bypasses the guard.
3. Preserve all model_usage rows across owners and dates, including the prior USD 0.316587. Do not delete users, truncate/replace the database or restore an older ledger. Disable remote processing before rollback to code lacking this guard. This application cap cannot account for unrelated external use of a shared provider key.
4. Record actual deployment, live UI/HTTP behavior, cumulative accounting and own-fixture cleanup separately before declaring hosted acceptance.

## Bounded recovery exercise

The proposed expired-lease exercise is acceptable after those gates, labeled **simulated worker interruption / expired-lease recovery**. Save and restore the staging cron schedule even on failure. Pausing cron does not stop an already-running invocation: inject only with a conditional update matching the newly created synthetic owner's capture/job, expected source revision, generation and processor version, pending status, zero attempts and null lease. Require exactly one affected row; abort if a real worker already claimed it.

Preserve source and usage data. Observe a real scheduled invocation reclaim and complete the expired job, then an idle scheduled invocation without duplicate work. Two job attempts represent one injected attempt and one actual processing execution; extraction and embedding are separate provider operations. Clean only the exercise's synthetic capture after observation. This proves neither an actual process crash nor provider-outage recovery.
