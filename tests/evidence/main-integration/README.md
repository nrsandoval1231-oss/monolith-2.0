# PR #5 current-main integration acceptance

Runtime candidate: `ba2571242ed6e671f3f1144f988144731cc7d820`; test-only measured mobile watchdog update: `238e3e22298a828583337f491ecf2018ec37ac0d`. Initial integrated runtime was `904b2d77f7e6d63908d89febb1dc628e25d60fa7`. Main advanced to `e015e87f38e2548c3d946b62733ebe9ca9e081a3` (PR #6) before the authorized merge. Historical [105/74 receipts](../merge-acceptance/README.md) do not certify this integration. Final reviewed SHA and GitHub merge outcome will be recorded in PR #5.

## Saved merge outcome

[PR #5](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/5) merged at 2026-11-09 18:57:14 UTC as `b0d67e2695451aa3989fd43a0555174b8cc9c6fa`. Independent Astra confirmation extends to exact final head `6dc55f224df62605a96d9872d1e08e81f4b4f33d`, whose only changes after reviewed `ffbe2432c1843547138228611d43512142ea5f8c` are the review receipt and metrics disposition. Runtime, tests, execution evidence and all 33 screenshot hashes are unchanged. Fetched main’s tree matches that head. All 15 review threads were resolved; no protection rules or required checks were disabled or bypassed.

Subsequent setup inventory and the documentation-only pause are recorded in the [private-pilot checkpoint](../../../docs/MONOLITH_PRIVATE_PILOT_READINESS.md#saved-pilot-setup-checkpoint--2026-11-09). No deployment, production migration, real provider call or participant admission occurred. Historical test receipts below are retained unchanged; updating this index does not rerun or extend them.

## Verified

- `verify-final.txt`: **127 tests across 18 files**, strict typecheck, production web build and both Worker dry runs passed on `238e3e2`. Earlier `verify.txt` binds initial integration only.
- **78 browser cases passed:** `browser-standard-final.txt` 62; `browser-pilot-final.txt` 4; `browser-intelligence.txt` 8; four canonical cases across the three passing cases in `browser-canonical-ba25712-trial.txt` and the single mobile pass in `browser-canonical-mobile-budget.txt`. This is explicitly a split aggregate, not one green four-case suite. `238e3e2` changes only the mobile watchdog from runtime/test base `ba25712`; runtime, requests, all 89 frame intervals and assertions are unchanged. The targeted fallback privacy 2/2 pass is additional repeated coverage, not added to 78. Initial standard/pilot receipts remain historical.
- Main's carried owner-review provenance and stale-review checks are preserved. The sole RecallPanel merge conflict retains compact evidence guards and carried-review labels; Remember's custom source cards also expose carried provenance.
- `review-order-red.txt` reproduces a transaction-start-time ordering race. Capture-local monotonic `review_order`, allocated under the existing capture lock, prevents an older acceptance from overriding a later committed rejection. Targeted 47 checks and the full 127 tests pass. Migration safety tests retain immutable history and reject old writers that omit ordering.
- Exact owner-supplied brand SVGs/PNG package and approved A/B/C references remain available and integrated. No replacement artwork or fabricated production memories were introduced.

- `retrieval.txt`/`retrieval-quality.json`: deterministic retrieval evaluation passed with source attribution 1; fixture scores are not real-model quality.
- `intelligence-acceptance.txt/.json`: actual authenticated local HTTP capture, fixture processing, cited recall, deletion/reprocessing/isolation/export and PostgreSQL restart passed.
- `restart.txt`: original survives a real PostgreSQL restart; API recovers without restarting. `restart-cleanup.txt` confirms deletion of only the exact known synthetic text under verified development identity.
- `controlled-memory-journey.txt/.json`: five invented project/decision/commitment sources; capture/idempotency, originals, correction/export/deletion, restart and honest disabled-provider abstention passed. Cleanup finishes before atomic passing receipt publication. No remote provider was called.
- `production-build-smoke.txt/.json/.png`: actual built bundle and Pages CSP/security headers, decoded exact brand assets, local fonts, favicon and lazy WebGL passed with no CSP errors or external origins. API replies are explicit renderer stubs, not live identity/provider evidence.
- `screenshot-sha256.json`: **33 fresh screenshots**, covering desktop/mobile Home, Remember ready/active, carried sources, Explore universe/focus, detail, recovery/fallback and separately labeled capacity/build stubs. Historical outputs were restored after fresh copies were retained. All four current canonical metric cleanup-failure arrays are empty.

## Final review

The final evidence commit and independent recommendation are bound in `independent-review.md` and PR #5. The old approval remains historical. The coordinator does not certify its own work; exact final SHA and normal GitHub merge outcome belong in the PR metadata/native merge event.

## Explore revalidation repairs

A trace showed the overview response completed in 30 ms but software-WebGL Canvas disposal blocked delivery beyond the unchanged 15-second request deadline. Same-revision pending reads now retain the Canvas with explicit busy/status feedback. Revision invalidation, failed reads and unavailable focused sources clear retained data. Astra independently identified and rechecked the failure-clearing requirement. A dedicated synthetic UI test checks pending retention followed by complete source/count removal on 401; it intentionally uses the accessible fallback, not renderer evidence. Canonical assertions additionally check retained Canvas identity and authoritative render readiness. A separate mobile trial exposed source metadata arriving between pointer targeting and the Delete click; the test awaits actual completed processing content before targeting the native control. Failed trials remain named separately; no retry, forced click or assertion removal was introduced. The subsequent full mobile run reached its unchanged 89-interval probe but exhausted the 180-second whole-journey budget: screenshots consumed 68.6 seconds and the probe began at 88.2 seconds. Astra independently approved one mobile-only rerun with a 300-second whole-journey limit, preserving every sample and assertion; desktop remains 180 seconds and API reads remain 15 seconds. This records a serious unresolved software-rendering stall, not performance acceptance. The failed trial is retained as `browser-canonical-performance-timeout-trial.txt`.

## Measured performance limits

All numbers are local headless Chromium/SwiftShader with mobile emulation, not physical-device FPS. Source-backed fixture projection: 3 nodes / 1 edge; 89 intervals each. Desktop recall/render startup 249/2271 ms, median/p95/max frame intervals 16.7/1183.2/10166.2 ms. Mobile recall/render startup 261/4294 ms, intervals 33.3/800.1/1816.6 ms. Dedicated orbit/context-loss probes retain 59 intervals: p95 966.6 ms desktop, 216.7 ms mobile. These are serious adverse stalls; smooth interaction is **not accepted**.

Separately mocked 120-node/200-edge renderer startup: 4866 ms desktop / 3653 ms mobile; 29 short-interaction intervals p95 116.6/133.3 ms. Search/focus and context-loss fallback pass. Three mount/unmount cycles remove canvases; retained heap samples and short capacity interactions do not establish long-session leak freedom, GPU recovery on hardware or representative performance. Different workloads are not comparable performance baselines.

## Partially verified

Local Chromium/SwiftShader and mobile emulation establish bounded rendering, interaction and fallback behavior only. Fixture processing and explicit renderer stubs do not establish real-provider quality. Screenshots require separate owner aesthetic approval.

## Blocked

Approved real-provider endpoint/models/credentials/privacy/pricing/spending controls, physical iPhone Safari/desktop device sessions and live operational configuration are unavailable. See [private-pilot readiness](../../../docs/MONOLITH_PRIVATE_PILOT_READINESS.md). These gates remain open after engineering merge.

## Deferred

Deployment, production processing and real participant admission are not authorized. Before any later deployment, stop old API/worker/CLI writers, apply migrations 006/007 with the existing migrator, then start matching current binaries. Migration 007 backfills deterministic historical order; it cannot reconstruct unknowable past commit order. It adds no default, so older writers fail closed. Runtime table-level grants already cover the new field; inspect real effective privileges separately. No production migration occurred here.

## Harness

Deterministic bounded file ownership replaces unavailable Orloom/Jev infrastructure. Separate builders handled UI, Explore, review-order integration and acceptance coverage; Astra independently reviews the final integrated candidate. No model cost telemetry is available and none is invented. Merge authorization does not authorize deployment.

## Reproduce

Run existing commands sequentially against disposable local test storage: `npm run verify`; `npm run format:check`; `npm run test:browser`; `npm run test:browser:pilot`; `npm run test:browser:canonical`; `npm run test:browser:intelligence`; `npm run test:retrieval`; `npm run test:intelligence:acceptance`; `npm run test:restart` with the disabled-mode local API running; `npm run test:pilot:acceptance`; then `node tests/evidence/main-integration/built-smoke.mjs`. Never restart PostgreSQL during browser sessions. The recorded canonical pass is split as described above; do not rewrite its failed trial as a pass.
