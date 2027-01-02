# Recall Lab 001 — Evidence-Complete Recall

**Status:** [Measured results](RESULTS.md) and [full leaderboard](receipts/official/leaderboard.html). Isolated lab with [training and replay instructions](RUNBOOK.md), a [frozen competition](freeze.json) and [one million seeded trials](PROPERTIES.md). This branch is based on PR #91 and does not change production recall behavior. **Do not merge PR #91** until gates pass.

## Outcome

Build a reusable, largely model-free experimental harness for evidence selection, reconstruction, temporal provenance, and exact citation serialization. Compare coverage-first evidence packing against existing A/B/C/D pipeline variants using the pinned LongMemEval-S runner in `tests/longmemeval`. Implement the simplest measurable candidate first.

## Measured baseline

The deterministic December 30 matrix (470 answerable questions) found 469/470 questions had all required messages ranked; the baseline application A delivered all relevant conversations in 465/470, but intact required messages in only 12/470. Variant B improved intact to 341/470, while all-conversation coverage fell to 422/470. Real answer-quality effects are **PENDING**; historical 374/500 accuracy uses a different configuration. Source: `tests/evidence/longmemeval/README.md`.

## Lab implementation mission

1. Add `tests/recall-lab` with a seeded deterministic property generator, coverage-first passage selector and benchmark adapters. Run 1,000,000 distinct *model-free* adversarial trials, not a million redundant LLM evaluations. Record seed, code SHA, generator version, case taxonomy, failures and minimized regression seeds.
2. Invariants: full bounded passages, source offsets, conversation diversity, serialized budgets, eligibility of revisions, owner isolation, deduplication, zero silent clipping, no invalid citations, no fabricated speaker/date; never expose gold labels or evaluation annotations to the retrieval algorithm.
3. Extend the existing 500-question LongMemEval runner rather than creating another evaluation stack. Compare unchanged A/B against isolated coverage-first packing, targeted evidence reconstruction and structured temporal reasoning; report paired deltas and each category independently.
4. Hold inference until deterministic gates pass: >=400/470 intact source-message delivery **and** >=433/470 all-relevant-conversation coverage, without source-integrity/security regressions. Then use one fixed model/reader and independent judge for full answer-quality gates: >=405/500 Stage 1, >=425/500 Stage 2, 475/500 aspirational. Preserve the 30 abstentions and per-category targets.
5. Maintain a blind independent holdout, never tuned using answer labels. Stop and reconsider granularity or indexing if packing cannot pass both thresholds; do not keep increasing context.
6. Record exact commands, results hashes, regressions, CPU/memory/latency, model tokens and cost. Add independent review evidence. No auto-merge, real-user note upload, provider spending or deployment.

## Compute plan

Use local or inexpensive CPU for deterministic trials. Only provision a RunPod GPU for bounded inference after the deterministic gate, with explicit owner-approved spend cap, automatic stop/termination, and no private note data. RunPod API v2: https://docs.runpod.io/api-reference-v2/overview. No pod has been provisioned by this branch.

## First command

```bash
npm run test:longmemeval -- --download --configs A,B --output .tmp/longmemeval/lab-baseline
```

Use a disposable PostgreSQL database as specified by `tests/longmemeval/README.md`. This command is an existing baseline, **not** the million-trial implementation.

## Acceptance

A reproducible new lab runner, a genuine million-trial receipt, full paired deterministic results on the pinned public corpus, and an independently reviewed recommendation grounded in measured accuracy/coverage. Until then this branch is planning/scaffolding only.
