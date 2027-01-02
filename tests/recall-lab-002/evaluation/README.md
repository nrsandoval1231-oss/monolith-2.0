# Offline evaluation controller

The checker reads existing local variant E artifacts. It does not start a model, initiate inference, download a dataset or read blind examples. Use Node 24 and the repository lockfile. Run from the repository root at the run commit or a descendant with the same executable manifest, prompt hashes and Node version.

```sh
export DATASET=.tmp/lab002/corpus.json
check=tests/recall-lab-002/evaluation/check.ts
node --import tsx "$check" .tmp/lab002/delivery .tmp/lab002/history
node_modules/.bin/vitest run tests/recall-lab-002/evaluation/check.test.ts
```

The first directory contains the runner's `receipt.json`, `results.jsonl` and, once finished, `summary.json`. A merged deterministic run uses the combined summary instead of a receipt. Completed inference must use the serial runner with `--configs E`. Checkpoints with at least one complete row can be inspected before completion. A partially written JSON line fails validation. Retry on a consistent snapshot.

| Status | Exit | Meaning |
| --- | --- | --- |
| DIAGNOSTIC | 2 | Partial run, deterministic fixture or incomplete cohort. |
| HOLD | 2 | Public or independent evaluation missed a gate. |
| PENDING_BLIND | 2 | Public gates passed. Independent confirmation is missing. |
| PASS | 0 | Public gates and matching external attestation passed. |
| Receipt rejected | 1 | Inconsistent, invalid or unreadable input. |

## Public evidence

For each question the checker verifies coordinates and category against the pinned corpus, reconstructs every writer record from the original sentence offsets, and checks the entire serialized message hash, UTF-8 size, citations to source spans, omission accounting and recomputed coverage. This replay is limited to immutable UTC fixtures. The controller recomputes the official summary and verifies its raw-results digest. It checks the compatibility receipt for reader and judge identities, model artifact checks, context and positive and negative probes. These records cannot independently prove which weights a server loaded.

A candidate needs 475 correct out of all 500, complete judgments including 30 abstentions, settled zero-cost usage, exact direct passages, valid claim references, and no undeclared shortening or omissions. Both the first input and the final validated writer input must deliver all required messages intact on at least 461 of 470 and all required conversations on at least 466 of 470. Fallback cases receive no final-input credit. The denominators stay fixed. Reader coverage and answer accuracy have separate counters.

Keep one private history directory. Each invocation saves an immutable-by-convention experiment file named by its SHA-256 and an exact protocol descriptor named `<digest>.candidate.json`. Existing files must match. The experiment includes raw, receipt, summary and checker hashes, first and final metrics by category, abstention accuracy, claim support, timing, CPU, memory, token usage, cost, integrity and diagnostics. In a resumed run, process measurements cover the reported process lifetime. The per-row totals include completed rows from prior sessions. Server resource use is outside the runner.

Wrong public answers are tagged by observed evidence deficits, including retrieval, delivery or abstention. Intact evidence alone cannot distinguish entity, temporal, multi-hop and synthesis errors. Such cases remain unresolved until reviewed. To add independently documented public findings set `LAB_REVIEW` to a local JSON file with the run's `resultsSha256` and a `findings` array. Each entry contains a unique zero-based `questionIndex`, the SHA-256 of its supporting local review record as `evidenceSha256`, and one `cause` from `retrieval`, `evidenceDelivery`, `entityResolution`, `temporalReasoning`, `multiHop`, `answerSynthesis`, `abstention` or `unresolved`. Retain the supporting evidence separately. The checker verifies the binding to a judged failure, not the semantic diagnosis. Cause labels never affect gates. Before independent confirmation the reviewer must also inspect the public claim-support judgments and application warnings, then include the SHA-256 of the review record in the top-level `supportAndWarningsReviewSha256` field. Use an empty findings array if no individual causes were adjudicated. The checker requires this attestation for sign-off without imposing a new numerical claim-support threshold.

## Independent confirmation

Give the external evaluator the frozen candidate descriptor and corresponding build, settings and artifact identities under the established evaluation authority. Its SHA-256 covers the exact file including the trailing newline. The evaluator can verify and run that build on its own material without running the public corpus. Use a fresh independently controlled 500-question synthetic cohort, separate from public and development material, and the identical frozen reader, judge and evidence configuration. Keep all examples, answers, labels and diagnostics with the evaluator.

The only accepted external input is an aggregate JSON object with the following exact fields. The evaluator must confirm its file SHA-256 over a trusted independent channel. A digest verifies bytes. The trust in independent selection, privacy checks, freshness and execution comes from the evaluator.

| Fields | Required values |
| --- | --- |
| `version`, `questions`, `judged`, `correct` | 1, 500, 500 and an integer from 0 to 500 |
| `candidateSha256`, `corpusSha256`, `resultsSha256` | Lowercase hex SHA-256 of the descriptor, independent cohort and external results |
| `independent`, `fresh`, `sealed`, `synthetic`, `allCategoriesJudged` | All true |
| `abstentions`, `abstentionsJudged` | Equal integers between 1 and 499 |
| `ownerIsolationChecked`, `revisionEligibilityChecked` | Both true for the same build |
| `privacyRegressions`, `silentClips`, `unreportedOmissions`, `invalidCitations` | Nonnegative counts. Any nonzero count blocks acceptance. |
| `inputTokens`, `outputTokens`, `elapsedMs`, `costMicrousd` | Positive integer totals for tokens and milliseconds, zero cost |

```sh
node --import tsx "$check" "$PUBLIC_RUN" .tmp/lab002/history "$AGGREGATE_FILE" "$CONFIRMED_SHA256"
```

The controller only reads the aggregate after public eligibility. At least 475 independent judgments must be correct. The confirmation file binds the external cohort, receipt and public result hashes and records only the blind pass flag. Reuse with another candidate or public run in this history fails. Protect that history across sessions. Never tune on blind feedback. A failed attempt consumes the cohort and requires a fresh independent validation. No receipt here grants release, deployment or spending authority.
