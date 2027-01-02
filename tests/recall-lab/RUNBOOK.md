# Recall Lab 001 reproduction

The comparison stops at evidence delivery. The benchmark adapter consumes the authenticated LongMemEval-S runner's first B writer trace. Eligible IDs select immutable fixture captures. Each alternative receives only the original query and anonymous, ranked EvidenceRecord items with UTC dates and exact source gaps. Every case must reproduce B's actual writer SHA-256 using packEvidence. The same 43,200-byte first-pass ceiling, chronological serialization, gap markers and Measurement.writer checks apply to every challenger. A is a separate reference with its original retrieval and serialization settings.

The fixture projection is specific to version-zero UTC imports. It cannot serve live notes. The lab does not change the owner-scoped production loader, eligibility, revision checks or response path. The production tests cover authorization and citation safeguards separately. A valid writer input cannot establish that a subsequent answer would be supported or that an abstention would be correct.

## Control collection

Use Node 24.22.3 and npm ci. Follow [LongMemEval setup](../longmemeval/README.md). Create four additional isolated databases named monolith_longmemeval_1_test through monolith_longmemeval_4_test on the same loopback server. Set LME_DATABASE_URL to the unnumbered test database URL. Run the following from the repository root. Use the exact original commit for resume, including when the lab branch advances.

```bash
export DATASET=/tmp/longmemeval_s_cleaned.json
curl -fsSL https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/98d7416c24c778c2fee6e6f3006e7a073259d48f/longmemeval_s_cleaned.json -o "$DATASET"
sha256sum "$DATASET"
lab="$PWD/tests/recall-lab"
out="$PWD/.tmp"
git worktree add --detach /tmp/lme-base 2ffb31c
(cd /tmp/lme-base && npm ci && bash "$lab/control.sh" "$out/control")
```

Each shard checks the pinned 277383467 bytes and SHA-256 d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442. The local run used PostgreSQL 17.12, pgvector 0.8.0, JIT off, 512 MB shared buffers and synchronous_commit off on a disposable instance. Do not use personal data or production infrastructure.

Repeat control.sh after interruption. It resumes a partial shard and skips completed shards. Keep failed attempts. If resource contention caused a missing writer trace, use the following separate output and inspect the original failure counts. This retries every missing trace in series under the original deadlines, regardless of score. Never retry a scored loss to replace its result.

```bash
(cd /tmp/lme-base && bash "$lab/retry.sh" "$out/control" "$out/repaired")
```

## Independent training

Use Python 3.12 with NumPy 2.3.5, scikit-learn 1.8.0, SciPy 1.17.0 and torch 2.8.0+cpu. Run `bash tests/recall-lab/competition.sh .tmp/training`. See the [generator](training/GENERATOR.md) and [tree and scikit-learn fitting protocol](training/FIT.md). No benchmark rows enter this pipeline. Each split has distinct vocabulary and templates. The script rejects exact matches and word-trigram Jaccard similarities of at least 0.8 for questions and complete histories. The stress run uses the same synthetic development rows at 7% of approximate source cost with a 900-byte floor, and the standard comparison uses 25%. Only the original benchmark has a 43,200-byte acceptance protocol.

The PyTorch trainer starts from seeded random weights. It trains a pointwise ReLU MLP, a pairwise logistic ranker and a listwise network with learned attention over a single query's candidates. It saves AdamW state, weights and the CPU random generator after each epoch under .tmp/training/torch. The best development complete count, then positive hits, determine the retained epoch. Run `python -B tests/recall-lab/training/networks.py .tmp/training` to resume. networks.json stores the full learned state dictionaries as arrays. The writer harness checks predictions from the TypeScript forward pass against PyTorch before synthetic evaluation. Python's cost proxy is only a training diagnostic. The separate scikit-learn MLP remains an auxiliary baseline.

## Freeze and replay

The generated [freeze](freeze.json) was created once with `node --import tsx tests/recall-lab/freeze.ts .tmp/training fusion`. It binds executable hashes, model files, synthetic seal, budget, primary and ordered comparison. Preserve it. The first 100 ordinals in sorted SHA-256 order of `recall-lab-001/<zero-based ordinal>` form the procedural validation subset. Earlier public scores and the initial partial development run were exploratory. No sealed score is an optimization input. External holdouts remain untouched.

```bash
export WORKERS=4
export TRAINING=tests/recall-lab/receipts/training
bash tests/recall-lab/official.sh final .tmp/repaired .tmp/final
bash tests/recall-lab/official.sh confirm .tmp/repaired .tmp/clean fusion
```

Use .tmp/control instead if every original trace is present. For a clean replay supply a new output directory. The optional precompute command uses the same arguments as final against collecting shards, saving only completed pairs and withholding aggregate scores. Final checks the merged hash and each input against the checkpoint. Repeating a command with the same protocol resumes per-question files. The original synthetic seal can be audited after regeneration via `TRAINING=.tmp/training bash tests/recall-lab/official.sh sealed`. A new evaluation-informed candidate needs new independent validation.

The leaderboard reports intact messages and complete conversations among answerable questions, paired gains/losses against B, losses to retrieval, omitted or fragmented messages, serialized bytes and writer hashes. The selector p95 includes preparation and ordering. It excludes SQL retrieval, final rendering and scoring. Count clean replication only if ordered input fingerprints, writer hashes, counts, category totals and paired changes agree. Stored credentials, raw corpus text and question traces remain outside Git.

## Recorded run details

The original collection had 48 empty writer traces. After retry.sh, one B trace was still missing from shard 4. Copy the three complete shard directories into a fresh .tmp/complete directory and invoke retry.sh again with .tmp/repaired as source and .tmp/complete as destination. The second pass ran with selection workers paused for the final SQL request. Completed scored records are byte-equivalent after JSON decoding. No control result with a writer trace was retried.

```bash
export TRAINING=tests/recall-lab/receipts/training WORKERS=4
bash tests/recall-lab/official.sh final .tmp/complete .tmp/final
bash tests/recall-lab/official.sh confirm .tmp/complete .tmp/clean fusion intent
python tests/recall-lab/audit.py .tmp/control .tmp/complete .tmp/final .tmp/clean
python tests/recall-lab/leaderboard.py .tmp/final/leaderboard.json > .tmp/leaderboard.html
node --import tsx tests/recall-lab/properties.ts intent
LC_ALL=C python -B tests/recall-lab/training/generate.py .tmp/fresh --fresh-seed 9172501
node --import tsx tests/recall-lab/training/fresh.ts .tmp/fresh
```

To reproduce the independent model refits, copy just train-features.jsonl and dev-features.jsonl to another directory. Run fit.py and networks.py with that directory and the thread settings from competition.sh. Compare models.json, parity.json, networks.json and neural-parity.json using cmp. Do not use elapsed times as reproducibility hashes.
