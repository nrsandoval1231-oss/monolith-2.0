# Sprint 002C verification

> Historical excerpt. Totals apply to the original run.

Implementation `8cc8d85f773b070755d3791286e4f3a361b9b924` on `fc3f0f29c7e669c42745b55b88ed32bde951f503` (PR #60).

## Synthetic evidence

- Riverside linking pairs exact current owner-written passages. It separates unrelated notes and ambiguous same-name contacts, including a separate project with the same name. Explicit follow-up direction stays later to earlier regardless of processing order. Shared contact links require an explicitly attached matching mailbox.
- Confirm, reject and undo persist through duplicate requests and reprocessing. A confirmed result carries only while both supporting revisions and quoted passages still qualify. Rejection suppresses the pair in the editor, Remember and Explore. Foreign notes, late jobs, changed revisions and corrections, and deleted endpoints cannot enter the current projection.
- A previously processed 002B note gains relationships during a local idle scan without new model jobs. The fresh processor role can publish a pair and republish its updated revision through the actual grants bootstrap. API-only review writes remain unavailable to the processor.
- Browser tests exercise keyboard confirmation, persisted review and undo after reload, exact marks in both cited revisions, and delayed responses for a superseded editor revision. Existing draft recovery tests exercise Web Locks enabled and disabled.
- The populated restore drill retains the surviving accepted link with its exact passages and removes links and review events for a deleted endpoint during reconciliation.

## Commands

| Command | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm run verify:fast -- --db` | Typecheck and 212 tests across 29 files passed |
| `npm run verify` | 396 tests across 58 files, typecheck, web build passed |
| `npm run test:browser` | 90 passed on a fresh database |
| `npm run test:browser:intelligence` | 14 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed |
| `npm run test:restore-drill` | 40/40 checks passed |

The deployment bootstrap and both `psql` grant scripts passed on disposable roles. The processor can publish generated links, and the API role can append reviews without rewriting review history.

An initial standard browser run saw a transient HTTP 500 from the local server during the desktop two-tab conflict case. That case and the entire suite passed on a clean rerun.

Verification used disposable PostgreSQL/pgvector databases, deterministic synthetic fixtures and Chromium desktop and Pixel 7 emulation. Focused screenshots show the actual relationship inspection surface. [Desktop](riverside-desktop.png) · [Mobile emulation](riverside-mobile.png)

## Limits

Matching is deliberately conservative. An undated or uncertain update can remain an undirected shared-project suggestion. Remember displays links only when both proof passages are among its existing selected results. The active editor projection is bounded to 30 links. Eligible rejections are available through separate, paginated history from either endpoint. Legacy memory-edge and review history remain available via the existing interfaces for compatibility. Physical device and screen-reader testing, live-provider quality and the D022 human relevance targets remain unmeasured. Contextual timing, advanced ranking and Universe redesign belong to later sprints.

## Independent review remediation

See [Rejected relationship history](rejected-history.md) for the dense-graph regression and re-review verification.
