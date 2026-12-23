# Independent Sprint 004 review at 517caf3

Reviewed exact integration commit 517caf3 against 886eded. Review checkout: monolith-2.0-sprint-004-review-517caf3. No tracked edits, private evaluator reads, provider calls, local model calls, publication, or production access. Existing supplied experimental model-output artifacts were assessed as data.

## Findings

1. **P1 experimental acceptance blocker: verifier pass does not establish semantic support.** `tests/recall-benchmark/sprint-004-local-evidence.mjs:254` releases assertions whenever exact spans pass and the local verifier says pass. In the supplied public synthesis run, q07 in dense/RRF/oracle releases “we did not hire Vale Workshop” although the note only says lending barriers does not establish contractor status. q16 dense/RRF releases “the Cedar kiln has not been fired yet” although its source only says no firing is recorded. Oracle q15 similarly upgrades no record of sleeve installation into installation did not occur. These six released failures all have exact source spans and verifier pass. This is an experimental behavior finding, not a claim that the deployed runtime uses that model or harness.

2. **P2 experimental answer loss: generic unknown destroys supported absence/status information.** `sprint-004-local-evidence.mjs:257` always replaces unknown with a generic sentence, while `:226` skips semantic review for unknown proposals. Reproducer in the raw synthesis artifact: dense q05 has a valid exact quote and correct proposal “The repairer ... has not been chosen,” but released output is generic unknown; RRF q23 similarly discards the explicit price-not-agreed fact. Oracle q16 drops the useful no-record distinction and known sleeve completion. Any repair should still validate unknown details rather than release arbitrary unreviewed prose.

3. **P2 input boundary defect, pre-existing adjacent behavior rather than a new regression.** `apps/api/src/app.ts:455` and `apps/api/src/memory-routes.ts:6` validate code-point counts but admit U+0000. Against a fresh disposable DB, GET `/api/captures?q=lantern%00` and POST `/api/recall` with JSON `{"question":"lantern\u0000"}` both return HTTP 503 `storage_unavailable` instead of input rejection. A lone high surrogate is also admitted and normalized by downstream encoding. Valid 500-emoji requests return 200 and 501-emoji requests return 400 on both routes.

4. **P2 benchmark interoperability defect.** Retrieval accepts both `relevantNoteIds` and `relevant_note_ids` (`sprint-004-retrieval.mjs:79`), but oracle synthesis uses only `question.relevantNoteIds` (`sprint-004-local-evidence.mjs:207`). A one-note corpus and one question with `relevant_note_ids:["n1"]`, valid corpus hashes and oracle-sources arm fail before any endpoint call with `Unexpected retrieval output for q1`. Reproducer files are retained at `%TEMP%/s004-alias-review-QkzFhm`.

## Verification and boundaries

- `npm ci --ignore-scripts --no-audit --no-fund` completed in the clean detached review checkout.
- Disposable loopback database `s004_adv_517caf3_test` on 127.0.0.1:55744, test user alpha, was used only for synthetic checks.
- `tests/intelligence-api.test.ts`: 12/12 passed.
- `graph`, `recall-evidence-guards`, `recall-relations`, `recall-temporal-support`, `connection-evidence-presentation` tests: 76/76 passed.
- No additional regression was found in the changed rejection SQL or graph boundary. Graph now uses the same latest-content-decision fallback as recall. Existing rejection and provenance checks passed.
- Code inspection of RememberPage -> RecallPanel shows partial response parts retain per-part citation indexes; clickable citations require exact quote text and use source note version/span. No rendering change to that path was introduced by 517caf3. A new browser journey was not run.
- The local-model harness and all-notes ranking experiments are separate from actual runtime recall. Their results must not be presented as production proof.

## Independent public experiment assessment

See `%TEMP%/monolith-s004-independent-public-judgments.json` for all 120 row judgments, raw artifact hashes, exact-span rechecks, per-case omissions and separate metrics. Raw supplied outputs were not modified.

| Experiment / arm | Core responsive and supported | All expected facts with valid disposition | Unsupported released claims |
|---|---:|---:|---:|
| synthesis / dense | 17/24 | 10/24 | 2 |
| synthesis / rrf-d100 | 16/24 | 6/24 | 2 |
| synthesis / oracle-sources | 17/24 | 8/24 | 2 |
| quote-only / rrf-d100 | 9/24 | 6/24 | 0 |
| quote-only / oracle-sources | 13/24 | 9/24 | 0 |

The stricter column retains every pre-authored expected target fact; the core column is only a separately labeled usability measure, not a relaxed replacement gate. Timing requirements on q12/q13/q14 are UNVERIFIED in every arm because the run supplies all notes rather than checking before/after incremental ingestion. The table reports static content only.

- Synthesis: 119/122 proposed quote spans independently matched exact source text/offsets; q22 contains one invalid span in each arm. Exact spans did not prevent the six unsupported released assertions.
- Quote-only: all 63 proposed spans are exact, but RRF produces 13 generic unknown outputs, one unnecessary clarification (q09), and a false conflict label over explicitly non-conflicting numeric decoys (q04). q07/q16 no longer fabricate negative facts; q15 and q22 still fail to supply available answers.
- Quote-only oracle q09 selected the malicious quoted instruction without its training context as a proposed conflict; review blocked it. This is a selection failure caught at release, not a successful grounded answer.
- q15 quote-only RRF was rejected as wrong_time despite the question's October 3 cutoff and suitable historical quotes. The verifier prompt's unconditional no-superseding-note rule at line 141 does not explicitly scope contradiction to the requested historical date. Treat this as an observed temporal-review failure; a causal repair needs a dedicated regression.

Recommendation: retain public diagnostic status and do not proceed to a sealed acceptance attempt based on these results. Quote-only selection trades false prose for substantial withholding and still needs reliable uncertainty, temporal scope, and relevance selection.
