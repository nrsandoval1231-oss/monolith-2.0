# `medium` live evaluation re-run: 2026-12-19 (UTC)

Owner-approved paid run to check the recall fix from PR #49 against the live model. Harness
`tests/live-provider-evaluation.ts` from release `f9f100dd06b1a0d352b500f1c68f03c8f880061e`, owner scope
`live-evaluation-20261218`, database `monolith_activation_staging`, run on the VPS in a one-off container
from the release image under the processor role. Synthetic corpus only (20 notes, 24 questions). Counts
and ids only: no credentials, no host address. Summary: `medium-evaluation-2026-12-19.json`.

## Result

| | 2026-12-17 run (`9469354`) | This run (`f9f100d`) |
| --- | --- | --- |
| Harness status | `passed` (it executed) | `passed` (it executed) |
| Notes processed | 20 of 20, all on attempt 1 | 20 of 20, all on attempt 1 |
| `model_timeout`, queue failures | 0, 0 | 0, 0 |
| Wrong abstentions | 3 (Q11, Q14, Q19) | 0 |
| Q04 | missed M04, added unrelated M10 | cites M03, M04, M20 only |
| Unsupported questions (Q21, Q22, Q24) | abstained | abstained |
| Invalid citations, unrelated sources | 0, 1 (Q04) | 0, 0 |
| Cleanup | 20 of 20 deleted | 20 of 20 deleted |
| Reported cost | USD 0.2942 | USD 0.2773 (average USD 0.0139 per note) |
| Duration; recall latency | 172 s; 648–834 ms | 184 s; 624–869 ms |

Costs are reported tokens times the configured prices (USD 8 / 40 / 0.02 per million), not an invoice.
Processing took 6.6 and 10.3 s for the one-note batches and 11.6–15.7 s for the two-note batches.

## Quality, read answer by answer

Two readings: the operator's and a separate independent review of all 24 answers and all 27 extracted
memories against the corpus texts. The independent review checked every evidence quote by script: each
appears word for word in the note it is attributed to, at the reported offsets.

### Reconciliation of all 24 questions

The original review reported 22 passes, 1 partial and 0 failures. That accounts for 23 grades.
The retained summary has no per-question human grades, so the missing grade cannot be assigned.
The table below groups the recorded results by harness state and source coverage. It does not
reconstruct a human pass rate.

| Outcome | Questions | Count |
| --- | --- | ---: |
| Answered with all expected sources | Q01–Q13, Q15–Q20 | 19 |
| Qualified answer with both expected sources, flagged as abstained | Q14 | 1 |
| Expected abstention with no citations | Q21, Q22, Q24 | 3 |
| Answered with one expected source missing | Q23 | 1 |
| Total | Q01–Q24 | 24 |

The summary reports zero invalid citations and zero unexpected sources. Only Q23 lists a missing
source. Source coverage alone cannot establish answer quality. The independent reviewer reported
no unsupported claims.

### Individual findings
- **Q11, Q19 and Q04 are fixed.** Each cites exactly its expected sources.
- **Q14 is fixed, but the harness still labels it `abstained`.** It now cites M14 and M15 and ends "The
  available sources do not establish a confirmed value", which is the expected answer. The label comes
  from recall's "no confirmation" flag, set here together with evidence. The summary JSON keeps the
  harness's label; read it with this note.
- **Q23 is partial, unchanged from the earlier run.** The follow-up "Why?" is answered correctly from M04
  but does not cite the expected M03. M04's own text carries the earlier count.
- **No regression.** Every question that was clean in the earlier run has the same sources.

Observed, not changed: the model labels similar sentences differently. M01's project-lead sentence is
tagged third-party while M05's is tagged owner, and M03 (the owner's plan note) is tagged uncertain, so
Q01, Q03 and Q04 show a caution line that Q05 does not. The answers themselves are correct.

## How it was run

`docker compose run --rm --no-deps --user 1001:1001` from the release's `infra/vps`, with the release's
`tests/` mounted read-only (the image excludes it) and a new mode-700 host directory,
`/opt/monolith/evaluation`, mounted at the container's `.tmp`. The state file and full report are kept
there. The run needed `LIVE_EVALUATION_APPROVED=true` and `LIVE_EVALUATION_BUDGET_MICROUSD=20000000`; every
other setting came from the processor's existing configuration, which matched the harness's pinned values.
The running processor and backup containers were not restarted (same images and start time afterwards).

## Not verified

- **The deployed API Worker.** The harness calls recall through the database from the VPS release, so
  this shows the fix works with the live model's labels. It does not show what the Worker serves; the
  served-assets and `processingVersion` gates of the `82cce82` deployment are still open.
- Cleanup and cost are the harness's own figures. The database was not queried separately and the
  provider's billing was not checked.
- One run. Extraction varies between runs, so a later run could label entities differently again.
