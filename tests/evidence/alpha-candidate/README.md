# Alpha candidate: integration receipts

2026-11-22, branch `claude/alpha-candidate`: the earlier staging stack (`fix/2c-deadline-round-trips`, drafts #27-#35)
merged with PRs #36-#38 (decision renumbered D016). Local PostgreSQL 16.15 + pgvector, synthetic data, no provider, no
Neon, no VPS. Nothing deployed.

| File | Result |
| --- | --- |
| `verify-first.txt` | `npm run verify` on the merged tree: typecheck clean, **50 test files / 344 tests passed**, web/API/worker builds ok. exit 0. First run after resolving four conflicts (model.ts, DECISIONS, DATA_LIFECYCLE, tests/backup.test.ts). |
| `verify-second.txt` | After the open-code-items pass (truncated-usage accounting; `processingVersion` on `GET /api/intelligence/status`): **50 files / 346 tests passed**, typecheck and builds clean. exit 0. |
| `format-check.txt` | `npm run format:check` clean. exit 0. |
| `restore-drill-summary.txt` | `npm run test:restore-drill` on the merged tree: 33/33. |

Not established: anything live (see "Owner-only alpha: go/no-go" in `docs/MONOLITH_PRIVATE_PILOT_READINESS.md`). The earlier
live-evaluation receipts in `tests/evidence/live-ai-evaluation/` were run at reasoning effort `low`.
