# Verification archive

These records concern their named historical revisions. Mixed receipts retain
local engineering and evaluation results only. Removed infrastructure checks
may still count toward original totals. Marked text files are excerpts.
Historical security-header results describe the policy at the tested revision.
Use the current repository commands for new verification. The original
synthetic Harbor scenario and its scored answers remain unchanged.

## Phase 1 verification receipts

Date: 2026-11-07. Base: merged foundation PR #1 (`4c7c2df`).
Synthetic fixture text only; no private captures or credentials are retained.

- `verification.txt`: `npm run verify` — strict TypeScript, 16 deterministic
  database/API tests, Vite production build.
- `browser.txt`: `npm run test:browser` — desktop Chromium and Pixel 7 emulation,
  real API/database; failure recovery, uncertain commit/retry, reload, fresh
  context retrieval, basic search, keyboard capture, 320px layout, multi-tab isolation, first-edit
  timestamps, conflict recovery and browser storage denial.
- `format.txt`: `npm run format:check`.
- `pagination-red.txt`, `rate-limit-red.txt`: regression failures retained before
  the corresponding fixes. Final results supersede these expected red receipts.
- `desktop-home.png`, `mobile-home.png`: capture-first home.
- `desktop-detail.png`, `mobile-detail.png`: synthetic original-source detail.
- `narrow-composer.png`: keyboard-tested 320px text composer.
- `review.md`: independent review and disposition of findings.
- `review-red.txt`, `keyboard-red.txt`, `storage-conflict-red.txt`,
  `session-storage-red.txt`: expected regressions captured before lifecycle fixes.
- `restart.txt`: real capture survives a local PostgreSQL container restart;
  the API reconnects without restarting. `restart-red.txt` records the prior
  idle-connection crash regression.
- `live-provider/README.md`: local live-model run on synthetic captures (2026-11).
- `dependencies.txt`: production dependency audit (zero reported vulnerabilities).

Environment: Node 24.22.1, npm 11.9.0, PostgreSQL 17 with pgvector in Docker;
exact JS dependency versions in `package-lock.json`. Docker volume persists
between application/browser sessions. Test DB names must end in `_test`; tests
truncate only that disposable database. Browser tests write synthetic data to
local development storage and use separate fresh contexts to prove DB retrieval.

Local browser tests use the explicit development identity. Production operation, backup restore/deletion, real mobile devices,
semantic quality and accessibility beyond browser/keyboard checks are unverified.
All final commands succeeded: 16 database/API tests, 14 browser checks, strict
typecheck, both builds, formatting, production dependency audit and DB restart.
No merge or deployment was performed.

Text receipts preserve command output with ANSI colors and trailing whitespace removed.
