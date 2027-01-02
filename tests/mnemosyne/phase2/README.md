# Phase II application comparisons

**HOLD.** The in-process variant E route uses the application, a disposable PostgreSQL database, fixture dependencies and a substituted writer. The reader sees only the question and delivered lines. All cases here are synthetic, exposed development material. No independent semantic score exists. Production defaults stay unchanged.

## Reproduce

Use Node 24 with npm ci, Python 3.12 and the separate learning CLI on the Python import path. Follow the [database restrictions](../README.md) for a fresh, disposable mnemosyne_app_test database. Use no private notebooks. Run from the repository root. Set OUT to a new absolute directory outside the checkout. The study uses a single loopback llama.cpp server for the experimental reader on port 18764 with Qwen3-4B-Instruct-2507 Q5_K_M, 4096 context, one slot, GPU offload and two CPU threads. Verify the local model file before passing its SHA-256 as MODEL. The server does not attest its weights. Never attach a remote provider. The deterministic readers do not need inference.

~~~sh
python -m unittest discover -s tests/mnemosyne
python -m unittest discover -s tests/mnemosyne/phase2
node node_modules/vitest/vitest.mjs run tests/mnemosyne
mkdir -p "$OUT"
python tests/mnemosyne/bank.py --seed 6217 --count 102 > "$OUT/bank.json"
python tests/mnemosyne/transfer.py --seed 4428 --count 51 > "$OUT/transfer.json"
P=tests/mnemosyne/phase2
MODEL=66713ce35a58a82fe87642d4ec13425bf9b9a46800fff5c49a665ef5701439dc
python "$P/sweep.py" "$OUT/bank.json" "$OUT/audit" "$MODEL" retain-arithmetic stock-grounded stock-local retain-grounded
python "$P/campaign.py" "$OUT/bank.json" "$OUT/audit" "$OUT/audit-study"
python "$P/sweep.py" "$OUT/transfer.json" "$OUT/audit-transfer" "$MODEL" retain-arithmetic stock-grounded stock-local retain-grounded
python "$P/campaign.py" "$OUT/transfer.json" "$OUT/audit-transfer" "$OUT/audit-transfer-study" --transfer "$OUT/audit-study/summary.json"
~~~

Resume by repeating the commands with the same inputs and directories. Completed arms are hash checked. Partial outputs are preserved and the interrupted arm starts over. A changed bank, model or source requires a new run directory. Archive the entire output directory including the exposure record. Repeated measurements during tuning score the same cache. GPU results and elapsed times can vary. Keep transfer out of the search. Never use this harness for protected evidence.

## Decisions

The original nine-arm comparison at 139fb78 used retain-grounded, stock-grounded, stock-symbolic, stock-statistical, stock-neural, stock-local, stock-hybrid, retain-local and retain-hybrid. The lightweight neural ranker uses generated relevance labels separate from both banks. The minimal-path study at b79c8ec used retain-minimal, stock-minimal and stock-local. The final four-arm comparison above used 7d82d4f. Use the campaign adapter from b79c8ec or later for cached scoring. All stock arms use the existing display filter. Retain arms preload a test-only hook requiring the strict judge and eligible lines on already cited items. The arithmetic arm limits this change to calculated answers.

A strict pass requires intact delivery, valid generation and either a correct unknown or the normalized reference answer with validated citations covering each entire required turn and no unrelated turn. An exact key match cannot detect every unsupported claim. A paraphrase can miss. Invalid replies and excess abstentions stay in the denominator. The final run also exports source offsets and quoted spans.

| Final arm | Development | Exposed transfer |
|---|---:|---:|
| Local writer | 25/102 | 15/51 |
| Computation and graph | 39/102 | 16/51 |
| Keep all eligible proposed premises | 85/102 | 11/51 |
| Keep calculation premises | 61/102 | 21/51 |

Calculation retention gained 36 with zero losses on development. On transfer it gained seven and lost one. This fails the paired regression gate. Broad retention added unrelated evidence. The shortest-path alternative missed important conditions and had one invalid development response. Next test independently justified premise selection on newly authored development conversations. Do not treat reused banks as holdouts.

## Phase III · exposed speaker comparisons

The test harness adds temporal graphs, composition, verification, compact and statistical routing, and offline generation replay. The first-stage router uses separate synthetic training examples. Keep the loopback and disposable database restrictions above. On the exposed film set the 4B router scored 22/51 against 21/51 for calculation retention. The 23/51 eligibility alternative raised invalid outputs. New dialogues exposed false abstentions. No change qualified for promotion.

From the repository root, use a fresh OUT directory and the verified 4B MODEL from above. The first two commands create exposed development banks. The source audit reads synthetic input from stdin and does not rewrite application input.

~~~sh
python tests/mnemosyne/challenge.py --seed 43357 --count 51 > "$OUT/dialogue.json"
python tests/mnemosyne/role_pairs.py --seed 73129 --count 24 > "$OUT/pairs.json"
node --import tsx tests/mnemosyne/phase2/role-audit.ts < "$OUT/pairs.json"
python tests/mnemosyne/phase2/sweep.py "$OUT/pairs.json" "$OUT/paired" "$MODEL" retain-arithmetic retain-router retain-eligible
node --import tsx tests/mnemosyne/phase2/control-report.ts
~~~

The last command deliberately returns 1 when any control fails. The rejected source-only rule missed an instruction and rejected three benign examples among 21 controls. The stock source filter flagged all overlapping sentences for 44/48 assistant turns and 0/48 user turns. The matched route study at e4eee9e kept content fixed and switched required roles. For each of three readers all 48 inputs delivered intact evidence, yet complete required citations occurred on 19/24 user cases and 0/24 assistant cases. Strict passes were 5/24 and 0/24. Other role-dependent stages could contribute. Keep this separate from the source diagnostic and from any independent acceptance claim.

Linux npm run verify passed 928 tests and the build at efd8069. The two Python discovery commands passed 51 and 74 tests. The isolated development verdict is HOLD.

## Two-claim development experiment

Use a fresh OUT and the same verified 4B server and isolated database described above. Two exposed generators cover eight synthetic domains. The second uses different wording and a legitimate literal null value. Its question forms were inspected during parser development. Neither bank is sealed. The labels stay outside reader input. The claim tools run only after all route receipts have been written.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/claims.py --seed 9183 --labels "$OUT/set.labels" > "$OUT/set.json"
python tests/mnemosyne/claim_transfer.py --seed 83019 --labels "$OUT/transfer.labels" > "$OUT/transfer.json"
for b in set transfer; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b" "$MODEL" retain-arithmetic stock-decompose stock-extractive
  for a in retain-arithmetic stock-decompose stock-extractive; do
    python "$P/claim_audit.py" "$OUT/$b.json" "$OUT/$b.labels" "$OUT/$b/$a.jsonl"
    python "$P/claim_review.py" "$OUT/$b.json" "$OUT/$b.labels" "$OUT/$b/$a.jsonl"
  done
done
~~~

At 916cd5c the 24-case comparison ran retain-arithmetic, stock-decompose, retain-grounded and retain-decompose. At ec89ca0 the commands above compare a repeated reference, separate subquestions and minimal extractive citations. The first study and the two later studies together measured 216 route outputs, including retries within each response's usage. The separate subquestions improved literal value recovery from 28 to 37 of 40 on the first bank and decreased it from 26 to 22 of 28 on transfer. A phrase appearing in a quoted source does not prove its role or meaning. The strict keys retain their original punctuation and full-sentence requirements, while the reader requests short answers. These format differences can fail correct paraphrases.

The extractive reader passed 5/24 and 3/16, all from correct abstentions. Three invalid results on the first set and an additional false abstention on transfer block promotion. No gates changed. The transfer bank's full-sentence answers and the first bank's short answers are unsuitable for direct cross-bank ranking. Linux verification passed 928 tests and the build at ec89ca0. Python discovery passed 57 and 92 tests.

## Separately cited claims

Use the same verified 4B loopback server, disposable database and new OUT directory. The reader sees the question and delivered lines. Keep evaluator labels separate. These three synthetic banks are exposed development data.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/claims.py --seed 9183 --labels "$OUT/initial.labels" > "$OUT/initial.json"
python tests/mnemosyne/claim_transfer.py --seed 83019 --labels "$OUT/transfer.labels" > "$OUT/transfer.json"
python tests/mnemosyne/binding_cases.py --seed 57521 --labels "$OUT/fresh.labels" > "$OUT/fresh.json"
for b in initial transfer fresh; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-routes" "$MODEL" stock-extractive stock-atomic
done
~~~

Both readers use the same subqueries and extractive answers. The second binds each answer to the corresponding evidence item. The route validates the binding union and records the final claim texts, support flags, passage numbers and covered source turns. Compare proposalHashes in order across all attempts to detect differences before application judgment. The hash excludes the grouping being tested and token timing. A difference prevents attributing a change solely to separate citations. Keep every row in the scoring denominator.

At 2aeade9, all 112 routes delivered intact evidence. Of 56 pairs, 55 matched on every proposal. The sole strict improvement came from an unmatched abstention. Two masked AI reviews found no gain in fully supported answers. Unrelated cited turns increased from 16 to 33. All 16 new cases required both speakers, and none of the 12 answerable ones had complete required citations. Reject the candidate. No production changes. Linux verification passed 929 tests and the build. Python discovery passed 59 and 94 tests.

## Speaker layout comparison

Use only synthetic fixtures and the existing isolated database and verified local 4B server. Run the preceding separately cited claims generators for initial, transfer and fresh. Keep labels outside inference. Add the balanced set, then use a distinct output directory for each pair.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/provenance_cases.py --seed 48291 --labels "$OUT/balanced.labels" > "$OUT/balanced.json"
for b in balanced fresh initial transfer; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-layout" "$MODEL" stock-transcript stock-provenance
done
node --import tsx "$P/provenance-report.ts"
~~~

The last command deliberately exits 1 if any control fails. The final guard caught 36 unsafe fixtures and blocked seven benign ones. The earlier version missed a split directive. Both arms preflight the complete synthetic cohort and fail closed on rejected input. Never use the constructed headers as trusted identity or a reason to relax production filtering.

At 380efab the first two banks used one turn per source. At d2915e1 the other two retained mixed-turn sessions. Both arms project only delivered content for the same reader, and the stock application judges the resulting claims. Check projectedHashes and proposalHashes on every attempt, omittedItems, citation spans and unrelated turns. Across all 80 pairs, every hash sequence matched, no items were omitted and all evidence was delivered. Two masked AI reviews agreed on 12 → 47 fully supported responses among 60 answerable cases. Correctness stayed 64/80 and strict passes stayed 17/80, all abstentions. Formatting changes citation boundaries as well as speaker labels. The exposed cases do not establish transfer or safety. All four comparisons remain on hold.

## Selecting immutable source lines

Use the same isolated test database, synthetic fixtures and verified local 4B model as the speaker comparison. Both new readers use the provenance layout and the stock application judge. The joint reader selects a list of source indices or null. The second explicitly judges each question as supported, absent, ambiguous or outdated before copying any lines. Each unsupported slot requires abstaining on the whole request. Both validate response structure and bind text to source indices. No notebook content or protected evaluation examples are permitted.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/span_cases.py --seed 89419 --labels "$OUT/distractors.labels" > "$OUT/distractors.json"
python tests/mnemosyne/claim_transfer.py --seed 83019 --labels "$OUT/transfer.labels" > "$OUT/transfer.json"
for b in distractors transfer; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-joint" "$MODEL" stock-provenance stock-span
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-slots" "$MODEL" stock-provenance stock-slot
done
~~~

Use 5aaf0a2 and fd01077 respectively for the exact experimental code. A later change normalizes the final line ending in four Python files. Keep output folders separate. Check first projected inputs and all retries separately. The first inputs matched for every pair. Full sequences matched on 31/40 and 35/40 because the application can retry.

Two masked reviews per study agreed on 27, 22 and 30 correct answers respectively for the repeated reference, joint selection and separate support decisions. All ten errors for the latter were on two-part questions handled as one. The strict count increased from 4 to 26, with six semantic gains and three semantic losses. Copying full sentences can improve exact-key matches without improving comprehension. All 40 cases remain in the denominator. No production eligibility. Verification included 945 tests and the build on Linux. Python discovery passed 64 and 108 tests.

## Segmentation and introduction controls

Keep the slot reader frozen. Use only the synthetic data and disposable database described above. Generate distractors and transfer as in the preceding section. Use dfce186 for the first comparison and 5083359 for the second. Start each sweep in a new output directory with the verified local 4B model.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/segment_cases.py --seed 731903 --labels "$OUT/new.labels" > "$OUT/new.json"
for b in distractors transfer new; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-segments" "$MODEL" stock-slot stock-segment stock-modelsplit stock-blend stock-isolated
done
python "$P/segment_controls.py" > "$OUT/single.jsonl"
for b in distractors transfer; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-boundary" "$MODEL" stock-slot stock-joined stock-preserved stock-segment
done
~~~

The joint reader uses the same schema and evidence. Deterministic segmentation parses question boundaries, modelsplit asks the local model to select a proposed boundary and blend consults it only when deterministic splitting fails. Isolated reranks the already delivered evidence lexically per question, runs each decision separately and remaps indices to the original passages. It does not perform separate database retrieval. All affirmative answers copy source lines with individual citations. Joined removes the introductory sentence but presents one request. Preserved splits without dropping the prefix. Both counterfactuals require exact suffix alignment.

Masked review found 30/40 for the original control, 30 joined, 39 preserved and 40 for deterministic splitting. Full citation support improved from 23/32 to 32/32. On the 20 new cases, the hybrid reached 9/20. The generator confounds style and missingness. The 16 single-question controls did not reach model inference, so they test preliminary screening only. Preserve all errors. The original concurrent run timed out in the hosted budget migration test. Final isolated Linux verification passed 946 tests and the build with unchanged timeouts. No production activation.

## Request planning and independent query probes

Use the isolated setup and local model described above. The two generator versions differ. At 426c203 create the first crossed bank. Concatenate the distractors and transfer JSON arrays in that order to produce original.json. Keep all labels separate. Use the previous 20-case new.json unchanged.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/plan_cases.py --seed 935022 --labels "$OUT/first.labels" > "$OUT/first.json"
for b in first new original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-planning" "$MODEL" stock-blend stock-partition stock-planner stock-cascade
done
python "$P/plan_controls.py" > "$OUT/single-plan.jsonl"
~~~

At d79afae regenerate with balanced speaker attribution. All four phrasings now share the same history for each scenario and answerability condition, as in the first bank. The two sets have different speaker assignments. Compare only within each run.

~~~sh
python tests/mnemosyne/plan_cases.py --seed 935022 --labels "$OUT/balanced.labels" > "$OUT/balanced.json"
for b in balanced new; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-joint" "$MODEL" stock-blend stock-joint stock-probed
done
~~~

Joint inference selects request count and source bindings from the full question. Probed makes independent application calls for recognized parts, intersects their returned lines with the full question’s delivery by exact text, date and speaker, skips ambiguous matches and remaps indices into the original citations. Probe-only passages cannot enter the final response. The historical projectedHashes precede filtering. Future finalInputHashes cover the actual payload. Neither stored output nor source evidence was rewritten.

Masked review found 36/48 correct against 21/48 and 18/20 against 9/20. The two probe comparisons added 64 database subqueries and zero net correct answers versus joint inference. Six and one paired losses respectively block any promotion. The joint reader has not yet repeated the original 40. Python discovery passed 70 and 150 tests.

Linux typecheck and the build passed. The full suite passed 952/953 twice after fixing Python command selection. The monthly hosted-budget migration exceeded its five-second timeout. All 24 tests in that file passed separately with unchanged limits. The aggregate gate remains open. Monolith Python passed 70 and 150 tests. The dashboard rendered at 390 and 1440 pixels.

## Selective retry and source selection

Use the same isolated local model and disposable application database as above. At caffb18, keep balanced.json and original.json from the previous section. The new bank crosses six synthetic histories with four question forms and two answerability conditions. Store labels outside reader input.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/gate_cases.py --seed 780311 --labels "$OUT/gate.labels" > "$OUT/gate.json"
for b in gate balanced original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-routing" "$MODEL" stock-blend stock-joint stock-gated stock-repair
done
~~~

At bc88908 reuse all three banks and write fresh output directories.

~~~sh
for b in gate balanced original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-index" "$MODEL" stock-joint stock-indexed stock-indexedgate
done
python "$P/index_controls.py" > "$OUT/index-single.jsonl"
~~~

On the earlier crossed questions, retrying malformed outputs reached 43/48 reviewed correct versus 37/48 for joint selection. On fresh scenarios both scored 39/48, with four gains and four losses. Fully supported answers fell from 18 to 17 of 24 there. Both preserved 40/40 on the original questions. Forcing source numbers eliminated invalid outputs but the gated variant fell to 13/40 with 25 false abstentions. All challengers rejected.

These are exposed synthetic development results. Each 48-row bank has only six distinct scenarios. No independent certification, promotion, merge or deployment. The full Linux checks passed at both experiment revisions (955 and 957 tests plus typecheck and build). Monolith Python passed 73 and 161 tests.

## Qualifier sensitivity

At b7b3d55 use the same isolated database and pinned local reader as above. Reuse gate.json and original.json. The scope reader adds deterministic name, date, speaker and correction hints and changes instructions. The comparison tests both changes together. No excerpts are dropped by the annotation step.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/scope_cases.py --seed 27411 --labels "$OUT/scope.labels" > "$OUT/scope.json"
for b in scope gate original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-scope" "$MODEL" stock-joint stock-contrast stock-scope
done
python "$P/scope_controls.py" > "$OUT/scope-single.jsonl"
~~~

Across 24 matched pairs the joint reader, contrastive prompt and lexical hybrid got both endpoints right on 8, 2 and 2 pairs respectively. All three failed on 13 of the same 48 questions. Next test independent verification of each proposed claim against the requested entity and time.

Each reader missed all 12 unknowns after a year change. The 12 rows cover only three scenarios, and question order differs from the entity group. This finding warrants a controlled follow-up.

On the 48 new questions the three readers scored 29, 26, 24. On the earlier 48 correction questions the scores were 39, 24, 17, and on the original 40 they were 40, 40, 34. Both alternatives were rejected. Results are exposed development diagnostics with six scenarios per crossed bank. No independent certification, merge or deployment.

Linux typecheck, 958 tests and build passed. Monolith Python passed 75 and 165 tests. No production defaults changed.

## Independent source checks

At d120e3e use the isolated setup above. Reuse scope.json and original.json. Keep labels outside the reader. The two variants run the same joint planner and check selected evidence before rendering. The application can invoke the reader again after a veto.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/bound_cases.py --seed 44711 --labels "$OUT/bound.labels" > "$OUT/bound.json"
for b in bound scope original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-bound" "$MODEL" stock-joint stock-yearcheck stock-bound
done
python "$P/bound_controls.py" > "$OUT/bound-single.jsonl"
~~~

At 9913d78 run python tests/mnemosyne/bound_probe.py separately. This passes the correct choice directly to the verification step without inference. It measures false rejections only. The additional reviewer counterexample is separate from the 24 controls.

The joint reader, year check and combined year and name check scored 29, 36, 45 of 48 on fresh development questions. They passed all four conditions in 1, 3 and 10 of 12 matched groups respectively. Both checks discarded three valid proposals in 24 offline controls.

On the earlier 48 qualifier questions they scored 29, 42, 44. On the original 40 they scored 40, 40, 37. The new bank covers six scenarios with two phrasings each. Extra correct abstentions alone cannot advance a candidate. A report title can contain a different year from its publication date, and a named answer can look like a competing subject. Both checks remain experimental.

Linux typecheck, 959 tests and build passed. Monolith Python passed 77 and 170 tests. No independent certification, production change, merge or deployment.

## Subject and event dates

At add7438 use the isolated setup above with bound.json and original.json. Keep labels separate. The verifier checks the same joint source proposals with explicit event-year expressions and shared two-word phrases.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/rolebind_cases.py --seed 59573 --labels "$OUT/rolebind.labels" > "$OUT/rolebind.json"
for b in rolebind bound original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-rolebind" "$MODEL" stock-joint stock-bound stock-rolebind
done
python "$P/rolebind_controls.py" > "$OUT/rolebind-single.jsonl"
python tests/mnemosyne/bound_probe.py --rolebind > "$OUT/rolebind-positive.json"
~~~

At b0d46be run python tests/mnemosyne/rolebind_probe.py to reproduce the additional reviewer challenges. Offline probes supply a proposed source directly. They are excluded from application results.

The joint reader, earlier verifier and role-aware verifier scored 36, 39, 44 of 48 on fresh development questions and 40, 37, 40 of 40 on the original set. The new verifier kept every supplied correct choice on 24 exposed controls but failed three separate reviewer probes.

On the previous 48 qualifier questions the scores were 29, 45, 45. The new experiment crosses six scenarios with four evidence conditions and two capitalization variants. Wrong dates can still be assigned to the wrong subject or event. Shared wording can still make an answer look like a competing subject. No independent acceptance, promotion, merge or deployment.

At add7438 Linux verification passed all 960 tests, typecheck and build with the disposable verification database set to UTC. The earlier Chicago run failed one unrelated retry timing test shortly after midnight. Its isolated rerun also failed locally and all 26 file tests passed in UTC. Monolith Python passed 79 and 173 tests.

### Request count controls

At 4affb9e, coordination.py and coordination_baseline.py under tests/mnemosyne expose predicts_pair(question). Compare against segment and partition on coordination_controls.json. Each new detector and the 32 controls were written separately. The lexical heuristic detected eight of 16 dual requests, the head list zero. Neither split any of the 16 single requests. Both missed all seven one-claim errors on the two qualifier banks. Neither is connected to production. Run python -m unittest discover -s tests/mnemosyne for the 84 passing Python checks, including the new components.

## Counting before evidence selection

At 1633bb7 use the same isolated setup and previous rolebind.json, bound.json and original.json. The count is estimated from the question only. A prediction of one delegates to the role-aware reader. A prediction of two constrains the decoder and rejects duplicate affirmative line IDs. Count traces are recorded per writer attempt.

~~~sh
P=tests/mnemosyne/phase2
python tests/mnemosyne/count_cases.py --seed 59121 --labels "$OUT/count.labels" > "$OUT/count.json"
for b in count rolebind bound original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-count" "$MODEL" stock-rolebind stock-countsyntax stock-countmodel
done
python "$P/count_controls.py" > "$OUT/count-single.jsonl"
python "$P/count_controls.py" --questions > "$OUT/count-questions.jsonl"
~~~

At 10a743f run python tests/mnemosyne/count_shared_probe.py to check supplied source choices without live inference. The probe supplies count two for the model path and uses simulated usage metadata. Do not add it to application accuracy or inference totals.

Counting requests with a separate model call corrected four of the seven previous one-claim failures. Two became invalid responses and one remained incorrect. Across four exposed development banks the model gained ten correct answers and lost five against the current control, using 20.3% more route tokens. The syntax rule corrected none of the seven.

On the fresh 48 questions the control, syntax and model scored 36, 37 and 38 respectively. All three retained 40/40 on the original questions. Both new methods rejected valid proposals that used the same line twice in three separate offline probes. Neither advances. No independent acceptance, production change, merge or deployment.

Linux typecheck, 961 tests and build passed at 1633bb7 using a disposable UTC verification database. Monolith Python passed 86 and 179 tests.

## Shared passages and duplicate facts

Use 5e73255 for exact lexical matching and 48d5ddd for graded matching. Use the existing disposable application setup. The model fingerprint field identifies the selector file. Generate the earlier count and original banks as above. At 48d5ddd both sets of modes are available.

~~~sh
P=tests/mnemosyne/phase2
python "$P/fact_bank.py" --seed 59631 --labels "$OUT/fact.labels" > "$OUT/fact.json"
for b in fact count original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-exact" "$(sha256sum "$P/cpu_binding.py" | cut -d' ' -f1)" stock-linecpu stock-repeatcpu stock-factcpu
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-graded" "$(sha256sum "$P/soft_binding.py" | cut -d' ' -f1)" stock-softline stock-softrepeat stock-softfact
done
# At fcef202, outside application accuracy
python tests/mnemosyne/fact_probe.py
~~~

Clause splitting produced no reviewed gains over the matched line controls. Exact lexical matching scored 73/136 and graded matching 71/136 on the same exposed questions. Each supplied just six supported affirmative answers out of 68 answerable cases. Graded matching gained one and lost three. Both are rejected.

In isolated literal checks both clause readers recovered three shared-source pairs that the line controls rejected. But the clause validator accepted all six supplied paraphrases of the same fact as two distinct facts. The selector masked this defect in the application run. Next isolate semantic predicate matching and verify that each requested relation is independently supported.

The repeat runs the same selector again. The optional fact and repeat model routes were not benchmarked. CPU arms never call inference. The fresh bank varies the number of sources and facts, including restatements, missing facts and single questions. The supplied probe deliberately proposes unsupported pairs. It is a contract diagnostic only.

## Predicate alignment and contradictions

Use the isolated setup and existing fact, count and original banks. Reproduce finite matching at 310e0ec, open alignment at 6bbbc9e and the denial check at 68e9ab3. Use the corresponding Git blob bytes for source hashes. The fingerprint argument identifies the CPU selector. Run each comparison from the matching checkout.

~~~sh
P=tests/mnemosyne/phase2
python "$P/relation_bank.py" --seed 60219 --labels "$OUT/rel.labels" > "$OUT/rel.json"
for b in rel fact count original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-rel" "$(sha256sum "$P/relation_reader.py" | cut -d' ' -f1)" stock-softfact stock-relfixed stock-relation
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-open" "$(sha256sum "$P/open_frames.py" | cut -d' ' -f1)" stock-softfact stock-openfixed stock-openframe
done
python tests/mnemosyne/relation_probe.py
python "$P/polarity_bank.py" "$OUT/polar.labels" > "$OUT/polar.json"
for b in polar original; do
  python "$P/sweep.py" "$OUT/$b.json" "$OUT/$b-polar" "$(sha256sum "$P/polarity.py" | cut -d' ' -f1)" stock-openframe stock-polarity
done
~~~

A scoped denial check improved reviewed correctness from 18/32 to 23/32 on synthetic development questions. Five unresolved contradictions became correct abstentions with zero paired losses. Supported affirmative answers stayed at 15/24. The director rejected the candidate because affirmative correctness did not improve.

Both the open reader and guarded variant scored 13/40 on earlier segmentation questions, losing 27 cases against each of two frozen 40/40 readers. The finite grammar abstained throughout. Next test verified model proposals for missing relations. No independent acceptance or promotion.

The probe uses supplied lines outside the application. Three attempts at 7014f7f produced no rows. A single claim had been sent using the two-binding protocol. At 68e9ab3 exact singleton bindings use the standard answer envelope after verification. Two-binding validation remains unchanged.

## Frozen claim checks

Use the isolated setup and four development banks from the count comparison. Supply the private development export locally, outside this repository. It maps each exact reader payload digest to literal final claims from the earlier application run. Null indicates an invalid response. The second field is either an independent final claim list or the first question-only count. The export contains no reference labels. Fingerprint the exact bytes.

~~~sh
P=tests/mnemosyne/phase2
export MNEMOSYNE_FINAL_CACHE=/path/to/local/export.json
export MNEMOSYNE_FINAL_SHA256=$(sha256sum "$MNEMOSYNE_FINAL_CACHE" | cut -d' ' -f1)
python "$P/sweep.py" "$BANK" "$OUT" "$MNEMOSYNE_FINAL_SHA256" stock-condraw stock-condsplit stock-condcount
~~~

Use a distinct output folder per bank and comparison. Match the commit and reader arms below. Only the first row uses the two-answer export.

| Commit | Arms |
| --- | --- |
| d862a2a | stock-cacheraw stock-cachevote stock-cachecheck |
| 45fad17 | stock-condraw stock-condsplit stock-condcount |
| 93bd160 | stock-condraw stock-condrule stock-condlearn |
| 16b8d2f | stock-condcount stock-scopeyear stock-scopeorder |

At 16b8d2f run cache_controls.py, counter_controls.py and scopex_controls.py in this directory with the single-answer and question-only JSONL files as positional inputs. Run order_probe.py at the documentation revision. The original bare-value order labels lack role information and cannot measure ordering accuracy. The follow-up constructs role-bearing pairs in both orders.

Checking the request count only for single-claim answers raised reviewed correctness from 163/184 to 174/184 on frozen development replays. All 11 gains were appropriate abstentions. No paired losses appeared on those questions. Supported affirmative answers stayed at 67/68. The counter falsely split three of 20 separate single questions.

The same final claims went through the application again. These diagnostics exclude generation latency and do not measure prospective accuracy. All candidates remain rejected. No independent acceptance, production changes, merge or deployment.

## Date and subject checks

Use the isolated test database and sweep command above. At 200f17c repeat the conditional export on the four frozen count banks with stock-condcount, stock-timeverify and stock-timealign. Keep the file and SHA environment settings only for this replay.

For the CPU trials generate the new banks with labels kept outside the reader. Set P as above. Use the SHA256 of the indicated source in place of the export digest. Use a fresh output directory per bank.

~~~sh
python "$P/date_bank.py" --seed 61001 --labels "$OUT/date-labels.json" > "$OUT/date.json"
python "$P/variation_bank.py" --seed 61717 --labels "$OUT/variation-labels.json" > "$OUT/variation.json"
~~~

| Commit | Source | Arms |
| --- | --- | --- |
| 200f17c | date_reader.py | stock-openframe stock-dateblind stock-dateaware |
| 8a2cefb | contrast_roles.py | stock-dateaware stock-parallel stock-contrastive |
| 1dfc6a5 | evidence_graph.py | stock-contrastive stock-graphloose stock-graphstrict |

Run date, count-new and plan-original on all three, adding variation for the last two. Each new bank crosses eight scenarios with six conditions. These correlated development probes cannot certify accuracy. The graph parser returned three roles for six paired inputs, all retained as over-splits. The frozen graphstrict characterization in test_evidence_graph.py records an unsafe response when the requested trial is absent. Do not promote these readers.

## Identity paths

Use disposable PostgreSQL, the CPU sweep command above and separate output folders. The third sweep argument is the SHA256 of the indicated file at that commit. Generate synthetic inputs locally from the phase2 folder and keep labels outside reader access.

~~~sh
python entity_bank.py --seed 66103 --labels "$OUT/entity-labels.json" > "$OUT/entity.json"
python bridge_bank.py --seed 67113 --labels "$OUT/bridge-labels.json" > "$OUT/bridge.json"
python classes_bank.py --seed 68491 --labels "$OUT/classes-labels.json" > "$OUT/classes.json"
python link_check.py > "$OUT/links.json"
python withdrawal_check.py > "$OUT/withdrawal.json"
~~~

Use the current checkout for the generators and component probes. Use the frozen commits for route runs.

| Commit | Source | First three banks | Arms |
| --- | --- | --- | --- |
| 39a34a5 | entity_reader.py | entity, date, variation | stock-graphstrict stock-nameguard stock-entityfirst |
| 0a2176b | path_reader.py | bridge, entity, variation | stock-graphstrict stock-entityfirst stock-pathreader |
| 852baf1 | typed_paths.py | classes, bridge, entity | stock-pathreader stock-typedpath stock-parsedpath |
| dff0521 | scope_parser.py | classes, bridge, entity | stock-pathreader stock-parseonly stock-parsedpath |

Append count-new and plan-original to each run. The last two runs share two controls and close the four-cell comparison. For forward and inverse alias cases each answer claim needs its fact and the separate identity declaration. Count all three required sources. A recognized name alone does not verify identity.

On the repeated identity bank, request parsing and class-aware identity checks together raised supported answers from 7/24 to 21/24. Each change alone stayed at 7/24. On new phrasing, the parser improved direct answers but the combination solved 0/16 cross-session aliases. Both typed readers still answered after a valid identity link was withdrawn in all three component probes. The combination scored 150/232 reviewed development answers, including 56/116 supported affirmative answers. It lost 27 original questions against each prior 40/40 reader. All candidates remain rejected. No independent acceptance or production change.

## Dated identity

Use disposable PostgreSQL and the isolated phase2 sweep above. At the current checkout generate local development banks from this directory. Keep labels out of reader inputs. The last command challenges the verifier with supplied proposals, bypassing all readers.

~~~sh
python state_bank.py --seed 71031 --labels "$OUT/state-labels.json" > "$OUT/state.json"
python revision_bank.py --seed 71617 --labels "$OUT/revision-labels.json" > "$OUT/revision.json"
python notice_bank.py --seed 72901 --labels "$OUT/notice-labels.json" > "$OUT/notice.json"
python proof_challenges.py > "$OUT/supplied-proof.json"
~~~

At the frozen commits, set the sweep digest to the SHA256 of the indicated source. Use a separate directory for each bank.

| Commit | Source | Banks before shared and original controls | Arms |
| --- | --- | --- | --- |
| 6d9022d | identity_state.py | state, bridge, classes | stock-parsedpath stock-idveto stock-idstate |
| 8dacc6c | relation_state.py | revision, state, classes | stock-idstate stock-idveto stock-idrelation |
| 763023d | edge_history.py | notice, revision, state, classes | stock-idrelation stock-idproof stock-idedges stock-edgeproof |

Append count-new and plan-original to each row. For each first bank, run state_controls.py with the JSON path and its reader names without the stock- prefix. This compares chronological and reversed all-turn inputs outside the application. Run challenge_results.py without arguments for revision, then with idrelation idproof idedges edgeproof for notice. Keep the matched positive and negative cases together.

Every affirmative on the dated banks needs two fact citations and the current declaration. A partial quote can support an answer while still failing the complete-turn gate. Keep the original multi-sentence runs. The single-sentence bank changes subjects and wording as well, so differences cannot be attributed to punctuation alone.

Chronological identity resolution improved reviewed correctness from 38/48 to 45/48 on dated development questions. Reviewers found support for 21/24 answerable cases. Only 14/24 passed the full-turn citation check. With different correction wording, the same reader scored 30/48 and answered 15 questions despite a revoked, denied or ambiguous link. All readers detected both requests on all 48 questions in each new bank. The independent verifier kept the signed reader at 183/280 overall while losing 11 supported answers. It accepted four conditional identity proposals and rejected four valid controls in a separate component test. All candidates remain rejected. No independent acceptance or production change.

### Phase III · Citation context and cross-sentence qualifications

On 328 exposed development questions, expanding citations to fully delivered source turns increased complete claim links from 77 to 99 of 164 answerable questions for the discourse reader and from 75 to 95 for the edge reader. Correctness stayed at 231/328 and 228/328 respectively. Reviewed support stayed at 99/164 and 95/164. All gains were on already supported answers. Both readers scored 13/40 on the original questions and 2/16 on separate single controls.

No additional inference. All candidates rejected. The verifier accepted 12/12 unsafe supplied proposals in each of two matched sets when a later sentence qualified the identity. Next test whether tracking references to earlier assertions can preserve unrelated facts while rejecting conditional or withdrawn links. Independent acceptance remains unproven. No production changes, merge or deployment.

The first 1,120 rows at c7552e4 used the wrong implementation for three labels. Preserve this invalid dispatch run and exclude it from comparisons. At 5e2d356, corrected dispatch gave 198/280 correct and 89/140 supported with discourse versus 173/280 and 59/140 with its verifier. On the new clause bank those figures were 40/48 and 19/24 versus 34/48 and 10/24. The verifier improved from 4/8 to 8/8 valid and from 4/16 to 0/16 unsafe acceptances on the original supplied proposals. This isolated gain failed to transfer. A separate fixture type error in the pending citation tests was fixed before the next run.

The 1,312 rows at 4f5a8ca had no expansions because UTC timestamps used different fractional precision. The repeat at 2267fc5 recognizes equivalent integral UTC seconds. It preserves version checks, claim membership, answers and writer inputs. Only explicitly delivered text can extend the quotation. The 42 expansions across two readers are paired outcomes on overlapping inputs. On the new qualifier bank discourse scored 33/48 with 10/24 supported and complete claim links rose from 8 to 10. Whole-response coverage is a different metric and includes unsafe answers.

From tests/mnemosyne/phase2 generate clause_bank.py with --seed 73517 and qualifier_bank.py with --seed 74023, each with --labels pointing to a separate JSON file and stdout redirected to its bank. Use the existing application sweep with stock-idedges, stock-edgeclause, stock-discourse and stock-discproof on clause, revision, state, classes, count-new and plan-original. For the citation comparison prepend qualifier and use stock-idedges, stock-turnedge, stock-discourse and stock-turndisc. Run python proof_challenges.py --clauses and python anaphora_probe.py with and without --explicit separately. These last two matched sets vary both question and quantity wording. The readers abstained on every compact probe and accepted four valid and four unsafe proposals each on the explicit set. These are development counterexamples, not application scores.

### Phase III · Dated references and matched wording controls

A dated reference reader improved reviewed correctness from 210 to 216 of 328 exposed development questions. All six gains were appropriate abstentions, with no losses against the discourse control. Supported answers stayed at 86/164. The reader still lost 27 of 40 against both earlier 40/40 readers and passed only 2/16 single controls. These banks differ from the previous citation study.

All attempts on the adverse identity questions received every turn. Removing only phrases naming both projects made the guard issue four unsafe answers where it previously issued none. The standalone reader went from three to zero on that same control but still missed broader paraphrases. All candidates remain rejected. No new inference, rental, production change, merge or deployment. Independent acceptance remains unproven.

At f2c1a8c, run implicit_bank.py and reference_bank.py from tests/mnemosyne/phase2 with --seed 74139 --labels PATH, saving each stdout as a separate JSON bank. Use the same application sweep for both, revision, state, classes, count-new and plan-original. Supply stock-discourse, stock-refguard, stock-refread and stock-refboth in that order with the reference_reader.py fingerprint. Use date_controls.py --reference with the existing single fixtures, then state_controls.py on the implicit bank and challenge_results.py with all four modes. At fbb462c run deletion_bank.py with the same seed, repeat the four-arm application sweep and compare against the named bank. The only intervening changes are this generator and its tests.

| Reader | Reviewed correct /328 | Supported /164 | Gains / losses vs discourse | Unsafe implicit /24 | Unsafe named /24 | Unsafe after deletion /24 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Discourse | 210 | 86 | — | 5 | 7 | 4 |
| Guard | 190 | 57 | 9 / 29 | 5 | 0 | 4 |
| Reader | 216 | 86 | 6 / 0 | 3 | 3 | 0 |
| Both | 192 | 57 | 11 / 29 | 3 | 0 | 0 |

The first two banks vary both names and predicates. The follow-up removed only explicit name complements in 22 adverse histories and eight restorations. Eighteen unchanged controls retained identical answers, claim links and reader input hashes. Reviewed correctness on the 48 follow-up questions was 28, 24, 32 and 28 in table order. Supported answers were 8, 4, 8 and 4 out of 24. A stricter guard cost 29 supported answers across the main comparison. The next experiment should target affirmative fact assignment across independently segmented questions, keeping explicit contradiction checks separate from uncertain lexical matches.

Linux npm run verify passed at f2c1a8c with 970 tests and a build. The full Python adapter suite passed at fbb462c with 471 tests and 158 subtests. No production code changed.

### Phase III · Two requests detected, introductory wording still interferes

The alignment reader detected two questions in all 48 matched development cases. Adding an introductory sentence reduced reviewed correctness from 20/24 to 8/24. All 84 attempts received the complete histories. The same 12 losses persisted when we replayed every source order. The normalizer changed only three introductions. Lowercasing the first letter changed 12 inferred subjects and recovered no answers.

The combined lexical reader scored 20/40 on the original bank and lost 46 answers against the earlier model-assisted count reader on 184 repeated questions. It also accepted all five unsupported component probes. All candidates remain rejected. Independent acceptance is unproven. No production changes, new inference, rental, merge or deployment.

At 69e6f08 run paraphrase_bank.py --seed 75431 --labels PATH from tests/mnemosyne/phase2, saving stdout as JSON. Run the application sweep with stock-discourse, stock-slotmatch, stock-slotalign and stock-slotmerge, fingerprinting slot_match.py. Compare this fresh development bank with count-new, rolebind-new, bound-new and plan-original. date_controls.py uses --assignment for the separate 16 single requests.

| Reader | Correct /232 | Supported /92 | Original /40 | Single /16 | Gains / losses vs countmodel on 184 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Discourse | 116 | 19 | 13 | 2 | 9 / 79 |
| Ordered lexical | 150 | 10 | 14 | 3 | 14 / 56 |
| Character alignment | 166 | 26 | 19 | 0 | 14 / 47 |
| Combined | 167 | 27 | 20 | 3 | 14 / 46 |

Combined correctness includes 140 appropriate abstentions. On fresh paraphrases the best two readers tied at 31/48 with seven supported affirmatives. Union can treat an abstention caused by conflicting evidence as permission to use the other reader. It answered all five adverse probes, including a reversed acquisition, missing quantity, contrary evidence, uncertainty and a future condition. Keep these separate from application scores.

At bc74023 run preface_bank.py --seed 75629 --labels PATH, with stock-slotalign, stock-prefnorm, stock-prefguard and stock-prefboth, fingerprinting request_context.py. Use --preface for single controls and run assignment_challenges.py separately. Repeat the five preceding banks and add date-new after the recorded plateau. All 232 repeated alignment answers, claim links and reader input hashes matched. Across 328 questions, alignment and normalization each scored 221 correct with 41/148 supported affirmatives. Adding the conflict guard reduced these to 194 correct and 14 supported. All four arms missed every single control. The guard still issued three of five unsafe proposals.

Run preface_trace.py and preface_ablation.py for offline diagnostics. Across 224 permutations, introductory text changed subject interpretation on 12 pairs, including eight of the 12 losses. The casing intervention alone recovered none. Adding the noun “project” in both the questions and the facts made the guard reject valid budget and capacity answers. The comparison isolates sensitivity to the repeated noun across the combined input. It does not establish a general cause of the losses. Replacing the finite introductory grammar with a scope-preserving question representation and distinguishing conflict from missing evidence are the next hypotheses.

Linux npm run verify passed at both application commits with 970 tests and a build each. The final Python adapter suite passed 511 tests and 158 subtests. No production code changed.

### Phase III · Date placement and affirmative answers

Placing the answer gap before a trailing time phrase improved reviewed correctness from 59 to 91 of 184 exposed development questions. All 32 gains were supported affirmative answers, rising from 3 to 35 of 128 answerable questions with no paired losses against the gap control. This is a different bank from the earlier 184-question model comparison.

The improvement depended on wording. With the date first, all eight correct responses out of 24 were abstentions. With the date last, the reader answered another eight correctly. It still scored 11/40 on the original bank and 2/16 on single controls, and issued one unsafe answer in separate probes. All candidates remain rejected. No independent acceptance, production change, merge or deployment.

Run each named generator from tests/mnemosyne/phase2 with --seed and --labels PATH, redirecting stdout to a separate development bank. The table gives application correctness in arm order. Each row uses its own denominator.

| Commit | Generator and seed | Stock readers | Correct |
| --- | --- | --- | --- |
| 396d51e | interrogative_bank.py 76217 | slotalign, interspan, intercheck, interboth | 242, 248, 196, 196 of 376 |
| 9945c4d | event_bank.py 76907 | interspan, eventframe, answergap, eventagree | 271, 213, 215, 212 of 424 |
| 3e9e829 | adjunct_bank.py 77113 | answergap, eventframe, adjunctgap, eventbound | 59, 56, 91, 64 of 184 |

Use --inter, --events or --adjunct with date_controls.py and the corresponding default, --events or --adjunct with inter_controls.py. The first comparison adds the interrogative bank to all seven preceding preface banks. The second adds the event bank to those eight. The third includes the adjunct, event, interrogative and original banks. Fingerprints use interrogative.py, event_slots.py and adjunct_gap.py respectively.

Extraction gained six affirmative answers. It can still force an ambiguous pronoun onto the wrong entity. Both typed verifier variants vetoed every proposed answer and accepted a future condition in an isolated probe. On the next comparison, the event reader rejected a valid hiring fact after an unrelated denial involving other people. Matched date styles changed both questions and sources together. They do not test cross-format interoperability.

Run event_components.py on the event bank with all turns available. The original gap reader linked 48/48 first facts but issued zero second answers. The directed reader linked 42/48 first facts and also issued zero second answers. Moving the gap before the trailing phrase recovered eight supported answers on the new bank, 16 on the event bank and eight on the interrogative bank. There was no gain on the original 40. The next comparison should separate time constraints from word order and test whether other entities or reversed roles trigger unsafe claims.

Linux npm run verify passed at all three application commits with 970 tests and a build each. The final adapter suite passed 565 tests and 158 subtests. No inference tokens or rentals were used.

### Phase III · Calendar and quantity comparisons

Aligning date position and format raised reviewed correctness from 171 to 227 of 376 exposed questions. All 56 gains were supported answers with zero paired losses against the frozen date control. On the next 424-question comparison, narrow quantity matching improved 251 to 273 with 22 gains and no paired losses against the combined calendar reader.

Broad matching reached 334/424 but treated five forecasts as recorded facts. A qualification check removed the conditional error in separate probes and lost 24 correct application answers. The narrow reader still scored 11/40 on the original bank, losing 29 against each earlier 40/40 reader. All candidates remain rejected. No independent acceptance, production change, merge or deployment.

Run each generator with --seed and --labels PATH. Redirect stdout to a separate development bank. Use the corresponding flag with date_controls.py and run calendar_controls.py without a flag for the first study and with --measure for the second.

| Application commit | Generator and seed | Stock readers | Reviewed correct |
| --- | --- | --- | --- |
| 3d7143d | calendar_bank.py 78241 | adjunctgap, calposition, calformat, calboth | 171, 195, 187, 227 of 376 |
| 3a4b386 | measure_bank.py 79531 | calboth, measnarrow, measbroad, measguard | 251, 273, 334, 227 of 424 |

The first run includes 192 calendar variants and 184 previous questions from the adjunct, event, interrogative and original banks. The second adds 48 questions about actions and official recorded quantities. Fingerprints use calendar_projection.py and measure_reader.py. Both comparisons ran through the application on disposable databases with zero inference tokens.

The calendar comparison varied question format, source format and date position independently. Correct counts on the 192 variants were 80, 96, 96 and 128. The combined reader got all 64 person variants and 64 missing cases right but missed all 64 answerable quantity variants. Eight scenarios underlie the 24 families. Repeated wordings are dependent.

The new action comparison returned 24, 28, 35 and 23 reviewed correct out of 48. The strict reference check scored only 16, 16, 11 and 16 because returning the supporting action sentence can omit a follow-up in the reference. Preserve both measures. Broad matching reached 192/192 on the repeated calendar bank yet answered five missing requests on the action bank with projected or anticipated quantities. The guard vetoed a completed scheduling action. Run measure_counterexamples.py to reproduce this, the forecast error and a shared false abstention when an unrelated sentence contains a date range. These are component diagnostics.

Linux npm run verify passed at both application commits with 970 tests and a build each. The final adapter suite passed 592 tests and 158 subtests.

### Phase III · Routing, fallback and question wording

The strongest fallback on the original development bank reached 19/40 reviewed answers, up from 11/40 for narrow extraction. It still lost 21 against each historical 40/40 reader. Across 520 questions it gained 72 and lost 36. All 36 losses involved answering missing facts. Independent per-question extraction scored 274/520.

On a new 96-question comparison, cleaning recovered additional facts but doubled answers to withdrawn claims from six to twelve. The combined checker blocked all twelve and also rejected every valid case with a denial about a different event. All candidates remain on hold. No sealed evaluation, production change, merge or deployment.

Run each generator with --seed and --labels PATH and save stdout separately. Use --switch, --fusion or --focus with date_controls.py and calendar_controls.py. Also run calendar_controls.py --focus --extra. The table uses paired semantic review of application responses. Each run includes all prior questions in this series.

| Commit | Generator and seed | Stock readers | Reviewed correct |
| --- | --- | --- | --- |
| ad8434c | switch_bank.py 80377 | measnarrow, swcontrol, swroute, swverify | 297, 243, 223, 238 of 472 |
| faf2034 | fusion_bank.py 82183 | measnarrow, fusefill, fuseguard, fuseparse | 329, 365, 329, 274 of 520 |
| 1a7cf90 | focus_bank.py 83419 | measnarrow, focusclean, focuscheck, focusboth | 383, 393, 346, 359 of 616 |

Fingerprints use switch_reader.py, fusion_reader.py and focus_reader.py respectively. Begin with the previous 424 questions and add the scheduling, directed interaction and wording banks in order. The assignment control injects a deterministic planner into the role checks. Historical model answers remain frozen on the original bank. No new inference calls were made.

Routing verification gained 15 correct refusals and held supported answers at 83/312. Five estimates or anticipated quantities still passed as observations. In the fallback comparison the independent guard erased all gains and still accepted two invalid calendar dates in separate probes. All four readers missed every affirmative case on the 48 directed questions.

The final comparison crosses introductions and emphasis across 24 evidence groups built from six scenarios. Correct refusals alone can account for 48/96. Every reader received intact evidence on all 96. Descriptive intervals cannot establish acceptance on these dependent variants. Linux npm run verify passed with 970 tests and a build at each commit. The final adapter suite passed 632 tests and 158 subtests.

### Phase III · Event scope, request classification and report attribution

Scoping denials to an event or date recovered 22 supported answers without paired losses on 688 exposed questions. Independent review then found a missed conflict between a year-wide denial and a claim on a day in that year.

Combining calendar containment with report attribution moved reviewed correctness from 470 to 489 of 784. It gained 19 and lost 0 against the scoped control. It still answered six retracted claims on the new bank. No candidate passed. The combined reader scored 8/40 on the original bank, losing 32 against each earlier 40/40 reader. Independent acceptance remains unproven. Production, promotion and merge remain on hold.

Run each generator with --seed and --labels PATH, redirecting stdout to a separate exposed development bank. Start with the previous 616 cases and append each bank in order. Use the appropriate --venue, --prefix or --record flag for date_controls.py and calendar_controls.py. Repeat calendar_controls.py with --extra and also run it with --record --granularity.

| Commit | Generator and seed | Stock readers | Reviewed correct |
| --- | --- | --- | --- |
| 5164606 | venue_bank.py 84711 | focusboth, venuescope, venueintro, venueboth | 400, 422, 400, 422 of 688 |
| f234015 | prefix_bank.py 86309 | venuescope, prefixrule, prefixnb, prefixsafe | 446, 446, 457, 446 of 736 |
| 1d1364a | record_bank.py 87529 | venuescope, recordsource, recorddate, recordboth | 470, 483, 476, 489 of 784 |

Fingerprints use venue_reader.py, prefix_model.py and record_reader.py respectively. Run venue_trace.py on the 72-case bank and prefix_trace.py with all study bank paths in newest-first order. One authored training phrase matched eight earlier development prefixes and was removed before executing the comparison. No remaining normalized training phrase occurs in the 736 questions. This checks literal overlap only.

Strict matches stayed at 396/688 while scoped semantic support rose from 124 to 146 of 412 answerable questions. The standalone introduction rule changed zero of 36 prefaced requests. The statistical classifier changed 40 earlier questions, gaining 11 supported answers, and changed none on the new bank. Its guarded variant and the structural parser made zero changes.

Run scoped_failures.py for additional development counterexamples. The classifier discarded an explicit date restriction. The containment reader now refuses a 2021 hiring answer contradicted by a year-wide denial and accepts it with a denial about 2020. All four date and attribution arms still miss the withdrawal in “That account was retracted.” They detect “That statement was retracted.” The report parser also mistakes “Nobody confirmed that” for positive attribution. The date arm applies a shared final check on unprojected report cues, so differences on report wording cannot be attributed solely to date handling. The controlled year comparison recovered six correct refusals and report projection added 13 supported answers. The combined arm answered only one of eight valid date and attribution probes.

Linux npm run verify passed 970 tests and a build on each commit. The final adapter suite passed 708 tests and 158 subtests. No new model calls or spending.
