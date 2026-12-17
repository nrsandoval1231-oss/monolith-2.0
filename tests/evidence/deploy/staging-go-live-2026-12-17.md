# Staging go-live, stages 1-8: 2026-12-17 (UTC)

Release `946935449a55c85e182f28bfa13debc1fff4a703`, database `monolith_activation_staging`. Synthetic data
only. Counts and ids only: no note text from the owner, no credentials.

| Stage | Gate result |
| --- | --- |
| 1 Cron removed from `monolith-staging-processor` | PASS: dashboard shows no cron triggers |
| 2 Backups | PASS: `backup_ok` (110,644 bytes, encrypted, checksum matched), then `SAFE TO USE` in a new empty Neon project. 183 tombstones kept, 0 captures re-deleted, 0 object tasks, 0 `pg_attver` lines. Live held 0 captures, so restoring a real note was **not** exercised. Nightly service healthy |
| 3 Grants | PASS: `privilege verification passed for monolith_activation_api`; processor role not in `neon_superuser`; recall query as the API role raised no permission error |
| 4 VPS release | PASS: 1,260 files match the commit; image matches the release; settings verified |
| 5 API and Pages | PASS: 64 of 64 served assets match the build; status reports `extract-v7:gpt-6.2-astra:text-embedding-3-small:1536:effort=medium` |
| 6 Model key | PASS: both models answered; key removed from `monolith-staging-processor` |
| 7 First live run | PASS: `{"processed":1,"failed":[]}`, worker version equals the API version, recall cites the note |
| 8 `medium` evaluation | RAN, harness status `passed`; **3 of 24 questions regressed** (below) |

Deployed: API `fe4d47c3-5b92-450a-b8af-ab2c3a697f50` (code from `3fc30efc-0750-4092-bcd9-35737d65c265` plus the
new secret); Pages `695e4dd9-6882-4dc8-bde7-0c6372a251d9`. Retired processor Worker:
`3834f430-8b0b-4155-b036-4bb8a1f1af79`. Rollback targets: API `d011d5f9-cdf6-4f72-b721-68f958a325e4`, Pages
`7dce9d40-76a5-4c01-ac01-634b2a32c08e`.

## Cost, latency and timeouts at `medium`

Costs are reported tokens times the configured prices (USD 8 / 40 / 0.02 per million), not an invoice.

| | First live note | Evaluation (20 notes) |
| --- | --- | --- |
| Cost per note | USD 0.0128 | average USD 0.0147, range 0.0081-0.0212 |
| Tokens in / out, per note | 551 / 210 | average 532 / 261 |
| Processing time | 6.2 s from the extraction call to job completion | 7.3 and 8.5 s for the one-note batches, 10.3-14.9 s for the two-note batches |
| Failures, `model_timeout` | 0, 0 | 0, 0 (every job finished on attempt 1) |

Evaluation total USD 0.2942 (20 extractions, 44 embeddings), 172 s. Recall took 648-834 ms per question.

## Evaluation quality (read answer by answer, one reviewer)

- 18 questions answered, 6 abstained. All citations were valid, and no answer stated something its sources do not.
- The three unsupported questions (Q21, Q22, Q24) abstained correctly.
- **Wrong abstentions: Q11, Q14, Q19.** The answer was stored, and the retained `low` run (attempt 5) found it.
- Q04 answered correctly but missed one supporting source and added one unrelated source.
- Cleanup: 20 of 20 synthetic captures deleted; 0 captures and 0 memories remain for the evaluation owner.

Cause of the three: the new extraction labels some entities "Atlas pilot" and "Atlas review meeting" where the
earlier model wrote "Atlas", and recall's entity matching (`packages/db/src/recall.ts`) then excludes the right
note. Replaying the retained interpretations offline through the same recall code gave the same three
abstentions; changing only those two labels to "Atlas" answered all three from the expected sources. The replay
used a stand-in for database keyword ranking and no semantic scores. **Not fixed in this change.**

## Harness changes needed to run it

`tests/live-provider-evaluation.ts` was pinned to the earlier models, prices and owner scope. It now pins the
release settings, includes the `medium` effort, uses a fresh owner scope, and detects migration 010 by its column
because the runtime roles cannot read `schema_migrations`. It ran in the release image under the processor role.

## Not done or not verified

Physical iPhone acceptance and second-identity denial. The owner confirmed on 2026-12-17 (UTC) that the OpenAI
balance is prepaid with auto-recharge off; this was not independently checked.
No personal data was admitted and the GitHub connector stays off.
