# PR 3 — backups and restore: retained receipts

> Historical excerpt. Totals apply to the original run.

Run 2026-11-22 in a cloud sandbox on branch `claude/monolith-pr3-backups`, stacked on PR 2 (#37) and PR 1 (#36).
Database: PostgreSQL 16.15 + pgvector from Ubuntu packages on 127.0.0.1 (`monolith_test` plus throwaway scratch
databases created and dropped by the drill); `pg_dump`/`pg_restore`/`psql` 16.15 (same major version, which
the backup program enforces). The local drill used age 1.1.1 and synthetic data only.

| File | What it shows |
| --- | --- |
| `restore-drill.txt` | `npm run test:restore-drill`: **33/33 checks**, running the shipped `backup-role.sql`, `backup.sh` (age-encrypted), `restore.ts` and `reconcile.ts`. Includes the three KNOWN GAP checks (capture deleted after the dump reappears; capture created and deleted after the dump has no tombstone; a stale retry before reconciliation creates a new id under the deleted key), their closure after reconciliation, the pending object-task path, a verifier positive control, idempotent re-run, and the safety refusals (live target, no deletion-record choice, wrong key, non-empty target). |
| `verify.txt` | `npm run verify`: typecheck clean, typecheck clean, **36 test files / 252 tests passed** (PR 2 head: 34 / 237; new the backup suite 14, `tests/restore-drill.test.ts` 1), builds ok. exit 0. Run after the review fixes. |
| `format-check.txt` | `npm run format:check`: clean. exit 0. |
| `red-mutated-backup-script.txt` | the backup suite against a deliberately sabotaged `backup.sh` (minimum-keep 0, directory chmod removed, retention window x10): 3 tests fail. The script was restored afterwards. |
| `red-reverted-review-fixes.txt` | the backup suite with four review fixes reverted in `backup.sh` (partial-file glob, octal retention, wrong-database check, unchecked `mv`): 4 tests fail. Script restored afterwards. |

Bugs the tests found in this PR's own code before it was committed: `pg_restore` needs an explicit `-d` (the
environment variable is ignored); the verifier compared a bigint string to zero and always reported a problem (now
cast, with a positive control so `SAFE TO USE` cannot be vacuous).

Restore tooling was exercised against local scratch databases only.

## Independent review (fresh-context reviewer, files read directly, nothing run against a network or database)

Twelve findings; dispositions:

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | high | Target-equals-live guard bypassable by host case / trailing dot / alias / no live URL set | Fixed twice over: names normalised (case, trailing dot, pooler) **and** `reconcile` now works only on a database `restore` created (marker table). Drill checks both the alias (`localhost` vs `127.0.0.1`) and the spelling. |
| 2 | medium | "SAFE TO USE" only relative to a possibly stale list | Record older than the dump is refused; old (>24 h) or empty records warn; message now states the record's export time. Residual limit documented. |
| 3 | medium | A leftover `.part`/`.sha256` suppresses the day's dump | Fixed (completed names only); test added. |
| 4 | medium | errexit off under `\|\|` could log ok after a failed `mv`/checksum | Fixed with explicit checks; test with a failing `mv`. |
| 5 | medium | Forged dump possible with write access; checksum unchecked | Checksum now verified (damage); forgery documented as an accepted limit, not fixed. |
| 6 | medium/low | `sslmode` defaulted to `prefer` | Remote URLs must say `verify-full` or the tool refuses; test added. |
| 7 | low/med | Expired dumps persist while backups fail | Documented in DATA_LIFECYCLE.md and the runbook (unhealthy = urgent); behaviour unchanged. |
| 8 | low | Octal parsing of `030` | Fixed; test added. |
| 9 | low | Wrong database yields a "good" dump | Fixed (must contain `captures` and `capture_tombstones`); test added. |
| 10 | low | Role verification narrow | Widened (sequences, privileged built-in roles, CREATE on database/any schema); negative test grants INSERT and expects rollback. |
| 11 | low | Verifier wording broader than checks | Message reworded; cascade explained in docs. |
| 12 | low | `flag()`, dbname with `=`, file mode on overwrite, PGDG key pin | First three fixed. PGDG fingerprint pin **not done** (not verifiable here, and a wrong pin would break the build); accepted risk: key fetched over TLS from postgresql.org. |
