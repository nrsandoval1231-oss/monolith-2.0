# MONOLITH 2.0 — PRIVATE PILOT READINESS REPORT

Current hosted follow-up: source 6ce4300ef58e7d72b240e17f8e4a0065d7a762ee is
enabled on disposable staging. The [current readiness report](../hosted-ai-activation/README.md)
records real browser/cron acceptance and cumulative USD 0.344259 estimated AI
cost, including this evaluation. Private pilot remains NO-GO. The standalone
evaluation and earlier deployment statements below retain their historical scope.

November 17, 2026. **NO-GO for the private pilot. GO for continued disposable synthetic staging.**

The final standalone live text-intelligence sample passes. Hosted AI is still disabled;
this does not establish end-to-end private-pilot readiness.

1. **Release:** [Staging](https://monolith.sabrathena.com) remains deployed at
   20d8ae545ced19cc5d3b93a49a923a722c6d469d. The exact tested candidate is
   cd53dd7491a65bc0484128455c917d9fdcc040ba, **not deployed**.
   [Fresh runtime check](runtime-final.json) confirms both Workers disabled, imports
   unapproved and deployed revision unchanged.
   [Draft PR #27](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/27) is unmerged.
2. **Live features verified:** the existing processing/recall/lifecycle pipeline ran
   against isolated staging with real configured OpenAI extraction and embeddings:
   20/20 sources processed, all 20 represented in 27 interpretations, and 24/24
   actual recall answers independently met the requested substance.
   [Final receipt](attempt-5.json) / [identical canonical result](results.json).
   This was a standalone runner, not the hosted browser or scheduled processor.
3. **Grounding and quality:** [Independent Astra review](final-review.md) read every
   actual answer and interpretation. All 28 returned evidence occurrences/cited
   quotations validated; all 27 interpretation texts match source quotations.
   No invented fact was found in this sample. Unknown phone, production URL and
   unrelated chess questions abstain. This is not population accuracy or a
   100-capture pilot result; interpretation confidence remains uncalibrated.
4. **Automated checks:** [277/277 tests across 41 files](tests.txt),
   [typecheck](typecheck.txt), [builds](build.txt), and the
   [varied fixture matrix](fixture-quality.txt) pass on the final code.
   The independent final reviewer did not author the repairs.
5. **Browser:** earlier authenticated live desktop/390px capture, refresh/new-tab
   persistence, correction, export, search and deletion passed on the deployed
   disabled release. The new AI candidate has not been deployed or browser-tested.
   See the [retained staging/browser report](../staging-activation/README.md).
   Live hosted AI, enabled scheduling/retries/outages, physical-device/WebKit,
   logout/expired-session and remaining authenticated HTTP cases are incomplete.
6. **GitHub:** adapter/schema fixture tests pass; isolated staging has migrations
   001–010. No approved App/test repository was connected or ingested.
   Live initial/incremental ingestion, deduplication, source references, recovery
   and ingestion cost remain unverified. Detailed code analysis was not ingested.
7. **Recovery and cleanup:** earlier live logical backup and isolated scratch
   restoration passed 15 checks, including derivatives, tombstones and stale-write
   rejection. Six-hour recovery remains without snapshots or durable deletion-journal
   proof. [Fresh final DB inspection](ledger-final.json) confirms zero
   evaluation-owned captures/jobs/memories/embeddings and 100 retained tombstones.
   Usage rows remain.
   No owner data was copied or sent through this fictional-corpus evaluation.
8. **Total cost:** **USD 0.316587 estimated AI cost across every attempt and the
   diagnostic**, 295 operations with validated returned token usage, zero unknown
   usage. **USD 19.683413 remains** under the USD 20 authorization.
   These are configured-price estimates, not an invoice.
   Final attempt: USD 0.065598; capture processing averages USD 0.00327805 per
   short note; recall averages USD 0.000001542 using embeddings and extractive
   answers. [Token ledger and calculations](ledger-final.json).
9. **Performance and monthly projection:** final recall median 712 ms, p95 816 ms,
   max 914 ms. Processing batches total 127.717 seconds for 20 sources; the initial
   single-source batch took 6.228 seconds. Entire evaluation including persistence
   and cleanup: 185.892 seconds. These are standalone runner timings, not hosted
   browser/cron latency. DB size after cleanup: 9,740,288 bytes, including schema,
   ledger, tombstones and allocated pages; not a per-capture estimate.
   **About USD 0.49/month AI only** for 150 similarly short captures and 300 recalls
   is an extrapolation. Total monthly operating cost remains **unknown** because
   fixed subscriptions and active hosted processing are unmeasured. Longer notes,
   media, GitHub ingestion and retries are outside that projection.
10. **Remaining pilot blockers:** deploy and accept the reviewed candidate with
    bounded hosted synthetic AI; complete background recovery/browser/device cases;
    approve and validate a GitHub test integration; establish durable recovery;
    inspect provider privacy/billing controls and total operating cost. File/image/
    voice controls explicitly report unavailable; uploads, camera, recording and
    transcription are not implemented/accepted. Wider English coverage, real personal
    data, implicit graph relationships and metadata calibration remain uncertified.
11. **Recommendation:** continue disposable synthetic staging only. Do not rely on
    this deployment for valuable personal knowledge. Hosted pilot activation needs
    a concrete operating budget, approved data/repository scope and recovery
    arrangements. Production and merge remain separately prohibited.

## Actual final examples

- SQLite's reason is retrieved as offline capture, with the original quotation.
- Twelve volunteers becoming three retains the citation-review-capacity rationale;
  the contextual “Why?” retrieves that reason.
- The corrected November 13 meeting date precedes November 12 while retaining both sources.
- Harbor's PostgreSQL/pgvector decision answers the semantic-retrieval question.
- Conflicting USD 400/650 budget reports remain attributed, followed by an explicit
  statement that the sources do not establish a confirmed value.
- Atlas/Harbor's export dependency and Cedar's independence come from explicit source statements.

## Budget and evidence boundaries

Only the owner-approved fictional 20-memory/24-question corpus was sent.
Each operation checks all-date validated completed cost plus full failed/unresolved
reservations and the next conservative reservation against USD 20. All ledger rows
remain. Internal daily reservation ceilings (USD 100 / 6M tokens) provide retry
headroom; they are not spending authorization. Gross reservations are not charges.
These cumulative controls belong to this evaluation harness; hosted operating
budgets still need acceptance. No further calls are scheduled.

Rates checked against [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
and [embedding documentation](https://developers.openai.com/api/docs/models/text-embedding-3-large):
USD 2/million extraction input, USD 10/million output, USD 0.13/million embedding.
Account-specific pricing, invoices and privacy controls were not inspected.

Unsuccessful attempts remain unchanged:

- [Attempt 1](attempt-1.json), [diagnostic](m11-diagnostic.json): correction provenance rejected without a correction container.
- [Attempt 2](attempt-2.json), [review](quality-review.md): noisy entity-only retrieval and failed abstention despite valid citations.
- [Attempt 3](attempt-3.json), [review](attempt-3-findings.md): 23 substantive passes; retrieval/search vocabulary miss.
- [Attempt 4](attempt-4.json), [review](attempt-4-findings.md): taxonomy-sensitive role recall and split-report confirmation defects.
- [Attempt 5](attempt-5.json), [final review](final-review.md): final accepted synthetic sample.

Execution status alone was never treated as factual-quality acceptance. No PR
merged, hosted AI enabled or production deployed.
