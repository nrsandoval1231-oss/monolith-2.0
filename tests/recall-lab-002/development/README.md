# Synthetic answer selection

Run from the repository root after installing the workspace dependencies.

```sh
d=tests/recall-lab-002/development
node_modules/.bin/vitest run "$d/reader.test.ts"
node_modules/.bin/tsx "$d/run.ts"
sha256sum "$d/receipt.json"
```

Two local CPU executions regenerated the same [receipt](receipt.json), SHA-256 `ec0bb525690fb1a34c19b5a9ff54e65f55c07fecdba6e77bb558ea965d1bb697`. The run uses no database, network, model service or external data.

## Experiment

The generator assigns each fictional history an event, its revisions and distractors, then shuffles the notes and labels the expected answer and supporting notes by construction. The train and development partitions have separate random streams, name banks, locations, projects and question phrasings. The runner rejects repeated complete histories and identical questions across splits. There are 800 training histories with 96 distinct prompts and 400 development histories with 95 distinct prompts. Templates recur within a split. Both partitions share the same underlying scheduling task and were available during development.

The reader gets a question and shuffled, dated note texts with opaque numeric source references. Only training labels are used to fit the logistic regression. Its eleven inputs capture lexical match, entity and relation agreement, voice, path compatibility and chronology. Twelve fixed passes minimize binary cross-entropy with weight decay. The hybrid uses those weights on candidates passing the structured checks. The loop compares each challenger with the retained reader on the same development cases and retains strict improvements in grounded answers. Ties favor the earlier, simpler method.

| Reader | Exact answer | Exact answer and supporting notes | Grounded gains / losses against incumbent |
| --- | ---: | ---: | ---: |
| Single sentence lexical extraction | 151 | 147 | — |
| Entity, chronology and manager-to-residence join | 390 | 390 | 243 / 0 |
| Learned path selection | 390 | 390 | 0 / 0 |
| Structured checks and learned ranking | 390 | 390 | 0 / 0 |

Exact answers require identical strings, or a null answer for absent and uncertain cases. Grounded answers additionally require the full ordered set of expected source references. Every citation must match its original source slice and the final quote must contain the answer. These checks do not establish semantic entailment on arbitrary text.

The retained structured reader achieved 290/300 on answerable cases and 100/100 on abstentions. It got 40/50 venue updates and all 50 cases in each remaining category. Ten unseen relocation phrasings left an earlier venue as the most recent parsed fact. The learned reader abstained on these cases instead. These are exploratory measurements. Repeated prompts, limited answer forms and scripted relationships limit generalization.

## Integration limits

Use `answer(question, notes)` from [reader.ts](reader.ts) for the retained structured reader. Each note must represent one already authorized, revision-eligible, contiguous passage with a unique numeric ID and an ISO calendar day. Citation offsets are half-open UTF-16 indices relative to the supplied text. The caller must retain original provenance and verify eligibility again before display.

This research reader expects simple English sentences, single-token capitalized names and a closed world with distinct identities. Its join assumes unique names in the synthetic history. It cannot resolve real-world namesakes, arbitrary time expressions, cancellations or nuanced source attribution. It must stay outside production. No blind data or official benchmark answers enter this experiment.
