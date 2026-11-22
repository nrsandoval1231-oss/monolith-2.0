# PR 2 — processor on the VPS: retained receipts

Run 2026-11-22 in a cloud sandbox, on branch `local/pr2-vps-processor` stacked on PR 1 (#36).
Database: PostgreSQL 16.15 + pgvector (Docker had no daemon, so pg17 and the image build were not exercised).
No provider, Neon database, VPS or Hostinger account was contacted.

| File | What it shows |
| --- | --- |
| `red-against-old-source.txt` | `tests/worker.test.ts` against the pre-change worker/jobs source: the new tests fail. |
| `verify.txt` | `npm run verify`: typecheck clean, 34 test files / 236 tests passed (PR 1 head: 232), builds ok. exit 0. |
| `format-check.txt` | `npm run format:check`: clean. exit 0. |
| `install-and-start-rehearsal.txt` | The Dockerfile's `npm ci -w @monolith/worker --include-workspace-root --ignore-scripts` on a clean copy without `apps/web`, then the CLI started in fixture mode: startup line, one pass, exit 0. |

New tests (`tests/worker.test.ts`): idle-interval validation; invalid interval refuses to start without echoing
the value; a real CLI process announces its version then exits 0 within 10 s of SIGTERM while in a 3600 s idle
wait; an API-effort-high job against a medium processor is reported with both versions and is not claimed,
with no provider call.

Not verified: that the image builds and runs (read-only filesystem and non-root `tsx` behaviour included);
anything on Hostinger, Neon or OpenAI; compute-hours actually consumed at a 1200 s interval; the
`sslmode=verify-full` connection to Neon; real extraction latency.
