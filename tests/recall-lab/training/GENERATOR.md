# Offline synthetic dialogue generator

Run from the checkout in Python 3.12 with the standard library.

```sh
LC_ALL=C python3 tests/recall-lab/training/generate.py .tmp/training
```

The generator accepts no corpus or model inputs. It uses separate seeded pseudo-random streams for 1,200 training, 250 development and 250 sealed examples. Keep the sealed file out of feature extraction and tuning. Save the hashes from `generator.json` before model selection. That receipt includes the source hash, version, seed, per-partition case counts, rejected duplicates and JSONL file hashes. Regeneration overwrites these generated files.

Each question asks about an event involving a person and an activity. The evidence can concern the venue, start time or number of staff. Twelve days of conversation each contain two exchanges. Each exchange pairs an owner's arrangement with a distinct assistant counterproposal. A matching arrangement can appear in either exchange. Distractors can share the person or activity. Matching multiple prior arrangements gives distinct values for every attribute. Item order comes from weighted query term overlap plus seeded Gaussian noise. The ranking function receives only the question, candidate days and turns, and random stream. Turn lengths vary with optional context, and the caller computes a shared budget from the serialized cost estimate.

Each line has `question`, ranked `items` containing ISO `day` and four `turns`, and evaluator labels in `positives` as zero-based item and turn coordinates. Only the first two fields may reach a selector. Labels represent evidence to deliver, with these rules.

| Intent | Required material |
| --- | --- |
| Owner | The matching owner statement |
| Advice | The matching assistant proposal |
| Exchange | Both the arrangement and counterproposal |
| Latest | The last matching owner statement by day |
| List | All matching owner statements across two to four days |
| Relative | The matching owner statement the day before an explicit date |
| Change | First and last matching owner statements, excluding the intermediate revision |
| Absent | No matching exchange and no positive labels |

## Separation checks and limits

Every bank has distinct people, activity phrases, venue names, owner and assistant templates, incidental details and question templates. The generator aborts on overlap within any of these fields across banks. Before admitting a row it checks both the question alone and the ordered dialogue text alone against all earlier accepted rows, including other partitions. It case-folds and tokenizes words, ignores punctuation, rejects exact normalized duplicates, and rejects word trigram set Jaccard similarity of at least 0.8. Integer bitsets encode every distinct trigram without collisions. These checks operate on whole questions and histories. Reuse of individual phrases and turn templates within a partition is deliberate.

The banks share scheduling semantics, task types and generation logic. This is a controlled evidence-selection test. It cannot establish recall quality on naturally written notebooks, quality of generated answers or abstention accuracy. The synthetic seal is procedural. Anyone with source access can regenerate it.

For a future frozen candidate, a separate evaluator can precommit a new integer seed and produce a single additional 250-row holdout from the reserved fourth activity bank.

```sh
LC_ALL=C python3 tests/recall-lab/training/generate.py .tmp/future --fresh-seed "$PRECOMMITTED_SEED"
```

This writes only `fresh.jsonl` and a new receipt. The duplicate check in this mode covers rows of that run and the static bank separation. It does not read previous datasets. Once this bank has informed changes, changing the seed alone cannot restore independence. Add a new bank or obtain new external evidence before another confirmation.
