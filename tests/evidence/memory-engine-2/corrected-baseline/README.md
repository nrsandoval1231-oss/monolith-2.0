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

The original `tests/universe-baseline-result.json` and the snapshot `original-receipt.superseded.json` are retained as historical evidence for the defective input. They must not be compared as the corrected baseline. The corrected before receipt is `before.json`; rerun the same harness against the final integrated revision for the after receipt. No provider calls or personal data are involved.

