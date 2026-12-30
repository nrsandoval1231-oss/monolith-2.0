# Canonical UI verification — 2026-11-08

> Historical excerpt. Totals apply to the original run.

Base `c975bdefa1f907685338f4c7a63050909777c43a` (PR #4 merged). Initial integrated implementation `f8b4a42fc8546fd0dd71043d4e443bde2890d642`; reviewed repairs `c6ff5104571e44f6c6c412adbb4bb03a9ebd4c3f`. Reviewed final runtime: `49b6bf05d637119c8aead4ab965258b27b94becc`; original evidence-only head: `c512206624dde4e5574850f52233951c0fd7d47b`. New pilot acceptance is recorded separately in ../private-pilot/README.md.

These receipts use synthetic development/test data only. No real personal captures, credentials, production deployment, remote model or production identity provider were used.

## Reproduction

Node 24.22.1, npm 11.9.0, PostgreSQL 17/pgvector in the existing Docker Compose service. `npm ci`; copy `.env.example` to ignored `.env`; `npm run db:up`; `npm run db:migrate`; create disposable `monolith_test` database; `npx playwright install chromium`. Standard browser uses disabled processing on localhost:5173; intelligence/canonical browser uses fixture mode on localhost:5273. Never point the destructive unit tests at personal storage.

Run the final commands sequentially when measuring performance. Unit/retrieval/HTTP acceptance share `_test` and must not run concurrently; HTTP acceptance and restart checks restart the Docker database, so do not run them during browser checks.

| Command | Receipt | What it proves |
| --- | --- | --- |
| `npm run verify` | `verify-accepted.txt` | 102/102 tests across 16 files, strict typing, real PostgreSQL/API tests and all builds |
| `npm run test:browser` | `browser-regression-accepted.txt` | 32/32 desktop/mobile checks: capture retry/recovery, lifecycle, navigation and disabled-mode originals |
| `npm run test:browser:canonical` | `browser-canonical-accepted.txt` | 4/4 desktop/mobile checks: persisted fixture recall, context, all-source handoff, recenter, selection, deletion, reduced motion, teardown and actual WebGL loss |
| `npm run test:browser:intelligence` | `browser-intelligence-accepted.txt` | 6/6 existing persisted fixture processing/review/correction and retry checks |
| `npm run test:retrieval` | `retrieval-final.txt` | Deterministic fixture evaluation; recall@8=1, returned precision@8=.95238, source attribution=1; deleted/foreign evidence excluded |
| `npm run test:intelligence:acceptance` | `acceptance.txt` | Actual HTTP capture→processing→cited recall, owner isolation, correction/deletion/export and PostgreSQL restart |
| `npm run test:restart` | `restart.txt` | Original survives DB restart and API reconnects |
| `npm run db:migrate` repeated | `migrations.txt`, `migrations-repeat.txt` | Existing migrations apply and repeat without a new schema/service |
| `npm run format:check` | `format-accepted.txt` | Repository formatting |
| `npm audit --omit=dev --json` | `audit.json` | Zero reported production dependency vulnerabilities at audit time |

Initial baseline `baseline-verify.txt`:91/91 tests and builds passed. Graph-specific builder receipts are in ../graph; the graph suite tests real DB review rejection before limits, inaccessible/disconnected ID lists, source tampering, corrections, deletion and 120/200/30 bounds. Five deterministic layout tests cover stable positioning, no invented edges, bounded expansion, originals search and handoff IDs.

## Visual evidence and acceptance boundary

Desktop/mobile `*-home.png`, `*-remember-ready.png`, `*-remember-active.png`, `*-explore-universe.png`, `*-explore-focused.png`, `*-memory-detail.png`, `*-webgl-fallback.png` cover every requested state. `regression-*` retains current legacy regression screenshots without overwriting prior PR evidence. All graph screenshots show only actual persisted fixture evidence: 3 memories and 1 persisted suggested relationship after fixture cleanup in the final accepted run. No extra production nodes or relationships are generated to resemble dense reference artwork.

**Historical asset boundary (this original receipt only):** approved page references and standalone artwork were not available during the runtime documented above, so those retained screenshots use temporary text identity. That statement is no longer a current gate: all three original reference JPEGs, the brand sheet and 12 owner-supplied SVGs were subsequently received, hashed and integrated. See [the current reference register](../../../docs/design-reference/README.md), [brand-integration evidence](../brand-integration/README.md), and [the merge continuation](../merge-acceptance/README.md). Original screenshots remain historical evidence, never current identity or visual sign-off.

## Performance and cleanup

`desktop-performance.json` / `mobile-performance.json` record actual source-backed answer render time, Explore startup, verified WebGL2 context and rAF intervals. `*-cleanup-performance.json` records actual orbit frame intervals, forced-GC heap after three scene unmounts, zero remaining canvases and successful real `WEBGL_lose_context` recovery to a keyboard-selectable source list.

These are software-rendered headless Chromium measurements, not a physical midrange-device certification. Lazy module warmup remains in heap samples; three cycles do not establish GPU or long-session leak freedom. The maximum 120-node/200-edge API bounds are DB-tested; browser timing uses the small synthetic-source fixture (3 nodes in final screenshots) and does not certify maximal-projection performance. Frame spikes must be reported, not converted into an unsupported “smooth 60 fps” claim. Refer to final JSON values and independent receipt for exact measurements.

## Independent review and repairs

Astra authored no product code. It reviewed the integrated commit and retained an independent exact-commit PostgreSQL reproduction of the rejected-memory starvation bug. Five P2 findings were repaired: all-source handoff, rejection filtering before projection limits, originals highlighting, missing arrow glyphs and duplicated Remember evidence. A sixth issue found by final browser handoff testing—deliberate Canvas teardown triggering fallback—was repaired with scoped listener cleanup. A seventh, the mobile source sheet final action being obscured by fixed navigation, was repaired with safe-area-aware clearance; mobile-sources-sheet.png shows the action before an ordinary successful click. Final exact-SHA review and dispositions are retained in the independent receipt.

## Honest status and remaining gates

Implemented: authenticated capture/retry, three page experiences, extractive source-backed recall, explicit bounded follow-up retrieval context, session-only history, narrow graph API over existing memory engine, real 3D camera/selection/highlights, accessible fallback, original detail, existing corrections/deletion/export and cross-page invalidation.

Verified locally: commands/results above and independent review scope. Fixture-tested: extraction/semantic relevance and source-backed answers, not live-model quality. Failure-path browser routing is used only for explicit retries/errors in existing regression tests; canonical successful journeys use actual authenticated APIs/database.

Unavailable/deferred by existing infrastructure: image/audio/file ingestion, durable conversations, connected ingestion. Historical external gates at this receipt: production auth/provider privacy and quality/cost/latency, backup retention/restore reconciliation, physical mobile performance and long-session GPU profiling. The approved identity/reference-file intake is now complete; newer renderer-capacity measurements are separately scoped in the merge continuation. No merge, deployment or public site publication occurred during this historical run.

## Execution evidence / metrics

Four bounded builders plus coordinator; independent Astra reviewer after integration. Jev/Orloom unavailable; deterministic exclusive ownership and existing tools were used. No runtime orchestration or CI service was added. Builder models inherited the session; reviewer explicitly used available Astra. Token usage/provider cost telemetry was unavailable and is not invented.

Raw failed/interrupted logs are isolated under `trials/`; other intermediate logs (`*-final`, `verify.txt`) preserve failures/interrupted runs and are not final success receipts. Early trials exposed duplicate accessible labels, hidden background cards, unnamed mobile archive, a zero-width graph container, and the review findings above. One retrieval trial overlapped destructive test setup and failed; its sequential rerun passed. A new originals test initially asserted the wrong copy (“matching” vs “matches”); the count assertion was corrected. Final accepted receipts are explicitly named `*-accepted.txt`.
