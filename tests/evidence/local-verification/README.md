# Windows local verification — 2026-11-22

Base: `e39bac39c9d16cd809a631c1628a384272eda907` (synced main).
Branch: `verify/local-windows-alpha`. Synthetic local data only. No merge,
deployment, live database, provider inference, or VPS command was performed.
This is a partial local verification result, not alpha admission. **Alpha: NO-GO.**

## Results

| Check | Actual result | Text receipt |
| --- | --- | --- |
| Docker Desktop | Running; Docker server 29.9.3 | `preflight.txt` |
| `npm ci` | Exit 0; 210 packages added, 219 audited | `npm-ci.txt` |
| Initial `npm run db:up` | Exit 1; existing Windows PostgreSQL owns port 5432 | `db-up.txt`, `port-diagnostic.txt` |
| Final `npm run db:up` | Exit 0; local port 55437, healthy container | `db-up-final.txt` |
| Compose port regression checks | **3 passed / 0 failed**: default loopback port, override loopback port, unchanged container port | `compose-port-check.txt` |
| `npm run db:migrate` | Exit 0; migrations applied | `db-migrate.txt` |
| Server version | PostgreSQL 17.11, pgvector pg17 image | `db-version.txt` |
| `npm run verify` | Exit 1. Typecheck passed. Files: **47 passed / 3 failed / 50 total**. Tests: **330 passed / 2 failed / 14 skipped / 346 total**. One suite setup failure accounts for the skipped tests. Build stage was not reached. | `verify.txt` |
| Separate `npm run build` | Exit 0; web, API and worker builds completed (Worker packaging uses `--dry-run`) | `build.txt` |
| `npm run format:check` | Exit 0 before and after the source change | `format-check.txt`, `format-check-final.txt` |
| `npm run test:restore-drill` | Exit 1; missing `psql` (`ENOENT`); **0 of 33 checks completed** | `restore-drill.txt`, `preflight.txt` |
| `cd infra/vps; docker compose --profile backup build` | Exit 0; **2 of 2 images built**, including PGDG install | `docker-build-initial.txt`, `image-identities.txt` |
| Processor on read-only root with `/tmp` tmpfs | Disabled mode reaches the expected controlled exit 1; fixture one-shot reaches startup and empty batch with exit 0 | `container-smoke-initial.txt`, `container-worker-fixture.txt` |
| Tools on read-only root with `/tmp` tmpfs | `pg_dump`, `pg_restore`, `psql` **17.12**; age and age-keygen **1.1.1**. Backup entrypoint executes; no-backup healthcheck exits 1 as expected. Restore TypeScript loads and rejects unknown `--help` with documented usage/exit 2. These are packaging checks, not a restore drill. | `container-smoke-initial.txt`, `container-tools-smoke.txt` |
| Linux worker graceful stop | **3 passed / 0 failed**: fixture startup/version, exit 0 on SIGTERM, stop within 10 seconds (0.177 s) despite 3600-second idle wait | `container-worker-shutdown.txt` |
| Dependency audit | **3 findings: 2 critical, 1 moderate** in existing test tooling (`vitest`, `@vitest/mocker`, `tinypool`). No automatic dependency updates. | `npm-audit.json`, `npm-audit-status.txt` |
| SSH | Not attempted after owner selected “leave SSH unverified for now”; address/image excluded | `ssh-status.txt` |
| Windows backup task | `MonolithStagingBackup` exists, Ready, next listed run 2026-11-23 03:00. Owner chose to discuss removal after VPS backups pass; unchanged. | `preflight.txt`, `ssh-status.txt` |

## Small local fix

The initial database start failed because another PostgreSQL process already used
5432. `docker-compose.yml` now accepts `MONOLITH_DB_PORT`, defaulting to the existing
5432, and retains loopback-only binding. `.env.example` documents keeping the
database/test connection ports in agreement. This PC uses 55437 in its ignored
`.env`; unrelated PostgreSQL was left running. Before/after receipts above prove
the fix. No dependencies or services were added. This evidence index is requested
verification documentation in the existing evidence system.

## What failed and what remains unknown

- `vps-backup.test.ts`: setup cannot spawn `psql`; all 14 tests skipped. The
  restore-drill test also fails before tooling initialization completes.
- `worker.test.ts`: Windows `child.kill("SIGTERM")` reports a signal termination
  with no numeric exit code, while the test expects a graceful numeric zero. The
  assertions were preserved. The Linux container separately demonstrates graceful
  stop; the native Windows test remains failed. Node documents the Windows forceful
  termination behavior in [the child-process reference](https://nodejs.org/api/child_process.html#subprocesskillsignal).
- Host PATH lacks `psql`, `pg_dump`, `pg_restore`, `age`, and `age-keygen`. PostgreSQL
  18 is installed under Program Files, but it does not meet the requested major 17.
  No substitute tooling, containers, PATH shims, or skipped-test edits were used to
  make the native drill pass. Container tools were checked only as their own image
  packaging acceptance. Native backup/restore behavior and any further Windows
  shell/path/permissions issues remain unverified.
- The restored-data/deletion behavior, live Neon roles, provider quality/cost,
  Cloudflare settings, VPS setup/backups and real-device acceptance remain open.
  No owner-action row is closed by these local results.

The independent Astra review found no material issue in this bounded candidate;
that review accepts the accuracy of partial evidence, not alpha admission.
Runtime commands are retained in `container-commands.txt`; corresponding image
identities are in `image-identities.txt`. Local checkout paths in stack traces
are replaced with `<CHECKOUT>`; outcomes and counts are unchanged.
Receipt line endings and trailing whitespace are normalized for Git.

## Install the missing tools, then rerun

1. Use the [official PostgreSQL Windows download page](https://www.postgresql.org/download/windows/)
   to get the **17** installer. Select the command-line tools. A second local server
   is unnecessary. Add its `bin` folder (normally `C:\Program Files\PostgreSQL\17\bin`)
   to your Windows user PATH.
2. Install age using the command in the [publisher's instructions](https://github.com/FiloSottile/age#installation):
   `winget install --id FiloSottile.age`. Both `age` and `age-keygen` must be on PATH.
3. Open a fresh terminal. Check `psql --version`, `pg_dump --version`, and
   `pg_restore --version` all say **17**; check `age --version` and `age-keygen --version`.
4. Set `TEST_DATABASE_URL` to the disposable local `_test` database on port **55437**
   using the local-only values from `.env.example`, then rerun `npm run verify` and
   `npm run test:restore-drill`, retaining new receipts. Installation alone is not
   evidence that the Windows drill passes.

## Next owner actions this builder can assist with

All nine rows in `docs/MONOLITH_PRIVATE_PILOT_READINESS.md` remain open. With
specific approval for each live action, assist with: (1) deploy/version evidence,
(2) VPS setup and restricted-role checks, (3) encrypted backups, (4) isolated live
restore/deletion checks, (5) recording owner-reviewed provider terms/spend controls,
(6) synthetic first run and medium-effort evaluation, (7) Access/configuration
checks, (8) recording owner-performed phone/desktop acceptance, and (9) recording
the owner's real-capture start date and daily routine. The owner supplies secrets
directly in the relevant application/terminal, signs off device use, and decides
when personal-data admission begins. Recommended next live work after local
blockers are resolved: rows 1–3, each separately approved.
