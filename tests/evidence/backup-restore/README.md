# PR 3 — backups and restore: retained receipts

Run 2026-11-22 in a cloud sandbox on branch `claude/monolith-pr3-backups`, stacked on PR 2 (#37) and PR 1 (#36).
Database: PostgreSQL 16.15 + pgvector from Ubuntu packages on 127.0.0.1 (`monolith_test` plus throwaway scratch
databases created and dropped by the drill); `pg_dump`/`pg_restore`/`psql` 16.15 (same major version, which
`backup.sh` enforces); `age` 1.1.1. Docker had no daemon: the `tools` image was not built. Synthetic data only;
no Neon, VPS, provider or real capture was touched. No credential appears in any receipt.

| File | What it shows |
| --- | --- |
| `restore-drill.txt` | `npm run test:restore-drill`: **27/27 checks**, running the shipped `backup-role.sql`, `backup.sh` (age-encrypted), `restore.ts` and `reconcile.ts`. Includes the three KNOWN GAP checks (capture deleted after the dump reappears; capture created and deleted after the dump has no tombstone; a stale retry before reconciliation creates a new id under the deleted key), their closure after reconciliation, the pending object-task path, a verifier positive control, idempotent re-run, and the safety refusals (live target, no deletion-record choice, wrong key, non-empty target). |
| `verify.txt` | `npm run verify`: typecheck clean, **36 test files / 245 tests passed** (PR 2 head: 34 / 236; new `tests/backup.test.ts` 8, `tests/restore-drill.test.ts` 1), builds ok. exit 0. |
| `format-check.txt` | `npm run format:check`: clean. exit 0. |
| `red-mutated-backup-script.txt` | `tests/backup.test.ts` against a deliberately sabotaged `backup.sh` (minimum-keep 0, directory chmod removed, retention window x10): 3 tests fail. The script was restored afterwards. |
| `compose-config.txt` | `docker compose config` parses `infra/vps/compose.yaml`; plain `up` starts only `processor`; no published ports. (This check found a duplicate-key bug in PR 2's compose file, fixed there as `8140c3f`.) |

Bugs the tests found in this PR's own code before it was committed: `pg_restore` needs an explicit `-d` (the
environment variable is ignored); the verifier compared a bigint string to zero and always reported a problem (now
cast, with a positive control so `SAFE TO USE` cannot be vacuous).

Not verified: building the `tools` image (including the PGDG apt install); running anything against Neon (direct-host
TLS, the Postgres major version of the project, creating the backup role there, dump size and transfer, compute use);
Hostinger (disk encryption, bind-mount ownership, healthcheck behaviour, the daemon over weeks); real data; key
custody. Restore tooling was exercised against local scratch databases only.
