# UI integration receipt

Scope: UI, theme, brand artwork, local fonts, associated tests and documentation. Base: GitHub main `37f5e11b51bb96b6ab3e114daf8bc7166f7fe7fd`. No schema, memory extraction, search, provider, authentication, or deployment changes.

| Check | Result |
| --- | --- |
| `npm run verify` with isolated PostgreSQL 17/pgvector and age | 516/516 tests, typecheck and web/API/worker builds passed; encrypted restore drill included |
| Standard Playwright desktop/mobile | 98/98 passed |
| Canonical UI and scene lifecycle desktop/mobile | 6/6 passed |
| Pilot Explore desktop/mobile | 8/8 passed |
| Production build and browser under exact shipped CSP | 1/1 passed after disabling Vite asset inlining; verified no data:font URLs |
| Independent review of source and assets | Passed after corrections to focus, hover, brand docs, local font license, live status accessibility and asset emission |

The browser harness used local disposable databases, Chromium with software WebGL, desktop and emulated mobile viewports. Temporary launch configurations started the API directly because the sandbox disallows tsx watch sockets. The production-header browser check used a local static server applying the exact shipped `_headers`; Wrangler Pages dev itself cannot start in this sandbox (uv_interface_addresses system error). Actual Cloudflare delivery remains unverified. No live provider calls, deployment or personal notebook access.

## Existing memory fixture issues

The broader fixture sweep passed nine cases before its two-failure limit. The reprocessing case at `tests/browser/intelligence.spec.ts:882` expects zero matching source elements containing the rejected interpretation's original text. The original remains separately visible as a matching note passage; the rejected derived interpretation was absent from the answer evidence and graph. The same assertion fails identically on the untouched GitHub main snapshot with a fresh database. No assertion or memory-engine behavior was changed. A second fixture check at line 1712 encountered a Chromium response-body protocol error during mocked clock advancement; the sweep stopped with 21 unrun. The contextual timing case then passed in an isolated retry, and all eight pilot Explore cases passed separately. The reproducible baseline rejection assertion remains outstanding. These are separate from the 113 passing UI and production-header checks. Full memory-fixture certification, hosted header delivery and physical-device acceptance are pending. Current memory quality gates remain in force.
