# Fresh independent repair review

Reviewer: a fresh non-author review agent; it authored no implementation or tests.
Reviewed runtime commit: `640a0ef8616783d4cdc2d48cdc623a9f62204144`.
Baseline reviewed head: `ccccf64c27a35e9d46d35300e8b0213af5086dd1`.

Scope: all ten original inline threads (including duplicate review-version reports),
all repair diffs and wider owner/provenance/deletion/export/retry/UI/config/API quota
paths. It examined explicit opaque-version compatibility, generation/revision
publication fencing, per-memory review versions, semantic degradation, response
bounds, export content and retry identity. Production/live-provider behavior was
not claimed verified.

## New material finding and resolution

**P2: Late obsolete claims corrupt capture processing state.** Independently
reproduced with real PostgreSQL: v1 remains pending, v2 completes a newer generation
and sets the capture ready, then v1 is claimed and sets it processing before being
rejected as superseded. No eligible work remains to reset that state.

Fix: claim locks the capture in a separate query before the guarded state update,
then checks latest correction revision and absence of a newer generation. This
fresh READ COMMITTED statement snapshot sees requests/corrections committed while
waiting for the lock. Obsolete jobs terminate without disturbing newer capture
state. Publication-time fencing remains unchanged. Regressions cover both newer
generations and newer correction revisions; both failed before and pass after.

Reviewer independently reran the targeted suite in dedicated
`monolith_independent_repair_test`:

```sh
npx vitest run tests/processing.test.ts tests/retrieval-integration.test.ts \
  tests/intelligence-api.test.ts tests/processing-model.test.ts \
  tests/evaluation-cleanup.test.ts
```

Actual result: **46 passing tests across five files** (processing 13, retrieval 20,
API 5, adapter 7, evaluation cleanup 1). `independent-red.txt` preserves two failing
pre-fix state regressions plus 44 passing checks; `independent-green.txt` records
the final isolated passing run. Reviewer re-inspected lock/snapshot race reasoning.

Final reviewer report: **no additional material finding**. The coordinator also
ran the complete 84-test suite and 36 browser checks; independent approval is not
used as a substitute for those receipts. Final evidence-only commit identity and
attestation are reported on the existing PR after the reviewer checks its diff.

## Limits

This review is not a guarantee of production security or live-model quality.
Provider/privacy/pricing validation, backup retention/restore deletion reconciliation,
production infrastructure/runtime grants/scheduler and longitudinal quality remain
explicit gates. Export remains limited to 8 MiB/100,000 records. No merge or deploy.
