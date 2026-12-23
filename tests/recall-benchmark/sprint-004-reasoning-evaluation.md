# Sprint 004 public development reasoning evaluation

## Inputs and scoring

Ran only the public 36-note / 20-question development fixture from the separate
Sprint 004 integration worktree. Its corpus and question hashes match the
preliminary Qwen output (`ce2f61b5…a77` and `1e01cfa2…be9c`). The labels below
are the fixture's human-authored `expected` strings and `relevantNoteIds`.
Expected-term coverage and exact phrase matches are mechanical label checks;
they are not substitutes for the manual factual-support review below.

The standalone evaluator is
[`sprint-004-reasoning-eval.mjs`](sprint-004-reasoning-eval.mjs). It selects
`oracle` or `quote` answer modules and `source`, `passage`, `gold-passage`, or
`hints` input conditions. Pass the public PR #78 JSONL with `--baseline` to
score it beside the selected condition. `gold-passage` uses the public judge
note IDs and expected terms to select sentence candidates; it is deliberately
label-informed and is only a diagnostic bound. `hints` uses lightweight proper
name and temporal cue heuristics. Neither variant is production evidence.

## Deterministic oracle comparison

The source and sentence-passage conditions produce the same numbers because
the oracle splits source text into clauses internally. That result shows
pre-segmenting the same text adds no value to this implementation. Heuristic
hints increase relevant-source recall from 15/21 to 17/21. With 40 citations in
each condition, false-source citations fall from 25 to 23, while answer-term
coverage falls. The exact category denominators are shown below.
The label-informed gold-passage condition removes unrelated citations but
still misses cross-clause and semantically phrased answers.

| Category | Questions | Expected terms | Source / passage | Gold passage | Hints | Source recall: source / passage / gold / hints |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Vague | 4 | 15 | 8/15 | 8/15 | 3/15 | 3/4 / 3/4 / 3/4 / 2/4 |
| Ordinary | 5 | 11 | 5/11 | 5/11 | 5/11 | 4/5 / 4/5 / 2/5 / 5/5 |
| Date | 3 | 16 | 8/16 | 8/16 | 6/16 | 3/3 / 3/3 / 3/3 / 3/3 |
| Multi | 3 | 24 | 8/24 | 8/24 | 15/24 | 3/6 / 3/6 / 2/6 / 5/6 |
| Exact | 2 | 8 | 5/8 | 5/8 | 3/8 | 1/2 / 1/2 / 1/2 / 1/2 |
| Partial | 1 | 7 | 5/7 | 5/7 | 2/7 | 1/1 / 1/1 / 1/1 / 1/1 |
| Unanswerable | 2 | 7 | 3/7 | 0/7 | 3/7 | 0/0 / 0/0 / 0/0 / 0/0 |

Across all 20 questions, the source / sentence-passage / gold-passage / hints
conditions have expected-term coverage of **42/88, 42/88, 39/88, and 37/88**;
relevant-source recall of **15/21, 15/21, 12/21, and 17/21**; source precision of
**15/40, 15/40, 12/12, and 17/40**; and complete expected-phrase matches of
**4/20 in every condition**. Correct abstention was **15/20, 15/20, 13/20, and
16/20**. These weak results reject the deterministic oracle as a production
answer path.

The paired PR #78 output has 20/20 rows and scores **46/88** expected-term
coverage, **5/20** exact expected phrases, **11/21** relevant-source recall,
**11/14** source precision, and **11/20** correct abstentions under the same
mechanical scorer. The baseline output and the deterministic variants are
saved as temporary/generated JSONL/JSON only; the runner can regenerate them.

## Preliminary Qwen3-4B output: manual answer and support review

The JSON contains three arms, each with 20 questions. All **60/60 supplied
evidence spans** independently match their source offsets in `title + "\n\n" + body`, and the note/question fixture hashes match.
This establishes exact span validity only. It does not establish that the
answer's claims follow from those spans. The following review checks the
answer text against its actual cited source quotes and the public expected
labels.

| Arm | Fully answers expected label with source support | Partial answer | Materially wrong / contradicted | Malformed / unusable | Uncited absence claim | Evidence-bearing rows |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `rrf-segmented-d50` | 14/20 | 2/20 | 2/20 | 2/20 | 0/20 | 18/20 |
| `reranker-d100` | 15/20 | 2/20 | 1/20 | 1/20 | 1/20 | 17/20 |
| `oracle-sources` | 16/20 | 1/20 | 2/20 | 0/20 | 1/20 | 18/20 |

Columns are fully answered and supported, partial, materially wrong or
contradicted, malformed/unusable, and uncited absence claim, respectively.
For all three arms, every emitted evidence record independently matched its
exact Unicode-code-point span (20/20 evidence records per arm). Rows without evidence do not
count as valid citations. The arm-level support counts use manual review and
count the public expected label as complete only when the response supplies
the requested answer. Partial multi-part responses stay partial even when all
their individual claims are true.

### Concrete findings

- **s11 (RRF):** “Avi no longer does anything” is contradicted by cited note
  `d18`, which says Avi still approves legal notices for Finch. The citations
  themselves are exact.
- **s17 (RRF):** answers June 6 from tentative note `d31`; confirmed note `d32`
  says June 8 and explicitly replaces June 6. This is a stale fact with an
  exact citation.
- **s04 (all arms):** the answer gives the Wren yard but omits the label's
  specific equipment and count: two portable grounds. The exact source is
  `d05`.
- **s08 (RRF and reranker):** identifies the corrected North Mast traces but
  omits that correction is blocked until the replacement clock module arrives
  (`d12`). `oracle-sources` includes that condition and resolves the partial.
- **s13 (RRF and reranker):** the model returns the literal `}` with `unknown`
  disposition and no evidence. The source note `d22` explicitly states that no
  controls quote arrived. `oracle-sources` instead says no notes were provided,
  which is false: a relevant note was supplied.
- **s15 (reranker):** abstains with “temperature is not mentioned,” although
  `d24` states the room stayed at setpoint and the breaker never tripped. Both
  other arms answer correctly from that source.
- **s20 (RRF):** also returns `}`. The reranker abstains in prose; the
  `oracle-sources` arm says the notes contain no relevant information but gives
  no citation. The fixture expects no authorization recorded, so the response
  is directionally right, but the absence claim cannot be checked against an
  attached source span.

The reranker improves on RRF by fixing the stale s17 date and Avi s11 claim,
and it answers s20 in prose. It introduces a false abstention at s15 and leaves
s08 incomplete and s13 malformed. `oracle-sources` repairs s08 and s15, but
regresses s11 by reviving the “Avi no longer does anything” claim, and handles
s13 with the unsupported “no notes provided” assertion. Its s20 absence claim
still has no source citation. Exact spans therefore remain a necessary but
insufficient acceptance measure.

## Limits and next comparison

This is a 20-question public development set, not a sealed evaluation. The
deterministic oracle uses lexical clause matching and does not reason over
paraphrases. The heuristic identity/temporal hints are intentionally simple.
The expected-term scorer ignores word order and does not judge entailment; the
Qwen findings are a separate manual review. The local 4B provider run was not
called by this evaluator. Add its JSONL as `--baseline PATH` once it is ready;
the evaluator reports a mechanical side-by-side, and factual-support review
still needs separate human adjudication.
