# Local verification — Windows and Linux — 2026-11-22

Initial base: `e39bac39c9d16cd809a631c1628a384272eda907` (synced main).
Initial branch: `verify/local-windows-alpha`. Local tests used synthetic data only.
The owner subsequently approved SSH and limited VPS preparation below. No builder
merge, application activation, live database operation or provider inference occurred.
Linux engineering verification now passes. Native Windows backup checks remain
failed. This is not live alpha admission. **Alpha: NO-GO.**

## Approved VPS preparation

The owner separately approved the existing-key SSH check and VPS preparation.
Inspection found existing Docker/Git and four containers, with n8n and Traefik
running. Their configuration, firewall and SSH settings were preserved. The original
empty-host assumption was incorrect; shared-host use was explicitly approved by the owner (D019), preserving existing services. Root/password SSH and inactive UFW remain an outstanding
hardening boundary, not a completed security setup.

| Check/action | Result | Receipt |
| --- | --- | --- |
| Existing-key SSH | Exit 0, no new key/fingerprint acceptance | `ssh-connection-check.txt` |
| Initial host inspection | Metadata emitted, then exit 127 from CRLF transport; later encoded delivery resolved it | `vps-inspection.txt`, `vps-existing-services.txt` |
| Runtime account/directories | Password-locked monolith user, Docker group, protected directories; existing public key only | `vps-user-preparation.txt`, `vps-source-preparation.txt` |
| Account daemon access | SSH as monolith, actual Docker daemon 29.6.2 query, key file mode 600 and source readability passed | `vps-monolith-daemon-check.txt` |
| Source staging | Canonical e113c198eb97b59a99ec6746410c89c3853c5003 archive SHA verified; no private env files | `vps-source-preparation.txt` |
| VPS image build | **2 images built**; container ID inventory unchanged | `vps-image-build.txt` |
| Final host inspection | n8n/Traefik 2 running, **0 Monolith services**, **0 secret env files**; network-disabled/read-only tools report PostgreSQL 17.12/age 1.1.1 | `vps-final-inspection.txt` |

The original account-check command proved only SSH and Compose client availability;
the later daemon check supplies the missing evidence. Account setup output is a
clearly labeled transcription after its receipt path was reused by image build.
Executed payloads/provenance limits are in `vps-preparation-commands.txt`. No live
Neon role/migration, backup, Cloudflare deployment or OpenAI call occurred. No age
backup key or model/database secret has been placed on the VPS. Host preparation
is partial owner-action 2 progress, not processor acceptance or alpha admission.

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
| `npm run verify` | **50 passed / 0 failed files; 346 passed / 0 failed / 0 skipped tests**, typecheck and all 3 application builds passed | `verify.txt` |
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
They also do not prove Hostinger/Neon/Cloudflare/OpenAI operation: the live VPS is
Ubuntu 24.04, and live roles, backups, restores, access, provider quality/spending,
physical-device sign-off and personal-data admission still require owner evidence.
No live owner-action row is closed by this local run.

## Continuation after the owner requested further work

The current native Windows results below supersede the initial baseline. Receipts
are under `continuation/`; earlier receipts remain unchanged as historical evidence.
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
| Separate final application builds | **3/3 completed**, Worker packaging dry-run only | `build.txt` |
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

The three existing dependency audit findings remain open. They concern dev
tooling, which is also present in VPS image layers because root tooling is
installed there. No dependency upgrade was mixed into this PR; see
`dependency-assessment.txt`. SSH and the Windows scheduled task remain unchanged.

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

## Historical baseline failures and limits (before continuation)

The following describes the first run. Native tools and worker-handler coverage
have since been repaired, as recorded in the current continuation section above.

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

## Historical installation instructions (now completed)

These were the initial next steps. The actual completed installation and rerun
results are retained in `continuation/`; reinstalling the tools is unnecessary.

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
