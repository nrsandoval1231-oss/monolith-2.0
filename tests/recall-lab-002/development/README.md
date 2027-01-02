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

## Follow-up competition

Run `node --import tsx tests/recall-lab-002/development/compete.ts` after the training command. The [second receipt](competition.json) binds sources, fitted weights, histories, prediction digests and every paired comparison. Private per-candidate predictions, winners and runtime observations survive interruption under `.tmp/lab002/experiments/<manifest SHA-256>`. Repeat the command to continue. For independent regeneration use an empty worktree cache. Keep this directory local and trusted. The test harness reads neither public nor blind scores into this loop.

The [first expansion](https://github.com/nrsandoval1231-oss/monolith-2.0/blob/7795f82/tests/recall-lab-002/development/competition.json) added 240 daily expense histories with duplicate logs, assistant distractors, superseded or conflicting information, and event dates distinct from capture dates. The reader uses integer cents and explicit calendar dates and quotes each selected operand. The scheduling and expense readers together answered 640/640 with the required sources on these templates. The expense reader assumes one reported amount per topic and day. It abstains on conflicting daily amounts. It cannot infer that a missing day had no expenditure or that two equal entries represent separate purchases.

To test sensitivity to wording, change the payment sentence order and paraphrase each question while retaining the key. The earlier reader scored 40/240 on these variations, entirely from abstentions. A new challenger extracts the operation and topic separately and normalizes date placement before computing a result. The original evidence remains unchanged. The initial comparison retains a net improvement, with 40 lexical successes lost when switching to structured reading. Each subsequent round nominates extensions by the remaining development errors, evaluates every applicable one-step combination and retains a strict grounded gain with no paired loss. The loop stops on exhaustion or a plateau. Runtime comparison should use a cold cache.

| Method retained in order | Grounded out of 880 | Paired gains | Losses |
| --- | ---: | ---: | ---: |
| Lexical | 187 | — | — |
| Structured | 470 | 323 | 40 |
| Add first and last recorded values | 550 | 80 | 0 |
| Compose payment requests and normalize dates | 630 | 80 | 0 |
| Add sums and distinct dates | 790 | 160 | 0 |
| Add calendar intervals | 870 | 80 | 0 |
| Recognize relocation predicates | 880 | 10 | 0 |

Check the receipt for per-comparison results. The expense variations reuse 240 source histories and keys, so this development score covers only 640 underlying scenarios. All phrasings were available for development. The grammar, repeated names, small number of topics and narrow counterexamples make overfitting likely. Neither the development sets nor their variations qualify as fresh validation. Additional designs require new development scenarios, comparisons against the retained implementation and a new freeze.
## Quantity and source attribution challenge

The new bank compares 960 generated training histories with 384 development histories. It uses distinct entities, item vocabularies and question wording across partitions. The largest token-set Jaccard overlap between questions was 0.667. Identical complete histories and cross-partition question duplicates are rejected. The development cases share a generator and eight recurring scenario types. The bank has no independent generalization value.

```powershell
$bank = node --import tsx tests/recall-lab-002/development/challenge.ts .tmp/lab002/development
$env:OMP_NUM_THREADS='1'
$env:OPENBLAS_NUM_THREADS='1'
../ml/Scripts/python.exe tests/recall-lab-002/development/rank.py ".tmp/lab002/development/$bank"
```

The CPU environment uses Python 3.12, PyTorch 2.9.1+cpu, NumPy 2.2.6 and scikit-learn 1.7.2. The script fits logistic regression, gradient boosting and a masked attention network with an explicit abstention candidate. Only training labels reach the optimizers. The private directory retains the histories, features, predictions, training configuration, weights, loss history and paired comparisons.

| Method | Exact answer and evidence | Correct source set | Gains / losses against conversational |
| --- | ---: | ---: | ---: |
| Structured | 144/384 | 144/384 | 0 / 0 |
| Conversational | 144/384 | 336/384 | — |
| Logistic | 144/384 | 144/384 | 0 / 0 |
| Boosted | 144/384 | 192/384 | 0 / 0 |
| Attention | 144/384 | 240/384 | 0 / 0 |
| Quantity extraction | 384/384 | 384/384 | 240 / 0 |

The first comparison exposed a common extraction failure. The conversational reader selected the right source in 336 cases but returned whole sentences or the identifier's digits. The new reader excludes the tagged identifier from the number search, checks the speaker and requested item, and abstains on conflicting counts. It received the same development cases used to design it. The original 144/384 result came entirely from abstentions. The narrow challenger needs fresh wording, multi-entity histories and further negative controls before any broader use.

Initial experiment `420284e13229e77bb70bf828cc55a6705c8d51f0f0a1e80e075b49eb7c4b4c41`. Expanded experiment `d8541e690c682d770fb624cdedf499a3f176f02909d407cb0f1909d02f53ab3f`. The clean rerun after normalizing a trailing newline used `629d8a420a92e11914cda96cefbb97c706164872a3d0c7b19cd10a3ff8115455` and reproduced the scores and weights. The repaired source-ID, quantity and checkpoint checks reproduced the scores in `7f971ef66b235cb3e8f65f7068a7750fe72bd97a934c8222dd049d43144ad12c`. The final relation guard uses an explicit count predicate and rejects unrelated shelf, drawer and intention statements. The guarded reader also rejects prices and user recommendations. The final bank digest is `294a9883b5e671fc1d98edb4b1e5dd6f77e4c5e1c0111dc5d34091fc1ed90d47`. Its incumbent predictions and development features are byte-identical to the repaired comparison. The retained attention checkpoint SHA-256 is `d0cac99e4f8d348a4be1d06173962623cec28487789fdde007baf0fb7d23aa32`. The original public reader failures remain in force.

## Local paired reader evaluation

The 25 hand-authored journeys and 75 paired perturbations use a separate disposable monolith_longmemeval_dev_test database and the existing application route. Supply LME_DEVELOPMENT_DATABASE_URL and the verified reader and judge settings. Run node --import tsx tests/recall-lab-002/development/local.ts .tmp/lab002/journeys. Both arms use the same model identities and evidence budget. The extended local research option omits the reader completion-token limit, accepts usage up to the 32K context and gives the application and adapter one hour per request. The challenger additionally bounds individual JSON fields. Original production defaults and the existing public freeze retain their original settings. The paired run records the full synthetic response, judgments, usage and delivery traces. The security and source-validation checks remain active. The perturbations add unrelated conversations and rephrase the request. Report them as repeated measures of the same 25 scenarios. The cloud comparison requires a fresh runtime-specific preflight and calibration before public inference.
