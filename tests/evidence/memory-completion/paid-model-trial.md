# Paid model trial, 2026-12-27

**Result: failed.** With `gpt-6.2-astra` in place of the local 8B model, 165 of 200 answerable questions pass (82.5%, gate 95%). The questions are the exposed holdout A, so this is development evidence even where a gate passes.

Commit `5c5556e`, all synthetic notes, local search and embeddings unchanged. Every chat call went through the [capped gateway](../../recall-benchmark/paid-gateway.mjs): 1,274 calls, none refused, failed or cut off. Cost **$16.08** at the prices on OpenAI's page, with a $20 stop.

Scored by hand by the evaluator of the first run, with the same strict rubric.

| Gate | Local model, `de0e6a0` | Paid model, `5c5556e` | Required |
| --- | --- | --- | --- |
| Exact identifiers | 51/60 | 56/60 | 99% |
| Vague | 27/45 | 33/45 | 90% |
| Several notes | 21/40 | 29/40 | 90% |
| All answerable | 144/200 | **165/200** | 95% |
| Unanswerable | 17/20 | 20/20 | 95% |
| Valid citations | 216/216 | 218/218 | all |
| Supported claims | 204/216 | 217/218 | all |
| Unsupported relationships | 7 questions | 1 | 0 |

The code differs between those columns. On nearly the same code the automatic score is 171 for the local model and 165 for the paid one, and that score flatters the local model (157 where the hand score was 144). So the paid model alone did not clearly raise the number of right answers; it did cut false claims.

On the 90 development questions the paid model states the facts in 72 of 80 (local model 71) and abstains in 10 of 10. Median answer time on holdout A is 8.5 s, 95th percentile 11.8 s.

## Why it failed

| Cause of the 35 failures | Count |
| --- | --- |
| A correct answer was written and our checks withheld it, wholly or in part | 27 |
| A needed note was not found and the answer abstained | 5 |
| The model misread, was incomplete or was worded too precisely | 3 |

The checks withheld 33 claims. The evaluator found all 33 true and supported. The wording rules were written against the mistakes of the local model.

**What-if, not a result:** with every written claim released, 190 of 200 would pass, exactly at the gate, with vague questions at 38/45 and one unsupported claim still failing theirs.

Run file SHA-256 `1c65cde2744fd8c582c65902f623847d19c41726fa898fca082ce78c938b0228`; development run `1a7e348a9d895adf91f0802253b61ba265e26699fdb16de3a22bd8559a5b2d49`. Both stay on the owner's computer. Holdout B was not opened.
