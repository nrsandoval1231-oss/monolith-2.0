# PR #5 engineering merge acceptance

> Historical excerpt. Totals apply to the original run.

**Historical pre-PR #6 receipt:** before this candidate could merge, main advanced to `e015e87f38e2548c3d946b62733ebe9ca9e081a3`. The following 105/74 results remain bound to their original runtime. Current conflict resolution, review-carry ordering repair, fresh verification and final merge disposition are recorded in [main-integration](../main-integration/README.md). This file does not certify the subsequent main integration.

The owner authorized continuation through engineering merge after required checks/review. That authorization does not permit deployment, production processing or real-use pilot admission. Final exact head, independent receipt-only confirmation and merge outcome are recorded in PR #5. Product/test source is frozen at `5e5e0eeec3dc3e64f6529a2adfbd53f46618c02b`; later commits retain documentation/evidence/review only.

## Verified

- `verify-merge-candidate.txt`: **105/105 automated tests across 17 files**, strict typecheck, Vite production build. Prior 102 tests remain; 3 new fault-injection tests cover original/cleanup/publication failure handling. The independent reviewer also ran those 3 pure tests (`independent-helper-tests.txt`).
- **74 browser checks passed:** `browser-standard-final.txt` 60, `browser-pilot.txt` 4, `browser-canonical.txt` 4, `browser-intelligence.txt` 6. All prior 60 checks remain; 14 new cases cover multiline review, native Save geometry in focused/compact recovery states, strict idempotent retry, matching DOM/visual/keyboard order and resize identity, sign-in recovery and bounded renderer operation.
- `home-brand-green.txt` 26 targeted passes; `auth-recovery-green.txt` 2. Failed original sign-in recovery is retained separately as deliberate RED reproduction. No original lifecycle/capture assertion was weakened.
- `retrieval.txt`/`retrieval-quality.json`: deterministic retrieval evaluation passed; source attribution 1. Fixture quality metrics are not real-model quality. `intelligence-acceptance.txt/.json`: actual local authenticated HTTP→fixture processing→cited recall, correction/deletion/export/owner isolation and PostgreSQL restart passed.
- `restart.txt`: durable synthetic original survives a real PostgreSQL restart while the API process recovers. `restart-cleanup.txt` records deletion of only the exact known synthetic restart text under verified development identity; local API stopped afterward.
- `controlled-memory-journey.txt/.json`: five invented Atlas/Harbor sources through actual HTTP/PostgreSQL; original integrity/idempotency, keyword source retrieval, correction history, deletion/export exclusion, restart persistence and truthful disabled-provider 409/abstention passed. Cleanup completed before atomic receipt publication/PASS. No real provider was called.
- `production-build-smoke.txt/.json/.png`: actual built bundle and committed security headers, two decoded SVG brand images, favicon 200, all three pages and lazy WebGL; no CSP errors or external origins. Explicit API renderer stubs do not prove live identity/provider/deployment.
- `screenshot-sha256.json`: **33 retained screenshot hashes**: 31 current state/renderer/build captures plus 2 clearly named before-batching comparison images. Original baseline/brand/private-pilot images were restored, not overwritten. All four current canonical cleanupFailures arrays are empty.
- Original supplied vector/PNG package remains unchanged from the accepted brand integration. No dependencies, memory engine, API contracts, authentication middleware, database schema or CI services were added in this pass.

## Implemented and repaired

- Four-line bounded focused Home draft; top-anchored native Save prevents both blur-collapse and compact-retry target movement while preserving exact whitespace/frozen keys.
- One central mobile brand, voice/camera/write before retained text capture, matching actual DOM/tab order; a single media listener and keyed elements retain the same textarea across breakpoints.
- Home remains reachable after initial session failure; both nav variants keep Remember/Explore disabled until successful retry. No blank unauthenticated destination.
- Layered static folded silver ribbons with quiet center and normalized mobile coverage, also beneath the real Explore canvas. People violet / Projects amber / factual kinds teal / events blue follow the approved palette; no fake entities/edges added.
- Existing validated quadratic curves sampled at 20 segments and grouped into at most four edge draw calls rather than up to 200 separate line components. Accepted/suggested dash/highlight semantics and source/node/camera behavior remain; native lines may be approximately 1px rather than 0.7px. Geometries dispose on replacement/unmount.
- Cleanup harness preserves primary errors, attempts each cleanup independently, and only atomically replaces a passing receipt after run/cleanup success. Reproduction addresses and stale asset gate statements corrected.

## Visual comparison

Inspect [current canonical comparison](../../../docs/MONOLITH_UI_VISUAL_ACCEPTANCE.md) and the desktop/mobile Home, Remember ready/active, source/detail and full/focused Explore images here. The exact approved A/B/C binaries and owner-supplied SVGs are [registered with hashes](../../../docs/design-reference/README.md). Assets are received and integrated; no new upload is required. Folded fabric and voice-first hierarchy are closer to the references; exact raster material geometry, longer mobile capture/file controls and owner aesthetic approval are not asserted as complete.

`*-mocked-limit-renderer.png` contains **explicit renderer-only synthetic data** at 120 nodes/200 edges across five supported kinds. These images verify the multicolor renderer, not actual account richness, API source validation or live provider quality. Normal canonical screenshots contain only three persisted fixture nodes/one suggested edge; production accounts never receive decorative records.

## Measurements and limits

| Software-WebGL scope | Desktop | Emulated mobile |
| --- | --- | --- |
| 120/200 fixture startup before→after batching |6294→5094ms |5775→4139ms |
| 120/200 short-interaction rAF p95 before→after |4716.5→200.1ms |600→100ms |
| Actual persisted-fixture recall render |360ms |282ms |
| Actual persisted-fixture Explore startup |2299ms |5041ms |
| Canonical 89-sample rAF p95 |750ms |1716.6ms |
| Canonical orbit/cleanup rAF p95 |1233.2ms |400ms |

The before/after renderer samples share explicit SwiftShader flags and unchanged 120/200 fixture structure; measurements are individual local runs, not statistical or physical-device performance certification. Median intervals were about 16.7ms, but substantial adverse spikes remain. rAF intervals are **not rendered FPS**. Short heap samples/zero canvases/context-loss fallback do not prove prolonged GPU leak freedom. Dense actual-data API latency remains distinct from the mocked renderer.

The production smoke also records a completed 29-sample-per-phase atmosphere A/B/A comparison with reduced motion, toolbar already in view, identical zoom/recenter actions and one mocked original. Visible/hidden/visible p95 was 566.7/583.3/516.7ms, with 16.7ms medians. This small control does not support blaming the atmosphere for all stalls or certify general responsiveness. The earlier camera-settling and unintended uncontrolled-repeat comparisons remain labeled trials and are not used for that conclusion. Real hardware testing remains an admission gate.

## Failed trials and watchdog rationale

- `verify-timeout-trial.txt`: four default 5-second retrieval test timeouts during builder typechecks, not assertion failures. `retrieval-integration-recheck.txt` subsequently passed all 20 cases at unchanged timeout settings; complete final verification then passed 105.
- `browser-standard-trial.txt`: new focus-expansion geometry exposed a lost compact retry click; a hidden mobile header image also had an invalid load expectation. Both repaired; original exact 2-payload assertion retained.
- `browser-pilot-coordinate-trial.txt` and `*-renderer-trial.json`: viewport label drift 136/473px was page auto-scroll. Corrected test uses canvas-relative coordinates and preserves the strict <2px limit; accepted JSON records baseline/final coordinates and scroll positions, proving 0/about 0.000015px local drift.
- `browser-canonical-watchdog-trial.txt` and `*-watchdog-trial.json`: 90-second total journey deadline during the unchanged 89-rAF measurement. `watchdog-trace-summary.json` binds trace hashes and shows screenshots consumed 45.68s desktop/62.98s mobile. Independent trace review supported **only 90→180s journey watchdog**, preserving every behavior assertion/sample. This enables measurement; it is not performance acceptance. Final 4/4 completed.
- `restart-server-unavailable-trial.txt`: optional restart script requires an existing local development API. The prerequisite was then started/verified, the unchanged script passed, synthetic cleanup completed and the API stopped.

No failed/interrupted/partial trial is counted as passing. Header/camera/media/root controls were not silently bypassed to obtain green results.

## Partially verified / blocked / deferred

**Partially verified:** visual/material fidelity and responsive derived states; software-only timing/short cleanup; actual disabled/fixture memory journeys. **Blocked for real-use pilot:** approved live-provider models/endpoint/credentials/privacy/prices/caps, authorized physical iPhone Safari/desktop targets, live effective grants/secrets, numerical backup retention and isolated restore/deletion reconciliation. **Deferred:** owner aesthetic product sign-off and separately authorized private deployment/processing, media ingestion and durable conversation persistence. See [operator requirements](../../../docs/MONOLITH_PRIVATE_PILOT_READINESS.md). Engineering merge does not close these gates.

## Harness and governance

No Orloom/Jev service exists in this repository, so deterministic exclusive ownership was used: Home builder (main/style/brand+Home tests), atmosphere/renderer builder, acceptance-cleanup builder, renderer-fixture builder, root integration/docs/checks, and independent Astra review. Builders do not certify their own final work. Model usage/cost telemetry is unavailable; none is invented. Runtime contains no harness dashboards or orchestration.

GitHub's admin protection endpoint initially returned 403; subsequent effective-rules API returned [] and GraphQL returned no legacy protection rule/review requirement. Repository supports normal merge commits. No rules, approvals or checks were disabled; normal merge will bind the expected final head. GitHub check/review snapshots and exact final result are recorded in PR #5; final independent report is `independent-review.md`.

## Reproduce

Use the existing Node/npm/Docker setup and disposable `_test` database. Run sequentially: `npm run verify`; `npm run test:browser`; `npm run test:browser:pilot`; `npm run test:browser:canonical`; `npm run test:browser:intelligence`; `npm run test:retrieval`; `npm run test:intelligence:acceptance`; `npm run test:restart` with the local API already running; `npm run test:pilot:acceptance`; then `node --import tsx tests/evidence/merge-acceptance/built-smoke.mjs` against a fresh build. Never restart the database during browser sessions or point destructive tests at personal data. Browser screenshot harness defaults to the historical canonical folder; retain fresh copies here, then restore only overwritten image/metric artifacts while keeping intentional README corrections.
