# Standalone synthetic evaluation — November 17, 2026

> Historical excerpt. Totals apply to the original run.

Candidate `cd53dd7491a65bc0484128455c917d9fdcc040ba`. The results concern the fictional corpus only. No private pilot approval.

1. **Live features verified:** the existing processing/recall/lifecycle pipeline ran
   on the isolated synthetic corpus with real configured OpenAI extraction and embeddings:
   20/20 sources processed, all 20 represented in 27 interpretations, and 24/24
   actual recall answers independently met the requested substance.
   [Final receipt](attempt-5.json) / [identical canonical result](results.json).
2. **Grounding and quality:** [Independent Astra review](final-review.md) read every
   actual answer and interpretation. All 28 returned evidence occurrences/cited
   quotations validated; all 27 interpretation texts match source quotations.
   No invented fact was found in this sample. Unknown phone, production URL and
   unrelated chess questions abstain. This is not population accuracy or a
   100-capture pilot result; interpretation confidence remains uncalibrated.
3. **Automated checks:** [277/277 tests across 41 files](tests.txt),
   [typecheck](typecheck.txt), [builds](build.txt), and the
   [varied fixture matrix](fixture-quality.txt) pass on the final code.
   The independent final reviewer did not author the repairs.
4. **Total cost:** **USD 0.316587 estimated AI cost across every attempt and the
   diagnostic**, 295 operations with validated returned token usage, zero unknown
   usage. That run used a USD 20 ceiling. It grants no further spending authority.
   These are configured-price estimates, not an invoice.
   Final attempt: USD 0.065598; capture processing averages USD 0.00327805 per
   short note; recall averages USD 0.000001542 using embeddings and extractive
   answers. [Token ledger and calculations](ledger-final.json).
5. **Performance:** final recall median 712 ms, p95 816 ms,
   max 914 ms. Processing batches total 127.717 seconds for 20 sources; the initial
   single-source batch took 6.228 seconds. Entire evaluation including persistence
   and cleanup: 185.892 seconds. These are standalone runner timings.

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
These controls applied only to the approved evaluation.

Rates checked against [OpenAI pricing](https://developers.openai.com/api/docs/pricing)
and [embedding documentation](https://developers.openai.com/api/docs/models/text-embedding-3-large):
USD 2/million extraction input, USD 10/million output, USD 0.13/million embedding.
Account-specific pricing, invoices and privacy controls were not inspected.

Original attempts and historical review excerpts follow.

- [Attempt 1](attempt-1.json), [diagnostic](m11-diagnostic.json): correction provenance rejected without a correction container.
- [Attempt 2](attempt-2.json), [review](quality-review.md): noisy entity-only retrieval and failed abstention despite valid citations.
- [Attempt 3](attempt-3.json), [review](attempt-3-findings.md): 23 substantive passes; retrieval/search vocabulary miss.
- [Attempt 4](attempt-4.json), [review](attempt-4-findings.md): taxonomy-sensitive role recall and split-report confirmation defects.
- [Attempt 5](attempt-5.json), [final review](final-review.md): final accepted synthetic sample.
