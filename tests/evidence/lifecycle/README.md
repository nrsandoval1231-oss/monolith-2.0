# PR #3 verification receipts

Base: PR #2 confirmed merged at `f5cebd0ad280089059757f3b888bef6e00259538`.
Date: 2026-11-07. Node 24.22.1/npm 11.9.0; real PostgreSQL 17/pgvector in Docker.
All fixtures and screenshots contain synthetic text. No private capture, API
credential or exported personal dataset is committed.

- `migrations.txt`: `npm run db:migrate` twice, proving upgrade and safe rerun.
- `verification.txt`: `npm run verify` — typecheck, **33 passing real-DB/API tests**,
  Vite build and Cloudflare Worker **dry-run** bundle. Includes every Phase 1 test.
- `browser.txt`: `npm run test:browser` — **28 passing checks** on desktop Chromium
  and Pixel 7 emulation, including the full acceptance journey and Phase 1 suite.
- `acceptance.txt`: final desktop/mobile acceptance rerun after clarifying that
  active-data deletion does not erase backups or exported files.
- `draft-cleanup.txt`: current authenticated-subject browser cleanup/retry checks.
- `restart.txt`: `npm run test:restart` — capture survives local PostgreSQL restart
  and the API reconnects without application restart (not a backup restore test).
- `format.txt`: `npm run format:check`.
- `security.txt`: `npm audit --omit=dev` — zero reported vulnerabilities. Ownership,
  signed identity, origin, immutability and restricted-role checks are in tests.
- `review.md`: independent findings, fix disposition and production limits.
- `review-red.txt`, `grants-red.txt`: observed failures that motivated review
  and runtime-grant fixes. Final passing receipts supersede these expected reds.
- `desktop-history.png`, `mobile-history.png`: actual user correction history.
- `desktop-delete-confirmation.png`, `mobile-delete-confirmation.png`: intentional
  deletion and active-storage/backup distinction.
- `phase1-*.png`: refreshed regression screenshots; older Phase 1 receipts and
  screenshots in the parent folder remain untouched.

The export snapshot test blocks a real PostgreSQL cursor while a second
connection commits a new capture; the export remains at its original snapshot.
Budget tests span multiple cursor batches and reject over-limit documents.
Deletion tests seed actual derivative rows, verify transactional rollback and
race retry/correction against deletion. A temporary restricted NOLOGIN role is
created and removed by the least-privilege test in the disposable `_test` DB.
Browser tests simulate a lost response **after** actual commits, as well as
holding stale successful reads until another tab has completed deletion.

Production sign-in, Hyperdrive, real edge limiter, backups/retention and future
R2 cleanup are not provisioned or validated. The policy lists those blockers.
No merge, deploy, analytics or capture-content telemetry was introduced.
Text receipts remove only ANSI coloring/trailing whitespace for readable diffs.
