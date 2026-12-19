# Sprint 001A verification

Remediation continues PR #57 from `c5c760d`, stacked on PR #56. Database and browser runs use separate disposable PostgreSQL 17 databases with pgvector. Browser recall and Explore checks use the deterministic fixture adapter. The notebook checks run with model processing disabled.

## Baseline and regressions

| Finding | Observed at `c5c760d` | Regression check |
| --- | --- | --- |
| Unconfirmed save responses erased work | A generic 404 or 410 reset the editor. A detached 404 removed the recoverable draft. | Hold the write response, add text, then reject it. Confirm the frozen request and newer text survive. Verify that a real tombstone still clears the draft and that a generic 404 during recovery preserves the edit. |
| A conflict review crossed draft boundaries | After switching from A to B, A's held response appeared in B's conflict panel. | Release A only after B enters conflict. Check that B's resolution posts B's note ID, text and expected version. |
| Recovery replaced unprotected typing | After storage began throwing, an outstanding recovery read replaced the text entered while it was pending. | Hold the recovery read, make writes fail, type, then release the response. The active text stays in place and the other draft remains available. |
| Obsolete jobs masked current failure state | Exhausted retries and daily quota deferral left the capture stuck in `processing`. | Leave pending work for an older note version, correction or generation. Check terminal failure, retry exhaustion, quota deferral and the queue counters. |

The baseline desktop run had 5 failures and 1 pass. The passing case confirmed deletion against a real database tombstone. All four new processing checks failed on the baseline. The browser suite also checks that automatic retries stop after the configured attempts and a manual retry uses the same payload.

## Verification

| Command | Result |
| --- | --- |
| `npm ci` | Completed |
| `npm run verify` | 367 tests in 52 files, TypeScript and local builds passed |
| `npm run test:browser` | 78 passed, including all 16 reliability checks across desktop and mobile |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:intelligence` | 10 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed with the WebGL renderer |
| `npm run test:restore-drill` | 34 of 34 checks passed |

## Limits

The browser suites use desktop Chromium and Pixel 7 emulation. Physical devices, screen readers and browsers without Web Locks still need separate coverage. Storage denial leaves the latest unacknowledged text in the open editor and preserves the warning about closing the page. Independent review of the updated head remains open.
