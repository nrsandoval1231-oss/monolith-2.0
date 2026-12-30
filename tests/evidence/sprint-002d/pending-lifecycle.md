# Sprint 002D · Pending recall remediation

> Historical excerpt. Totals apply to the original run.

Implementation `102fd1d73b9b67ea75439585af4007c57d434c7b` on the existing PR #63 head `df00eb2749614604f34839277953fda328a3d13f`.

The [independent review finding](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/63#discussion_r4986811896) reproduced a roughly four-second retry cutoff while the worker's configured idle interval was 15 seconds.

The existing API and separate worker have no completion signal for the browser. While recall is pending, the editor rechecks the acknowledged revision at increasing intervals from one to twelve seconds. A deferred job can provide a later earliest retry. The budget is 14 contextual reads over at most 105 seconds from the first eligible read. A result, terminal failure or invalidation stops the schedule. A focus or context change cancels the timer and any in-flight request. A context that expires stays quiet.

## Regression evidence

The new API tests produced five failures and three passes against the previous SQL. Compatible jobs delayed 15 and 30 seconds returned `silent`, and a job delayed five seconds lacked a retry hint. With the fix, the targeted contextual recall and note relationship run passed all 16 tests. The tests set the queued times in PostgreSQL and release them explicitly, then run the real local fixture worker to publish evidence. They also exercise exhausted failures, incompatible processors, obsolete correction jobs, and rejection and deletion after reprocessing.

The fake-timer tests verify exact scheduling for 5-, 15-, and 30-second publication, deferred availability hints, the 14-read limit, a hard abort of a hung fetch at expiry, one scheduled transient retry, and immediate cancellation of pending or in-flight reads. The browser replays check terminal silence, cross-tab deletion, and a late ready response across a saved topic change. They also check that the text, focus and caret survive delayed display.

On the prior PR head, the desktop replay exceeded the request cadence at five seconds. An isolated 15-second replay advanced the synthetic clock through the full observation window and failed because the `Riverside call` suggestion never appeared. The remediated replay and the terminal/deletion case passed on desktop and mobile (4/4). The expanded pending-to-ready topic-change replay also passed on both browser projects (2/2).

## Timing

The [original receipt](README.md) retains the real-clock ready-evidence timing and desktop and mobile screenshots. The replay here uses a controlled clock and synthetic publication times. The pause measures last input to the first eligible read. Processing delay and publication-to-display measure the wait for evidence separately from the writing pause.

Both browser projects acknowledged the save at 750 ms and first read at the 1,500 ms pause in all six replays. Worker publication was simulated at the stated interval after save acknowledgment. Visibility was sampled in 250 ms steps.

| Simulated publish after save | Publication to visible, desktop / mobile | Input to visible, desktop / mobile | Contextual reads per replay |
| --- | --- | --- | ---: |
| 5,000 ms | 2,000 / 2,500 ms | 7,750 / 8,250 ms | 4 |
| 15,000 ms | 2,500 / 3,000 ms | 18,250 / 18,750 ms | 6 |
| 30,000 ms | 3,250 / 3,500 ms | 34,000 / 34,250 ms | 8 |

All six delayed opportunities produced a useful display without new typing, with zero misses or premature displays. Requests stopped after each ready result. The read budget and timings apply to the local replay. Device latency, real-device behavior, screen readers, and representative relevance and p95 measurements remain unverified. [Desktop measurements](metrics-pending-desktop.json) · [Mobile measurements](metrics-pending-mobile.json)

## Verification

| Command | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm run verify:fast -- --db` | Typecheck and 94 tests across 15 files passed |
| `npm run verify` | Typecheck, 417 tests across 60 files, web build passed |
| `npm run test:browser` | 92 passed |
| `npm run test:browser:intelligence` | 24 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed |
| `npm run test:restore-drill` | 40/40 checks passed |

All checks used disposable loopback PostgreSQL with pgvector, synthetic fixtures or disabled processing, and local browser servers.
