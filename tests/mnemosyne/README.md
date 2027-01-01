# Mnemosyne development adapter

[Phase II route, reader comparison and reproduction](phase2/README.md) covers the subsequent local inference experiments.

**HOLD.** This directory is isolated from product code. Nothing here can approve a new reader. The application fixture is a deterministic writer. Its output is unsuitable for measuring semantic correctness.

## Reproduction

Use Node 24, npm ci and Python 3.12. The learning engine is a separate installation. Run from the repository root with its CLI on the Python import path.

```sh
python -m unittest discover -s tests/mnemosyne
node node_modules/vitest/vitest.mjs run tests/mnemosyne
python tests/mnemosyne/study.py --seed 4101 --count 48
```

The last command creates a manifest and versioned .local study, then invokes development-only tuning. Run it again with the same inputs to resume. Preserve the ledger, exposure registry, report, manifest and case bank together. Never supply blind material. Use a different seed for a new development cohort. Checkpoint names bind the generator, score command, reader and study code. Stop before editing any adapter during a run. Do not reuse a run interrupted by a source change.

The generator supplies eight categories, shuffled distractors and paraphrases. Independent synthetic feature examples fit the statistical and neural rankers. The baseline retrieves one fact per hop, learned and hybrid modes retrieve three, and symbolic mode scans all parsed facts. Conflict checks scan the full matching set. Compare quality and latency separately. The strict score requires normalized answer equality and exact evidence IDs, including empty evidence on unanswerable cases. Unsupported claims here are a reference-comparison proxy. Repeats measure consistency and do not increase sample size.

## Route baseline

Use a **new disposable** PostgreSQL 17 database with pgvector. TEST_DATABASE_URL must name mnemosyne_app_test on 127.0.0.1 with an explicit port. The harness migrates the database, replaces synthetic owner fixtures and cleans up the test owner. Do not use any existing notebook. Choose unused output paths outside tracked folders. Run separately for each weight.

```sh
mkdir -p .tmp/mnemosyne
for w in 12 3; do
  MNEMOSYNE_INTENT_WEIGHT=$w node --import tsx --import ./tests/mnemosyne/application-hook.ts tests/mnemosyne/application.ts .tmp/mnemosyne/application$w.json
done
```

The hook requires exactly one matching intent expression and changes only this process. The route ingests the existing synthetic journeys, executes variant E, and exports selected passages separately from references. Both settings produced identical delivered text on all 100 journeys. No inference was performed.

For the frozen public diagnostic, use the [Lab 002](../recall-lab-002/README.md) desktop delivery and pinned corpus. Both commands reject changed historical writer inputs. A fresh run with different timings has a different raw hash. Keep it separate.

```sh
node --import tsx tests/mnemosyne/public.ts "$DELIVERY" "$DATASET" .tmp/mnemosyne/symbolic.json
node --import tsx tests/mnemosyne/public.ts "$DELIVERY" "$DATASET" .tmp/mnemosyne/extractive.json --extractive
```

The public bridge uses only user passages and cannot represent the full speaker task. It checks citation provenance without judging entailment. Never count a correct-looking answer without required evidence as an end-to-end success.

## Other development experiments

The paired command reads precomputed boolean key-match and evidence outcomes grouped by family. It never infers missing outcomes. The adaptive policy decides whether to request a third turn using only the question and first two lines. The contextual and basic operators use explicit dates, scoped grants and corrections. These are narrow lexical experiments. A missing prerequisite does not establish that an event never occurred. Caller-provided notes must already be eligible. Nothing in this adapter replaces server-side ownership, deletion or revision checks.

The original [evaluation controller](../recall-lab-002/evaluation/README.md) stays separate. Keep independent cohorts and their outcomes with the evaluator.
