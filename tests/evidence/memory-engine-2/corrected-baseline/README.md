# Corrected Universe retrieval baseline

This folder freezes the corrected deterministic benchmark for PR #71. `fixture.json` is the shared input for before and after runs; `run.mjs` is the shared disposable PostgreSQL/pgvector harness. It creates separate owner scopes for the original and renamed projects and duplicates only neutral decoys into both scopes. Reported source labels are sorted, query ordering is frozen, and the fixture model's token-hash vectors are deterministic.

Run from repository root with Docker available:

```powershell
node --import tsx tests/evidence/memory-engine-2/corrected-baseline/run.mjs
```

The default output is a new `run-result.json`. The runner refuses to overwrite existing receipts. To collect the integrated after receipt from the same exact inputs and harness, run:

```powershell
node --import tsx tests/evidence/memory-engine-2/corrected-baseline/run.mjs after.json
```

The run asserts that all 18 persisted memory quotations equal their intended fixture body and their stored Unicode-codepoint range, while query citations are independently checked against persisted capture text and intended body. Temporal source dates remain inside each body and are queried in both isolated project universes. The literal compound question is frozen in the fixture.

The original `tests/universe-baseline-result.json` and
[`original-receipt.superseded.json`](original-receipt.superseded.json) preserve the
defective input's historical evidence. The [before](before.json) and
[after](after.json) receipts below used the same corrected fixture and runner.
The baseline ran on main `d96eeb5` and repeated with identical query results.
Each receipt records its exact runtime SHA. All data and embeddings were synthetic.

| Measure | Before | After |
| --- | ---: | ---: |
| Query cases meeting all source expectations | 16/26 | 20/26 |
| Expected sources retrieved at five | 18/34 | 30/34 |
| Exact source citations | 23/23 | 35/35 |
| Persisted quotes matching the intended body span | 18/18 | 18/18 |
| Temporal sources retrieved | 4/4 | 4/4 |

Quality targets in the [PRD](../../../../docs/PRD.md#91-memory-evaluation-contract) remain unchanged. The source score does
not judge whether the answer resolves the question. The exact compound question
returns all three project sources and explicitly leaves both the relationship
and the overlap unestablished. The renamed intersection case also returns its
three source passages and explicitly reports missing overlap evidence. Each
temporal answer cites both dated versions. The detailed receipt contains each
answer part, its citation positions and its supported flag.

| Remaining case | Miss or unexpected source | What the passages establish |
| --- | --- | --- |
| Responsibility overlap without antecedent | Missed Obelisk, Orloom and Foxglove | The standalone pronoun has no supplied prior question. The runtime abstains. |
| Counterfactual | Missed Foxglove | Foxglove's note establishes its role. The fixture supplies no consequence of failed verification. |
| Broad abstention | Unexpected Ambiguous | A note about unclear Alex identities is not a note about unclear responsibilities. |
| Held-out verification paraphrase | Unexpected GitHub and Orloom alongside Foxglove | GitHub is an evidence store and Orloom is an executor. Neither passage establishes independent verification. |
| Ambiguous name | Unexpected GitHub | The passage mentions reviews. It gives no identity or owner for the requested role. |
| Renamed execution paraphrase | Unexpected Cinder alongside Borealis | Cinder verifies work. Borealis is the executor. |

## Connection evidence

- **Explicit delegation.** “Aster delegates authorized engineering missions to Beryl.”
  and “Beryl executes authorized engineering missions delegated by Aster.” establish
  the Aster → Beryl direction in the persisted worker regression.
- **Inferred complementary responsibilities.** “Aster governs portfolio resilience
  and authorizes restoration planning.” and “Beryl implements portfolio resilience
  through restoration planning.” support a reviewable suggestion for the exact
  shared objective. Different basin qualifiers, contradictory clauses, and quoted
  statements attributed to another subject do not qualify.
- **Speculation and owner review.** Speculative adjudications are withheld from
  the graph. Inferred links remain suggestions until owner confirmation. Rejected
  links stay out of recall and survive reprocessing. Canceling a job during
  embedding also prevents a new adjudication request.

Selective adjudication is opt-in through the trusted worker environment
(`MODEL_RELATIONSHIP_ADJUDICATION=true`) and requires consent and the configured
monthly budget. The synthetic worker regression uses an injected model. Live-model
answer quality, human-judged connection precision, suggestion usefulness and
archive-scale latency remain unverified.

