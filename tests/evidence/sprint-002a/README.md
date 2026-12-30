# Sprint 002A harness and design verification

> Historical excerpt. Totals apply to the original run.

Synced main from the merge of PR #57 at `b8536f09b80a09b698a069742ea93abe4f8daef4`. The tested harness commit is `61891900bba7becb009778ff02c11d653020326e`. The app, database and worker trees match the synced main commit.

Checks ran in the workspace with Node, local disposable PostgreSQL 17 with pgvector and synthetic fixtures. Browser suites exercised the unchanged app on separate databases for disabled processing and deterministic fixture processing.

| Command | Result |
| --- | --- |
| `npm ci` | Completed |
| `npm run verify:fast -- --plan` | Reported mapped checks and disclosed the browser skip |
| `npm run verify:fast` | TypeScript and 46 tests in 8 files, 15.3 seconds wall time |
| `npm run verify:fast -- --browser` | TypeScript, 46 tests and both mapped desktop/mobile brand cases |
| `npm run verify` | 370 tests in 53 files, TypeScript, web build |
| `npm run test:browser` | 84 passed, including all six Sprint 001B cross-tab cases and all 16 Sprint 001A reliability cases |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:intelligence` | 10 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed with WebGL |
| `npm run test:restore-drill` | 34 of 34 checks passed |

The new runner tests cover committed and uncommitted changes, including staged, unstaged and untracked paths. They verify documentation-only plans, focused mapping and refusal of unsafe database URLs. The default run selects tests using local Git history. Disposable database and browser checks are explicit opt-ins.

The existing browser suites verify runtime behavior and preserve Sprint 001B coverage. The approved Sage & Clay artwork and 04 board remain outstanding for visual comparison. Physical-device, screen-reader and owner visual sign-off remain separate checks.
