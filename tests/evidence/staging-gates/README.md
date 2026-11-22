# Staging gates rehearsal receipts (2026-11-15)

Local, deterministic, no network. Postgres 17 + pgvector in a throwaway container
(`pgvector/pgvector:pg17`, `monolith_test`, loopback port only, removed afterwards). The
"provider" is a mocked `fetch` answered by the fixture model, so the real usage
reservation code and processing pipeline run. Nothing here is live-provider or Neon evidence.

- `gates-tests.txt`: `tests/staging-gates.test.ts` (4 tests) and `tests/recall-context.test.ts` (13, one new).
- `restore-drill.txt`: `npm run test:restore-drill`, 15/15 checks, including three labelled KNOWN GAP checks.
- `full-suite.txt`: full vitest run with `--testTimeout=60000 --hookTimeout=60000`, 221/221 over 33 files (baseline 216).

The restore drill's object-task reconcile branch is unexercised: synthetic captures have no `original_ref` or artifacts, so no object deletion tasks exist.

Receipts are text only (D013) and contain no credentials, captures or real data. The
container password is a throwaway local value and is not recorded. Procedure and open
operator items: `tests/evidence/deploy/README.md` and `docs/DATA_LIFECYCLE.md`.

Note (2026-11-22): `restore-drill.txt` above was produced by the earlier drill, which ran `pg_dump -Fc | pg_restore` through a Docker container and reconciled with inline code. `tests/restore-drill.ts` now runs the shipped backup and restore tools (`infra/vps/`) against a local PostgreSQL on PATH; its receipt is in `tests/evidence/backup-restore/`.
