# PR 1 — model configuration: retained receipts

> Historical excerpt. Totals apply to the original run.

Run 2026-11-22 in a cloud sandbox. Database: PostgreSQL 16.15 with pgvector from Ubuntu
packages on 127.0.0.1 (database `monolith_test`). `docker-compose.yml` specifies pg17 but Docker
had no daemon here, so pg17 was not exercised. Node v22.23.5. No provider was contacted: the
request-body tests use a mocked `fetch`, and `MODEL_API_KEY` in tests is the literal `test-not-a-secret`.

| File | What it shows |
| --- | --- |
| `red-against-old-source.txt` | New/changed tests against the pre-change source (source files stashed): 9 failed, 11 passed. |
| `verify.txt` | `npm run verify` after the change: typecheck clean, 34 test files / 232 tests passed (baseline before the change: 33 / 221), web build ok. exit 0. |
| `format-check.txt` | `npm run format:check`: all matched files formatted. exit 0. |

Not established: live provider behaviour, whether `gpt-6.2-astra` accepts each effort value, latency at
medium effort, and whether 30 s/35 s timeouts hold (see docs/MEMORY_INTELLIGENCE.md).
