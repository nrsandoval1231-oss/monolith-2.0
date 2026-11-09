# PR #5 — final acceptance / private-pilot pass

Assessment: 2026-11-08. Expected remote head `c512206624dde4e5574850f52233951c0fd7d47b` matched at baseline. Reviewed runtime repair commit: `1fd18cd4c15b2272718c527629defcd21f578885`. The exact final integrated/evidence head and final independent confirmation are recorded in PR #5; no merge or deployment is authorized.

## Subsequent standalone-brand intake

Owner upload `69535599214d17b9cad9d9f083e272eec2ab4df0` supplies 12 real standalone SVGs, now integrated without alteration. The missing-brand-file statements in this historical pass are superseded by [brand-integration evidence](../brand-integration/README.md) and the [current asset register](../../../docs/design-reference/README.md). Actual visual approval, provider/device and operational gates remain open. Original receipts below remain bound to their stated prior runtime.

## Verified

- Original 102 automated tests and all web/API/processor production dry-run builds pass: `verify-final.txt` (earlier pass also in `verify.txt`); strict final typecheck: `typecheck-final.txt`; fresh builds: `build.txt`.
- 58 passing desktop/mobile browser checks: `browser-standard.txt` (46: original 32 + 14 new Home/detail regressions), `browser-pilot.txt` (2 new Explore regressions), `browser-canonical.txt` (4 original), `browser-intelligence.txt` (6 original). This preserves all original 42 checks and adds 16.
- RED/GREEN reproductions cover original multiline integrity during Home editing/frozen retry, one guarded discard prompt, review notice/focus retention, related-source cross-tab invalidation, truthful recent loading and invalidated Explore handoff/retry/remount recovery. See `home-red.txt`, `home-related-red.txt`, `home-green.txt`, `explore-red.txt`, `explore-red-context.md`, `explore-green.txt`, `explore-fixture-isolation.txt`.
- `npm run test:pilot:acceptance`: actual authenticated local HTTP/PostgreSQL five-memory corpus (invented Atlas/Harbor projects, decisions, commitment and correction), immutable originals, idempotent retry, keyword retrieval, correction history, export/deletion exclusion and PostgreSQL restart. `controlled-memory-journey.txt/.json` records every step. Remote processing deliberately remains disabled and returns409 rather than simulating success; recall/follow-up properly abstain without processed evidence.
- `node tests/evidence/private-pilot/built-smoke.mjs`, after `npm run build`: actual Vite production bundle served locally with actual Pages CSP/security headers, fonts and lazy WebGL startup, no CSP errors or external origins. The smoke uses explicit renderer API stubs and proves neither live authentication nor memory/provider quality. Receipt: `production-build-smoke.txt/.json/.png`.
- Dependency audit: `audit.json`; formatting: `format.txt`; raw screenshots hashed in `screenshot-sha256.json`. No new dependencies, API contracts, runtime services, orchestration registry or CI workflow.

## Partially verified

- **Visual composition:** fresh `desktop-*` / `mobile-*` screenshots cover Home, Remember ready/active, full/focused Explore, memory detail, source sheet and WebGL fallback. Source diagrams remain sparse because actual fixture data is sparse. See [visual comparison](../../../docs/MONOLITH_UI_VISUAL_ACCEPTANCE.md). No photography, permanent sidebar or Home/Remember neural decoration was introduced.
- **Memory intelligence:** the successful source-backed browser journeys use the existing deterministic development fixtures; they establish integration/lifecycle behavior, not live-model relevance, extraction, reasoning, citation quality, chronology quality or privacy terms. The realistic five-memory corpus is tested only through independently available disabled-mode operations; its real extraction/semantic follow-up/relationship handoff remains blocked.
- **Performance:** new headless Chromium/software WebGL JSON records startup, rAF cadence, orbit intervals, three post-unmount heap samples, zero remaining canvases, reduced-motion and actual WEBGL_lose_context recovery. These are not physical iPhone Safari/desktop Chrome, actual rendered-FPS, maximum-density or prolonged GPU-leak certification. Heap samples include lazy-module/teardown effects. Inspect `*-performance.json` and `*-cleanup-performance.json`; all four cleanupFailures arrays were empty in the passing run.
- **Production architecture:** source/configuration and disposable restricted-role tests support fail-closed Access boundaries, private owner scoping, no-store responses, exact provenance and narrow grants. Local build/header smoke does not prove deployed routing, identity, effective production grants, provider controls or backup/restore behavior.

## Blocked

1. **Exact brand fidelity:** the three approved Home/Remember/Explore reference JPEGs have now been received in owner commit `fd29595a28697351837254a08365945712302ed4`, visually identified and hashed in [the reference register](../../../docs/design-reference/README.md). This supersedes the earlier missing-reference-binary status. Standalone transparent metallic M/wordmark and brand-sheet binary were not included. No generated/reconstructed logo substitutes were created. Current reference-intake checks and remaining differences are recorded in [the new evidence pass](../reference-intake/README.md).
2. **Real provider:** `environment-inventory.json` records absent approved endpoint, models/dimensions, MODEL_API_KEY, prices/token/cost budgets, provider privacy approval and account spending controls. Managed environment had no configured secrets/runtime variables; local MEMORY_MODE=disabled. No provider call or production processing enablement occurred. Never commit secrets to GitHub.
3. **Physical devices:** Linux/Chromium is available; no attached authorized iPhone Safari or physical desktop Chrome session/device bridge is available. `xcrun`, `idevice_id` and `adb` are absent. This says nothing about devices the owner has outside this environment. Device acceptance stays open.
4. **Private deployment:** real Cloudflare account/origin/Access identity, Hyperdrive IDs/cache-off proof, production effective grants/secrets, provider terms/caps, scheduler/runner limits and backup retention/restore/deletion reconciliation are unset or unverified. See the concrete [operator checklist](../../../docs/MONOLITH_PRIVATE_PILOT_READINESS.md). No policies, prices or retention periods were invented.

## Deferred

Image/audio/file ingestion, durable conversation persistence, connected ingestion, wider launch and any production enablement remain outside this acceptance pass. No capabilities were simulated. Deployment and merge require later explicit authorization.

## Review and evidence hygiene

`baseline-review.json` records the actual PR review threads/dispositions. The main/source and Explore repairs preserve prior seven independent-review repairs. Production grant instructions were corrected to include the same read grants already exercised by the least-privilege tests, even with processing disabled; no live grants changed. Raw failed/interrupted logs are labeled `*-trial` or `*-red`, and historical ambiguous trial receipts were preserved under ../canonical-ui/trials/. The original reviewer model name was explicitly selected in the prior session's collaboration dispatch; it was not inferred from the Astra role label. Final independent review is retained in `independent-review.md` after exact-head inspection.

A failed Explore trial matched an identical quote from another persisted synthetic capture; its ID-exclusion assertion was correct. Test setup now clears only exact known synthetic phrases after verifying the fixture identity; assertions were not weakened. Bounded cleanup avoids masking original errors and records failures where the original canonical tests report metrics.

## Reproduce safely

Use existing Node/npm/Docker setup and a disposable `_test` database. Run sequentially: `npm run verify`, `npm run test:browser`, `npm run test:browser:pilot`, `npm run test:browser:canonical`, `npm run test:browser:intelligence`, then `npm run test:pilot:acceptance` (it restarts PostgreSQL), and the built smoke. Never run database restart acceptance concurrently with browser sessions. Never point these harnesses at personal data. Browser screenshots default to the historical canonical folder; copy fresh artifacts here and restore historical screenshots when retaining a new pass.

Next brand action: upload the standalone approved transparent metallic M and horizontal wordmark/lockup to `docs/design-reference/` on the same PR branch. The three page references are already received. In parallel, the operator must fill the named secure configuration and policy decisions in the readiness checklist. Only after independent visual/provider/device/operational pass artifacts and a separate deployment authorization should a controlled synthetic private deployment begin; personal captures require later informed consent and approval.
