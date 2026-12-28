# Memory completion evidence

All data is synthetic. No live notebook, paid model, deployment or production data was used.

**Latest: the answer path was rebuilt on December 27, 2026 and is not accepted either. See [evidence-first results](evidence-first.md). Everything below describes the path it replaced.**

**Result: the accuracy gates are not met. Recall from original notes stays off by default and must not be promoted.**

## Independent sealed evaluation

Frozen candidate `de0e6a0673a985523c6a17b63c560c5125a742af`, holdout A, one pass, no errors. A separate agent wrote the 546 notes and 220 questions, sealed them by hash before the freeze and scored every answer by hand.

| Gate | Result | Required | |
| --- | --- | --- | --- |
| Exact identifiers | 51/60 (85.0%) | 99% | Fail |
| Vague clues | 27/45 (60.0%) | 90% | Fail |
| Several notes | 21/40 (52.5%) | 90% | Fail |
| All answerable | 144/200 (72.0%) | 95% | Fail |
| Unanswerable | 17/20 (85.0%); full abstention 16/20 | 95% | Fail |
| Valid citations | 216/216 | all | Pass |
| Claims supported by the cited note | 204/216; by the quoted passage alone 193/216 | all | Fail |
| False or unsupported claims | 12, in 11 questions | 0 | Fail |
| Unsupported relationships | 7 questions | 0 | Fail |

Ordinary 24/30, temporal 16/20, follow-up 5/5. No deleted text was shown and no superseded text was shown as current. The [scores](../../recall-benchmark/holdout-a-exposed/score.json) and the [judgement of every question](../../recall-benchmark/holdout-a-exposed/judgements.jsonl) are kept. The set is now development data and can never again support an independent claim.

Hashes: corpus `34bcd133372c5f20f83ef6597dd8dbd6e802b7000dbee16c17b6a9c12a5d60ec`, questions `a57ac7fdab5535ca84fb346bca77b2cb0138fe9841e325609f724c5cd18e0cba`, key `c33191c9ecfb3587407f136117c61593e8d0c29dfccbca4505e3d0108036a08f`, run `9524513b82b53d61121c0025b7a324bb40ba3965be35e28f7ac705ff7c121dc4`.

## After the failure

20 of the 56 failures were correct answers withheld by our own rules. Those rules were corrected and reviewed.

| Development measurement | `de0e6a0` | Current rules |
| --- | --- | --- |
| Exposed holdout A, automatic score | 157/200 | 171/200 |
| 90-question set, facts and citations | 70/80 (at `ad7b04b`) | 71/80 |
| 90-question set, abstention | 10/10 (at `ad7b04b`) | 10/10 |

These are **not independent**: the rules were changed after reading these questions. The automatic score is generous; it gives 157 where the evaluator gave 144. The current rules were measured at `be4134e` with the wide scan switched off. The final commit differs from that by three narrow rule fixes that change no count in the labelled claim sets.

## Why this is a plateau

- **Search:** the notes needed were in front of the model for 185 of 200 exposed questions. Most of the others share no wording with the question.
- **Checking:** the local 8B model gives about 99% confidence to most of its own false claims and vetoes some correct ones. Two forms of a separate relevance check caught 0 of 6 answers about the wrong thing.
- **More context:** showing it more notes found more sources and lowered answers from 71 to 64 of 80, so that change was removed.

## Second sealed set

Holdout B (538 notes, 220 questions) was written by another independent author and is unopened by the builder. It is reserved for a candidate that could pass. SHA-256: corpus `a6323d6c662310ebbb3e414164966594cc8bfe79b8dec997f0c58f31070b4c79`, questions `bb554e0e90153cf17e1c06c1eeb4b7ba4911c649936edcf4f172ccf35e33d544`, key `f639cc6e2895f07ec38eb122c167d64c5f18744483d563ca0eb52be7ae3d5555`, scoring `908b34491737148a890e9e012bb8ecfa9e65117567a04ddccd0e263ff335bccc`. Promotion needs two fresh passes, so a third set will also be needed.

## Verification of `e94bb49db18e33416d2f0b54842c9ff536f1dc32`

| Check | Result |
| --- | --- |
| Linux: types, full test suite, restore drill | Pass, 987/987 tests, 40/40 restore checks |
| Windows: `verify:fast` | Pass, 94/94. The full suite has four known failures there, in the Linux backup and restore scripts |
| Browser: standard, intelligence, canonical, pilot, CSP | 168, 24, 6, 8 and 1 passed |
| `test:retrieval`, `test:intelligence:acceptance`, `test:pilot:acceptance`, `test:restart` | Pass; the pilot's real-provider gate stays blocked |
| GitHub `verify` | Pass |
| Frozen benchmarks, measured on `de0e6a0` | 24/24 and 25/26, not repeated; only the claim checks changed since |
| User journey, real local models, desktop and phone | **30/36 steps**, [receipt](journey.md) |

The first standard browser run failed 122 tests because a leftover development server with a stopped database held the test port. With that server stopped, all 168 passed.

**Journey failures.** The question that needs two notes fell back to showing passages on both screens, and the citation and follow-up steps depend on it. On `de0e6a0` the same journey passed 34 of 36. Asking the question six times in isolation, `de0e6a0` withheld its correct answer six times and `e94bb49` answered six times, five of them in part. The model check gave "The utility service was delayed and is now expected in September 2026" a probability of 1.2% although both notes say it. This is the unreliable check described above, met in the main journey.

## Speed and cost, local RTX 5060 8 GB

Answers take 15 s at the median and 29 s at the 95th percentile. Indexing 546 notes took about 99 s, and full processing about 5 s a note. Provider cost is zero. From measured use, and with the example prices in `.env.example`, a hosted model would cost roughly $0.10 to $0.16 a question; those prices were not checked against a provider.

## Screenshots

Eight were taken on `e94bb49`: Home, the failed two-note step, Remember after a correction and Explore on desktop; Home, an offline draft, Remember and Explore on a phone-sized screen. New images are not committed (D013). Their hashes are in the [manifest](../png-sha256-manifest.json), and the files stay on the owner's computer.
