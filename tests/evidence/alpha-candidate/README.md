# Alpha candidate: integration receipts

> Historical excerpt. Totals apply to the original run.

2026-11-22, branch `claude/alpha-candidate`. Local PostgreSQL 16.15 + pgvector, synthetic data.

| File | Result |
| --- | --- |
| `verify-first.txt` | `npm run verify` on the merged tree: typecheck clean, **50 test files / 344 tests passed**, web build ok. exit 0. First run after resolving four conflicts (model.ts, DECISIONS, DATA_LIFECYCLE, tests/backup.test.ts). |
| `verify-second.txt` | After the open-code-items pass (truncated-usage accounting; `processingVersion` on `GET /api/intelligence/status`): **50 files / 346 tests passed**, typecheck and builds clean. exit 0. |
| `format-check.txt` | `npm run format:check` clean. exit 0. |
| `restore-drill-summary.txt` | `npm run test:restore-drill` on the merged tree: 33/33. |

The review covers the local tests only.
