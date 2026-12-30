# Local validation — November 16, 2026

> Historical excerpt. Totals apply to the original run.

## What actually ran

See the adjacent command receipts (ANSI decoration and trailing whitespace removed; result text preserved). All local data was synthetic, on a newly created local PostgreSQL 17/pgvector instance. No provider, production DB or GitHub App credential was available. No credentials were rotated, resources purchased, production configuration changed, code merged or application deployed.

- `npm ci`; local migrations 001–010; `npm run verify`: typecheck, 221/221 tests across 33 files, web build passed. The test environment was local.
- Production dependency audit: zero reported vulnerabilities.
- Standard desktop/mobile Chromium: 76/76 pass.
- Nine-source/seven-question retrieval fixture evaluation: macro recall@8, precision@8 and source attribution each 1.0 for this run. These are deterministic fixture results, not live quality.
- Disposable restore drill: 15/15 pass, including KNOWN GAP reproductions and manual reconciliation. This proves the procedure locally.
- Disabled-provider HTTP pilot acceptance passes, including PostgreSQL restart.
- Canonical desktop/mobile lifecycle and renderer checks: 4/4 pass. Isolated intelligence-browser rerun: 10/10 pass. Repaired standalone fixture HTTP intelligence acceptance passes, including database restart.
- Production-build CSP rerun: 1/1 pass with explicit CLI `--timeout=90000`, unchanged test assertions. The case took 43.6 seconds (57.7 seconds with setup); the initial 30-second attempt failed. No CSP violations or page errors were reported. This check used local emulation.

### Repair found during execution

The standalone `test:intelligence:acceptance` expected all three sources for a direction-only question. The existing retrieval evaluation correctly expects the two direction sources; the interface source is a distinct decision. The repaired harness checks the original narrow question against those two sources, then explicitly asks about the interface before requiring all three. All existing deletion, source, isolation, export and restart assertions remain. This changes the acceptance harness, not application recall behavior. Independent review is still required before merge; no independent approval is claimed.

### Harness limitations and failures

The first intelligence browser attempt overlapped the disabled-provider pilot's database restart: its mobile case failed (9 passed/1 failed). This was an orchestration error in this audit; the subsequent sequential rerun passed 10/10 without overlapping restarts. The initial CSP test timed out during its software-WebGL frame probe with no recorded CSP violation or page error. The isolated rerun passed with the documented larger CLI timeout; the original failure remains retained. Software rendering does not certify physical-device performance.
