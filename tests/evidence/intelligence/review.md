# Independent memory-intelligence review

> Historical excerpt. Totals apply to the original run.

Base: merged PR #3 `fa142f3a`. Two bounded builders owned processing and retrieval;
the coordinator owned integration. A fresh reviewer who authored none of the
implementation inspected migrations, adapters, budgets, jobs, retrieval,
relationships, reviews, ownership/deletion, export and UI. It performed a focused
attribution reproduction without changing data or substituting for the test suite.

## Independent material findings and fixes

1. **P2 — Third-party attribution can disappear in recall.** A clipped source
   `I prefer tea.` inside `Alice said "I prefer tea."` was correctly marked
   uncertain by validation but appeared as a generic source in the answer/UI.
   Fixed answer labels and visible evidence attribution; such quotes explicitly
   do not establish the owner's personal facts. Personal questions without owner
   evidence state missing evidence. A real persisted processing/retrieval test
   observed the failure, then passed. Receipts: review-attribution-red/green.txt.
2. **P2 — Correction saves leave old extracted interpretations displayed.** A
   settled detail panel did not refresh after a saved user note invalidated its
   source revision. Added success invalidation/refetch, bounded polling of the
   new job and content-free cross-tab source-change notifications. Pending/stale
   recall is cleared without discarding the user's correction editor. Desktop and
   mobile browser regressions failed before the fix and pass after it. Receipts:
   review-refresh-red/green.txt plus the complete browser runs.

The reviewer found no additional concrete owner-isolation, deletion-resurrection,
migration-compatibility or export-bound regression. Fixes were verified by the
coordinator with reproducible tests, not represented as a second review approval.
No material finding remains unaddressed. No deferred minor findings were raised.

## Additional pre-completion hardening

- Cross-version publication race: blocked v1 cannot retire completed v2. Requests
  have globally ordered generations, and corrections choose only the latest
  desired processing version; migrations 004/005 were also applied from scratch.
- Untrusted spans inspect surrounding quoted/reporting/direct-instruction context.
  Missing provider usage remains unknown/failed, not falsely zero. Embedding
  response indices must uniquely correspond to the requested source order.
- Invalid/credential-bearing provider URLs fail with fixed input-free diagnostics.
- Relationships require nonempty quote-supported subjects/entities. Human content
  acceptance/rejection and temporal overrides are independent append-only axes.
- Confidence and recency weights are bounded, including future device timestamps;
  confidence never substitutes for provenance or user confirmation.
- Restricted database roles exercise both the legacy and intelligence lifecycle
  while original/correction content updates remain denied.

Meaningful RED/GREEN transcripts are retained in regressions.txt; final full
verification and evaluation supersede development-run counts. The final suite
contains 64 passing tests; 30 prior and 4 intelligence desktop/mobile checks pass.
The real-HTTP acceptance report proves durable capture/extraction/embedding/recall,
deletion and pending-reprocess exclusion, separate owner denial, consistent export
and surviving recall after PostgreSQL restart. No UI response is mocked there.

## Explicit limits and production blockers

Nine synthetic corpus sources and deterministic vectors are regression fixtures,
not live-model quality. Macro fixture recall@8=1.0000; precision over returned top-8
sources=0.9524; exact source attribution=1.0000. One unassigned interface decision
is an extra Cedar result; the report exposes it and the answer warns of uncertain
project association. Retrieval scans/ranks at most 200 evidence candidates and
reconciliation considers at most 1,000 matching interpretations.

Live provider extraction/embeddings/latency/cost and provider privacy terms,
runtime permissions and limits, physical-device/accessibility
and real longitudinal quality remain unverified. Backup retention is still unset;
restore/deletion reconciliation and the unchanged 8 MiB/100,000-record export path
remain production gates. No voice/image/ingestion, unconstrained synthesis,
analytics, graph visualization, deployment, publishing or merge was introduced.
