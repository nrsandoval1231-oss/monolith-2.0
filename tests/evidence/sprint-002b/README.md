# Sprint 002B verification

> Historical excerpt. Totals apply to the original run.

Implementation commit `f9cb9c829db86e524ac1cf67cee86ef50a8b6cfd`, based on main `4539a299313cc72ae2d6117b7749a9e995cb83b4` (PR #59).

## Riverside regressions

- The real PostgreSQL/API suite starts with three untitled notes and finds the latest Riverside text while processing is disabled. It then enables the fixture worker, which organizes both Riverside notes under one project while keeping the garden note and its unqualified Jo mention separate. One note can appear in a person, a project, a topic and a date collection without duplication.
- Owner title and tag changes, intentionally empty tags and hidden memberships survive duplicate requests, reprocessing and a new note revision. Returning to automatic metadata and restoring membership work. Concurrent and stale owner changes receive a conflict. JSON export retains active metadata and owner choices.
- Delayed extraction cannot publish for a superseded note, correction generation, expired lease or deleted capture. Terminal failures remain visible after retries. A second owner cannot see the first owner's note organization. The restore drill checks preserved live metadata and cascades for deleted notes.
- Desktop Chromium and Pixel 7 emulation cover capture with automatic organization disabled, stale metadata responses after a newer edit, and the Riverside organization journey. The standard suite still covers recovery with and without Web Locks, immutable retry operations, deletion and late search results.

## Verification environment

Node 24.22.3, npm 11.19.1, PostgreSQL/pgvector 17.12, Playwright Chromium and local backup tools. All data was synthetic. Each browser suite used a disposable loopback database. The model tests used deterministic fixtures and mocked provider responses. No production systems or live model providers were contacted.

## Command results

| Command | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm run verify:fast` | Typecheck and 48 tests across 8 files passed |
| `npm run verify` | Typecheck, 383 tests across 55 files, web build passed |
| `npm run test:browser` | 88 passed |
| `npm run test:browser:intelligence` | 12 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed |
| `npm run test:browser:intelligence -- --grep 'Riverside organization'` | 2 passed after the final UI styling change |
| `npm run test:restore-drill` | 37/37 checks passed |

Both least-privilege grant scripts ran successfully against a disposable runtime role. Local verification also exercised exact JSON snapshot concurrency and backup/deletion cleanup. The initial verification exposed a PostgreSQL scratch cleanup race caused by forced drops while closed pools were still disconnecting. Normal scratch drops resolved it without changing restore assertions.

Riverside organization panel screenshots from the final focused run. [Desktop](riverside-desktop.png) · [Mobile emulation](riverside-mobile.png)

## Outstanding checks

Independent review is pending. Live-provider organization quality and latency, physical-device and screen-reader review, and comparison with the approved Sage & Clay board remain unverified. The approved source artwork remains absent. The later relationship, contextual recall and Markdown export phases retain their own acceptance gates.

## Independent review remediation

See the [processor grants receipt](processor-grants.md) for the restricted-role regression, worker permission audit and re-review verification.
