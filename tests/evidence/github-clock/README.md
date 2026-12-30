# GitHub sync: database-clock time checks

> Historical excerpt. Totals apply to the original run.

## Symptom
`tests/github-sync.test.ts` failed intermittently (2 failures in one of several full runs): the first
`sync()` after a run was created returned `pending` instead of progressing.

## Cause
`sync()`, `persist()` and `importDocument()` compared `github_sync_runs.available_at` and
`lease_expires_at` (written by Postgres `now()`) against Node `Date.now()`. Measured on the local Docker
database, the database clock ran 1–15 ms ahead of Node and drifted between runs, so a just-created run
looked not yet available and `sync()` silently returned its pending status. The same class of drift exists
between the database and application clocks.

## Fix
`GithubRepository.activeRun` returns `not_yet_available` and `lease_live`, computed with the database's
`clock_timestamp()` (read after any wait for the owner advisory lock); every caller uses those flags. No JavaScript clock comparison against database timestamps remains
in the sync path.

## Receipts
- `red.txt`: the new test (app clock pinned 1 s behind, then 120 s ahead of, the database) fails with `pending` on the old code. An independent reviewer also confirmed the 120 s-ahead half alone fails on main.
- The test also checks that a lease the database still considers live is never taken over, even with the app clock 120 s ahead.
- `green.txt`: `tests/github-sync.test.ts` 5/5 after the fix.
- `stress.txt`: all `tests/github*` files, 15 consecutive runs before and 10 after the review nits, all passing.
- `full-suite.txt`: full suite after the fix (60 s test/hook timeouts for the local Docker database).

## Not verified
Production clock drift between the database and application was not measured; the fix removes the dependency on it.
