# PR 3 — backups and restore: retained receipts

Run 2026-11-22 in a cloud sandbox on branch `claude/monolith-pr3-backups`, stacked on PR 2 (#37) and PR 1 (#36).
Database: PostgreSQL 16.15 + pgvector from Ubuntu packages on 127.0.0.1 (`monolith_test` plus throwaway scratch
databases created and dropped by the drill); `pg_dump`/`pg_restore`/`psql` 16.15 (same major version, which
`backup.sh` enforces); `age` 1.1.1. Docker had no daemon: the `tools` image was not built. Synthetic data only;
no Neon, VPS, provider or real capture was touched. No credential appears in any receipt.

| File | What it shows |
| --- | --- |
| `restore-drill.txt` | `npm run test:restore-drill`: **33/33 checks**, running the shipped `backup-role.sql`, `backup.sh` (age-encrypted), `restore.ts` and `reconcile.ts`. Includes the three KNOWN GAP checks (capture deleted after the dump reappears; capture created and deleted after the dump has no tombstone; a stale retry before reconciliation creates a new id under the deleted key), their closure after reconciliation, the pending object-task path, a verifier positive control, idempotent re-run, and the safety refusals (live target, no deletion-record choice, wrong key, non-empty target). |
| `verify.txt` | `npm run verify`: typecheck clean, typecheck clean, **36 test files / 252 tests passed** (PR 2 head: 34 / 237; new `tests/vps-backup.test.ts` 14, `tests/restore-drill.test.ts` 1), builds ok. exit 0. Run after the review fixes. |
| `format-check.txt` | `npm run format:check`: clean. exit 0. |
| `red-mutated-backup-script.txt` | `tests/vps-backup.test.ts` against a deliberately sabotaged `backup.sh` (minimum-keep 0, directory chmod removed, retention window x10): 3 tests fail. The script was restored afterwards. |
| `red-reverted-review-fixes.txt` | `tests/vps-backup.test.ts` with four review fixes reverted in `backup.sh` (partial-file glob, octal retention, wrong-database check, unchecked `mv`): 4 tests fail. Script restored afterwards. |
| `compose-config.txt` | `docker compose config` parses `infra/vps/compose.yaml`; plain `up` starts only `processor`; no published ports. (This check found a duplicate-key bug in PR 2's compose file, fixed there as `8140c3f`.) |

Bugs the tests found in this PR's own code before it was committed: `pg_restore` needs an explicit `-d` (the
environment variable is ignored); the verifier compared a bigint string to zero and always reported a problem (now
cast, with a positive control so `SAFE TO USE` cannot be vacuous).

Not verified: building the `tools` image (including the PGDG apt install); running anything against Neon (direct-host
TLS, the Postgres major version of the project, creating the backup role there, dump size and transfer, compute use);
Hostinger (disk encryption, bind-mount ownership, healthcheck behaviour, the daemon over weeks); real data; key
custody. Restore tooling was exercised against local scratch databases only.

## Independent review (fresh-context reviewer, files read directly, nothing run against a network or database)

Twelve findings; dispositions:

| # | Severity | Finding | Disposition |
| --- | --- | --- | --- |
| 1 | high | Target-equals-live guard bypassable by host case / trailing dot / alias / no live URL set | Fixed twice over: names normalised (case, trailing dot, pooler) **and** `reconcile` now works only on a database `restore` created (marker table). Drill checks both the alias (`localhost` vs `127.0.0.1`) and the spelling. |
| 2 | medium | "SAFE TO USE" only relative to a possibly stale list | Record older than the dump is refused; old (>24 h) or empty records warn; message now states the record's export time. Residual limit documented. |
| 3 | medium | A leftover `.part`/`.sha256` suppresses the day's dump | Fixed (completed names only); test added. |
| 4 | medium | errexit off under `\|\|` could log ok after a failed `mv`/checksum | Fixed with explicit checks; test with a failing `mv`. |
| 5 | medium | Forged dump possible with write access (public key on VPS); checksum unchecked | Checksum now verified (damage); forgery documented as an accepted limit, not fixed. |
| 6 | medium/low | `sslmode` defaulted to `prefer` | Remote URLs must say `verify-full` or the tool refuses; test added. |
| 7 | low/med | Expired dumps persist while backups fail | Documented in DATA_LIFECYCLE.md and the runbook (unhealthy = urgent); behaviour unchanged. |
| 8 | low | Octal parsing of `030` | Fixed; test added. |
| 9 | low | Wrong database yields a "good" dump | Fixed (must contain `captures` and `capture_tombstones`); test added. |
| 10 | low | Role verification narrow | Widened (sequences, privileged built-in roles, CREATE on database/any schema); negative test grants INSERT and expects rollback. |
| 11 | low | Verifier wording broader than checks | Message reworded; cascade explained in docs. |
| 12 | low | `flag()`, dbname with `=`, file mode on overwrite, PGDG key pin | First three fixed. PGDG fingerprint pin **not done** (not verifiable here, and a wrong pin would break the build); accepted risk: key fetched over TLS from postgresql.org. |

## Second review round (bot reviews on #38 and #37) and the Neon dump finding

Found while reading the earlier staging stack (`fix/5-free-backups`): a **real Neon dump contains
`ALTER TABLE ONLY ... ALTER COLUMN ... SET (pg_attver=N);` lines that ordinary PostgreSQL rejects**, so the restore in the
first version of this PR (`pg_restore --exit-on-error`) would have failed on its first live dump. `restore.ts` now
converts the archive to SQL, strips exactly those lines (counted in its output), loads through `psql` with
`ON_ERROR_STOP`, and sends COMMIT only if `pg_restore` exited cleanly (otherwise ROLLBACK). The drill proves both a
Neon-style line (loads, stripped and counted) and a different bad line (fails, target left empty).

| Finding | Disposition |
| --- | --- |
| Deletion record read in two queries, timestamp after both | Fixed: one repeatable-read transaction; `exportedAt` is the transaction start time; restore requires it to be 60 s newer than the dump (`RESTORE_RECORD_MARGIN_SECONDS`, 0 only in the drill; default refusal is checked). |
| `exportedAt` not validated | Fixed. |
| Checksum read into memory | Fixed (streamed). |
| Marker already present in a later dump breaks the next restore | Fixed (replaced); runbook says drop it before promotion; `reconcile` refuses a marker older than 24 h. |
| `BACKUP_PGSSLMODE` could weaken TLS | Fixed for remote hosts; test added. |
| Env files might reach the image | The ignore file already excluded `**/*.env`; the tools image now also copies only four named files. |
| Drill mutates the shared test database in `npm test` | Not a defect under this repo's `fileParallelism: false`; the test now says so. |
| (#37) 20-minute wait after a retryable failure | Real bug in PR 2, fixed there: `nextDelayMs` (retry within 6 s; quota-deferred and finished failures do not poll hot). |
| (#37) OpenAI spend limit may only alert | Runbook reworded; verify in your dashboard; hard stops are a prepaid balance and revoking the key. |
| (#36) Truncated responses discard known usage | Not fixed here: the budget accounting is being rewritten in the unmerged `fix/1` stack; handle when integrating (see PR notes). |
