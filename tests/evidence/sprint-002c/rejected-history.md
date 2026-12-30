# Rejected relationship history · PR #62 re-review

> Historical excerpt. Totals apply to the original run.

Verified implementation `d166282dba211e4e33881e353d83d4fe5bcb0f8a`. The original PR head was `e3e181a53b1800e0e8650fa4e717a132426bc3e7`.

## Fix and regression evidence

- The active query returns at most 30 accepted or suggested relationships. A separate owner-scoped read returns up to 30 eligible rejected links per page, ordered by stable relationship ID. Both endpoints expose the same review controls and exact saved passages.
- The 34-note database and API regression uses the leased fixture worker. A rejected link disappears from both full active lists and remains available via either endpoint after reread and reprocessing. Paging returns all 33 rejections over 30 and 3 rows. Undo from the opposite endpoint restores the prior applicable decision. Foreign owners, stale revisions, deletion and immutable review history are exercised.
- On `e3e181a`, the same API regression reached the two full active shelves with the rejected pair missing and received a 404 for the rejected lookup. The remediated API suite passed all eight tests.
- The 33-note Playwright journey starts with 32 links incident to each endpoint. It rejects a pair with full active lists, reloads, opens the exact cited passage from history, reprocesses the note and fetches a second history page. Explicit Undo from the opposite endpoint brings the link back to the active list. The focused original Riverside and dense-history journeys passed on desktop and mobile.
- The projection regression verifies that an older review sequence which restored a rejection through Undo still has an Undo control. Remember and Explore remain clear until an explicit reversal. The populated restore drill reads rejected links from history and confirms that reconciling a deleted endpoint removes its link and review records.

## Verification

| Command | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm run verify:fast -- --db` | Typecheck and 213 tests across 29 files passed |
| `npm run verify` | Typecheck, 397 tests across 58 files, web build passed |
| `npm run test:browser` | 90 passed |
| `npm run test:browser:intelligence` | 16 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed |
| `npm run test:browser:intelligence -- --grep 'rejected relationships stay\|Riverside editor opens'` | 4 passed |
| `npm run test:restore-drill` | 40/40 checks passed |

The remediation uses the existing database schema and role permissions. Verification used disposable local PostgreSQL with pgvector, deterministic synthetic notes, desktop Chromium and mobile emulation. The existing physical-device, screen-reader and provider checks remain outstanding.
