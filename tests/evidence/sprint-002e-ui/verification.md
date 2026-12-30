# Sprint 002E · Canonical UI verification

> Historical excerpt. Totals apply to the original run.

Implementation `8eece94d87497c0d4e81b522c71c9e8f9e3665bc` on main `ab399e2ae5bd9e2fa7e2e26060fea6529ccb7ef2`. This branch contains the canonical interface. Markdown portability has its own review branch.

## Acceptance

The eight owner-approved PNGs were opened and inspected before UI edits. The [visual comparison](README.md) pairs each relevant board with actual desktop and mobile captures. It covers the quiet editor, active writing, contextual recall, keyword results, sourced answers, exact cited passage, overhead and rotated Universe, project focus and the connected-note reader.

A mobile preview first exposed scroll loss after closing a cited note. The updated replay checks the highlighted passage in the initial detail viewport and exact scroll restoration on return. An integration browser run also detected duplicate editor instances following detail updates. The React trace showed the editor and lifecycle controls shared the same key. They now use distinct keys, and the Riverside edit regression checks that exactly one editor survives acknowledgment. The Explore tests use a software WebGL context and saved relationships, check deletion and fallback, and compare the camera pose restored after following a connection.

The session-recovery browser fixture omitted the graph projection bounds and expected the earlier empty-state heading. It now supplies the full graph contract and checks the canonical empty state. Session loss, retry, navigation and recovery assertions remain in place.

All checks ran on local disposable PostgreSQL with pgvector and synthetic data. Browser suites used fixture processing or processing disabled. The build commands use for the API and worker.

## Commands

| Command | Result |
| --- | --- |
| `npm ci` | Passed on the updated lockfile |
| `npm run verify:fast -- --db` | Typecheck and 93 tests across 15 files passed |
| `npm run verify` | Typecheck, 418 tests across 60 files, the web build passed |
| `npm run test:browser` | 94 passed on the final desktop and mobile rerun |
| `npm run test:browser:intelligence` | 24 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed with the shipped policy and actual WebGL canvas |
| `npx playwright test --config=playwright.sprint-002e.config.ts` | Desktop and mobile passed, plus a supplemental mobile capture pass |
| `npm run test:restore-drill` | 40/40 checks passed |
| `git merge-tree --write-tree` followed by `npm ci` and `npm run typecheck` | The dry combined tree with Markdown resolved, installed and typechecked |
