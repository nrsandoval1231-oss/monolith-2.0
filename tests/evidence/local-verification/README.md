# Local verification — Windows and Linux — 2026-11-22

> Historical excerpt. Totals apply to the original run.

Initial base: `e39bac39c9d16cd809a631c1628a384272eda907` (synced main).
Initial branch: `verify/local-windows-alpha`. Local tests used synthetic data only.
These are historical checks of synthetic data on isolated databases.

## Local Linux validation (owner approved)

The owner selected local Linux testing of the unchanged backup program. Ubuntu
26.04 in WSL on this PC ran a canonical archive of commit
`49bafb6177f5524f068a8691d8708889dbe5fb69`, isolated on the Linux filesystem.
No Windows node_modules or ignored environment files were copied. A separate,
disposable `_test` database on the local Docker PostgreSQL 17.11 server was used;
both database URLs were checked for loopback, port 55437, and `_test` suffix.

| Check | Linux result | Receipt in `linux/` |
| --- | --- | --- |
| Tool/runtime versions | PostgreSQL clients 17.12, age/keygen 1.2.1, Node 22.22.1, npm 11.9.0 | `preflight.txt` |
| Dependency install | Exit 0; 215 packages added, 224 audited; existing 3 audit findings remain | `install-source-dependencies.txt` |
| Database migration | Exit 0 on isolated local test database | `preflight.txt` |
| `npm run test:restore-drill` | **33 passed / 0 failed** | `restore-drill.txt` |
| `npm run verify` | **50 passed / 0 failed files; 346 passed / 0 failed / 0 skipped tests**, typecheck and all application builds passed | `verify.txt` |
| `npm run format:check` | Exit 0 | `format-check.txt` |
| Source identity | Canonical archive SHA and backup/worker/package hashes retained; no program edits for Linux execution | `source-identity.txt`, `source-integrity.txt`, `check-out-source-integrity.txt` |
| Independent review | No material findings; all 1,224 archived files matched the tested tree; Linux evidence accepted only | `independent-review.txt` |
| Cleanup | Owned test database/source copy removed; zero remaining restore scratch databases; other local databases/tools retained | `cleanup.txt` |

Setup/run commands are retained in `commands.txt`, with checkout paths and the
default local fixture password redacted. Source comparison checks passed 8/8
(`source-integrity-check.txt`). No new screenshots or private capture data were
retained. Local path redactions and LF/trailing-space normalization preserve results.

Only the required Linux client 17 and age packages were added (no package removals
or upgrades, no database server installed). The PGDG signing-key fingerprint was
verified against PostgreSQL's official instructions. The existing Linux client 18
remains the default; this verification explicitly selects `/usr/lib/postgresql/17/bin`
on its process PATH. Repo dependencies and package-lock were unchanged.

The restore drill exercises actual encrypted dumps, strict POSIX permissions,
read-only role checks, rejection controls, and deletion reconciliation. Its
"KNOWN GAP" rows deliberately demonstrate the unsafe pre-reconciliation state;
later checks prove the reconciled copy excludes those deleted synthetic captures.
They are expected controls, not ignored test failures.

These Linux results do not replace or erase the native Windows failures below.

## Continuation after the owner requested further work

The current native Windows results below supersede the initial baseline. Receipts
are under `continuation/`; earlier totals describe the original checks.
PR #42 was merged externally during this work and contains only the baseline.
The follow-up branch `fix/windows-local-verification` adds the test repair and
continuation evidence; see `continuation/integration-base.txt`. The rebase did not
change the tested worker file or application sources.

| Check | Current result | Receipt in `continuation/` |
| --- | --- | --- |
| Required native tools | **5/5 version commands passed**: PostgreSQL clients 17.12; age/keygen1.3.2. Installed in user locations and on user PATH; no database service created | `native-tool-versions.txt`, `install-pg17-archive.txt`, `install-age.txt` |
| Worker-focused tests | **8 passed / 0 failed**; Windows invokes the actual CLI shutdown handler through test-only IPC, POSIX retains real OS SIGTERM | `worker-typecheck-fix.txt` |
| Handler mutation proof | Removing the idle wake call produces **1 failed / 7 unselected**; restoring it produces **1 passed / 7 unselected** | `worker-handler-mutation-red.txt`, `worker-handler-restored-green.txt` |
| Final native `npm run verify` | Typecheck passed. Files: **48 passed / 2 failed**. Tests: **333 passed / 13 failed / 0 skipped / 346 total**. Build stage not reached. | `verify-native.txt` |
| Separate final application builds | **3/3 completed** | `build.txt` |
| Format check | Exit 0 | `format-check.txt` |
| Native restore drill | **3 passed checks**, then aborts before check4; no complete33-check result | `restore-drill-native.txt`, `shell-path-diagnostic.txt` |

The fourteen backup tests previously skipped on missing tools now execute: two
pass, twelve fail. Together with the restore-drill failure, these account for all
thirteen current failures. They reject Windows paths passed to the POSIX backup
script (`BACKUP_DIR`); the drill separately tries to spawn an external `mkdir`
which does not exist on native Windows. These are retained failures, not skips.
Native Windows DACL/secret-file protection also requires explicit implementation;
loosening POSIX mode checks is not an acceptable substitute. See the source-only
`native-restore-assessment.txt`. The default Bash on this PC launches WSL, whose
own PostgreSQL18 tools are a separate environment, not the installed native17 tools.

Windows installer launch was canceled twice, despite the owner's reported
approval. The tools were installed from the official PostgreSQL/EDB ZIP
distribution instead; no alternative dump program, mock, or container was used
to make the native drill pass. The vendor page provides no archive checksum;
the recorded ZIP SHA256 is a local fingerprint, not publisher-checksum validation.

## Initial baseline results (before continuation)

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
| Separate `npm run build` | Exit 0; web build completed | `build.txt` |
| `npm run format:check` | Exit 0 before and after the source change | `format-check.txt`, `format-check-final.txt` |
| `npm run test:restore-drill` | Exit 1; missing `psql` (`ENOENT`); **0 of 33 checks completed** | `restore-drill.txt`, `preflight.txt` |
| Linux worker graceful stop | **3 passed / 0 failed**: fixture startup/version, exit 0 on SIGTERM, stop within 10 seconds (0.177 s) despite 3600-second idle wait | `container-worker-shutdown.txt` |
| Dependency audit | **3 findings: 2 critical, 1 moderate** in existing test tooling (`vitest`, `@vitest/mocker`, `tinypool`). No automatic dependency updates. | `npm-audit.json`, `npm-audit-status.txt` |

## Small local fix

The initial database start failed because another PostgreSQL process already used
5432. `docker-compose.yml` now accepts `MONOLITH_DB_PORT`, defaulting to the existing
5432, and retains loopback-only binding. `.env.example` documents keeping the
database/test connection ports in agreement. This PC uses 55437 in its ignored
`.env`; unrelated PostgreSQL was left running. Before/after receipts above prove
the fix. No dependencies or services were added. This evidence index is requested
verification documentation in the existing evidence system.

## Historical baseline failures and limits (before continuation)

The following describes the first run. Native tools and worker-handler coverage
have since been repaired, as recorded in the current continuation section above.

- Backup suite: setup cannot spawn `psql`; all 14 tests skipped. The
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
