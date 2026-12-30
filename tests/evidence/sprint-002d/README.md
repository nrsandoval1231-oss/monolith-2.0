# Sprint 002D verification

> Historical excerpt. Totals apply to the original run.

Implementation `8ca6689d27f4f7142dd53d138a9d0dc3df56f72a` on `affab548b69f7e8b787bc964348f7fea45017e3d` (PR #62).

The [pending lifecycle remediation receipt](pending-lifecycle.md) records delayed-publication regressions, request bounds and follow-up verification for PR #63.

## Riverside writing replay

The frozen fixture includes an earlier Riverside utility call, the unrelated garden note, and a writer editing the saved Riverside utility update. A matching earlier call is the labeled opportunity. Idle Home, uninterrupted typing, dismissal in the current context, an owner-rejected link, deletion of its source and a change to the garden topic are silence cases. The late response test holds a real ready response until the writer has changed topic. That old opportunity is withdrawn and excluded from the eligible denominator. Explicit Undo outcomes are also excluded.

| Browser project | Eligible opportunities | Useful displays | Misses | Silence cases | Inappropriate displays | Last input to visible | After 1500 ms pause |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop Chromium | 1 | 1 | 0 | 6 | 0 | 1538 ms | 38 ms |
| Pixel 7 emulation | 1 | 1 | 0 | 6 | 0 | 1542 ms | 42 ms |

The observer records first DOM-visible presentation after the last input using the browser's real clock. The last column subtracts the configured pause. It includes any wait for save acknowledgment, current evidence and display, and measures DOM visibility rather than compositor paint. The two samples establish the synthetic regression and timing on this local fixture. Human-judged relevance and a representative p95 remain unmeasured. [Desktop measurements](metrics-desktop.json) · [Mobile measurements](metrics-mobile.json) · [Desktop topic change](topic-change-desktop.json) · [Mobile topic change](topic-change-mobile.json)

Both runs inspect the exact marked passages inline and check the draft, selection, URL and scroll. They exercise dismissal, confirmation, rejection and Undo, and keep the editor quiet after a related capture is deleted. The disabled-processing browser test saves and revises normally with no contextual display. The read-only API tests verify current revisions, owner isolation, title overrides, exact excerpts, rejected or deleted relationships and distinct choices within the three-item cap.

[Desktop screenshot](riverside-desktop.png) · [Mobile screenshot](riverside-mobile.png)

## Commands

| Command | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm run verify:fast -- --db` | Typecheck and 78 tests across 14 files passed |
| `npm run verify` | Typecheck, 401 tests across 59 files, web build passed |
| `npm run test:browser` | 92 passed on a clean rerun |
| `npm run test:browser:intelligence` | 20 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed |
| `npm run test:restore-drill` | 40/40 checks passed |

Initial browser runs overlapped a local Vite reload during edits. The affected autosave and focus cases passed after the application files were stable, including in the complete browser suites.

All databases were disposable local PostgreSQL with pgvector. Processing used deterministic synthetic fixtures or was disabled. No new database schema or role grants are required by contextual recall. Physical devices, screen readers, and comparison to the approved brand artwork remain outside this receipt.
