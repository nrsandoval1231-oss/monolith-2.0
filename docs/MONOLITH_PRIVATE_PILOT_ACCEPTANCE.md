# PR #5 acceptance and merge-continuation ledger

## Saved outcome and resume point

PR #5 **merged** on 2026-11-09 at 18:57:14 UTC as `b0d67e2695451aa3989fd43a0555174b8cc9c6fa`, from independently confirmed head `6dc55f224df62605a96d9872d1e08e81f4b4f33d`. Fetched main was tree-identical to that reviewed head. Verification/evidence is saved in [main-integration](../tests/evidence/main-integration/README.md); no new runtime changes were made afterward.

The subsequent pilot setup inventory found no configured Cloudflare credentials/account binding or model credentials in this workspace; managed secret/variable bindings were empty and local processing remains disabled. Remote account resources, physical devices and real-provider behavior were not validated. The owner then requested saving progress and updating docs. Work is paused at the [saved operator checkpoint](MONOLITH_PRIVATE_PILOT_READINESS.md#saved-pilot-setup-checkpoint--2026-11-09); no provisioning, deployment, production migration or external model call occurred.

## Authority and boundaries

The owner's latest instruction, “keep going until you can merge,” authorizes completing the remaining repairs and an engineering merge of PR #5 once checks and independent review pass. Earlier no-merge instructions applied to earlier delivery phases and are superseded for this PR only. Deployment, production processing, provisioning and real-use pilot admission remain unauthorized and separately gated.

The original expected head `c512206624dde4e5574850f52233951c0fd7d47b` was confirmed at the first acceptance baseline. PR #4 was already merged; no dependency PR was silently merged or duplicated. Preserve original capture integrity, provenance, owner isolation, corrections/deletion/export and all prior review repairs.

## Evidence chronology

| Phase | Bound evidence | Result / scope |
| --- | --- | --- |
| Original canonical implementation | [canonical-ui](../tests/evidence/canonical-ui/README.md) | Historical 102 automated and 42 browser checks; initial seven review repairs. Earlier absent-artwork observations apply to that runtime only. |
| Private-pilot engineering pass | [private-pilot](../tests/evidence/private-pilot/README.md) | Historical 102 automated / 58 browser checks; captured realistic synthetic disabled-mode HTTP/lifecycle/restart behavior and explicit provider/device/operational blockers. |
| Original screenshot intake | owner `fd29595a28697351837254a08365945712302ed4`; [reference-intake](../tests/evidence/reference-intake/README.md) | All three individual approved page references received and hashed; original filenames/bytes preserved. |
| Brand sheet and standalone vectors | owner `a86a82f6892c42c8ffbeef1fc9e18981d8105499` / `69535599214d17b9cad9d9f083e272eec2ab4df0`; [brand-integration](../tests/evidence/brand-integration/README.md) | Brand-sheet reference and 12 real SVGs received. Exact M, 2.0 lockup and favicon integrated; 12 PNG exports produced. Missing-asset intake gates are closed. Historical 102 automated / 60 browser receipts retained. |
| Pre-main-integration merge continuation | [merge-acceptance](../tests/evidence/merge-acceptance/README.md) | Historical 105 automated / 74 browser checks, bound to the pre-PR #6 runtime and its retained review/evidence descendants (through `9eb49be`). Authentic local API/fixture/restart/retrieval, atmosphere/mobile repairs and renderer measurements remain historical receipts; they do not certify the subsequent main integration. |
| Initial main-integration verification | [fresh verify](../tests/evidence/main-integration/verify.txt), [standard browsers](../tests/evidence/main-integration/browser-standard.txt), [pilot browsers](../tests/evidence/main-integration/browser-pilot.txt) | Runtime `904b2d77f7e6d63908d89febb1dc628e25d60fa7` integrates main `e015e87f38e2548c3d946b62733ebe9ca9e081a3` / PR #6 plus review-carry ordering repair and migration `007_capture_review_order.sql`. Fresh typecheck/build and 127 tests across 18 files passed; standard 60/60 and pilot 4/4 browser checks passed. These results predate the subsequent Explore lifecycle repair and are not a fresh full pass for that runtime. |
| Current Explore lifecycle candidate | [intelligence browsers](../tests/evidence/main-integration/browser-intelligence.txt), [canonical trial](../tests/evidence/main-integration/browser-canonical-ba25712-trial.txt) | Runtime `ba2571242ed6e671f3f1144f988144731cc7d820` retains Canvas during same-revision pending requests, clears failed/unauthorized/missing projections and invalidates on revision changes. Intelligence 8/8 passed. Canonical functional coverage is a split aggregate: 3 passes at this runtime plus the mobile journey pass under test-only `238e3e22298a828583337f491ecf2018ec37ac0d` (300-second mobile watchdog). The earlier failed trial remains retained; this is not one four-pass run. Performance and owner aesthetic acceptance remain open. |

## Current integration status

PR #6 carries explicit owner review decisions across reprocessing. The integrated candidate also serializes review-carry ordering so concurrent processing/review cannot silently restore stale decisions. The deliberate [ordering RED](../tests/evidence/main-integration/review-order-red.txt) and [targeted GREEN](../tests/evidence/main-integration/review-order-green.txt) receipts document that repair; they are separate from prior visual acceptance.

The [intelligence browser run](../tests/evidence/main-integration/browser-intelligence.txt) passed **8/8**, including carried owner acceptance and rejection through real fixture reprocessing. New [desktop](../tests/evidence/main-integration/desktop-remember-carried-source.png) and [mobile](../tests/evidence/main-integration/mobile-remember-carried-source.png) Remember captures show carried-source attribution. This is local fixture evidence, not real-provider quality.

Canonical functional/visual-capture coverage is now complete as an explicit **split aggregate**, not a single green four-case run: the [runtime `ba25712` trial](../tests/evidence/main-integration/browser-canonical-ba25712-trial.txt) retains 3 passes and 1 mobile timeout; the [mobile-only rerun](../tests/evidence/main-integration/browser-canonical-mobile-budget.txt) passed under test-only `238e3e22298a828583337f491ecf2018ec37ac0d`. Product runtime remains `ba2571242ed6e671f3f1144f988144731cc7d820`.

The mobile journey completed in 1.6 minutes after its watchdog increased from 180 to 300 seconds. The budget was justified by the earlier trace's 68.6 seconds of screenshots and probe start at 88.2 seconds. Every assertion and all 89 frame intervals remain unchanged; final cleanup failures were `[]`. The 89 software-rAF intervals measured median **33.3 ms**, p95 **800.1 ms** and max **1816.6 ms**. These intervals are not rendered FPS or physical-device evidence: the **performance gate remains open** despite functional completion. Failed timeout receipts remain failed.

[Targeted Explore privacy/fallback checks](../tests/evidence/main-integration/browser-explore-loading.txt) also passed **2/2**, preserving the pending projection and removing source data after session failure.

Fresh verification at `238e3e2` passed: **127 automated tests across 18 files**, strict typecheck/builds, **62 standard + 4 pilot + 8 intelligence + 4 split canonical browser cases (78 total)**, actual fixture HTTP/retrieval, disabled-provider five-source lifecycle, PostgreSQL restarts and built-bundle/header smoke. See [current receipts and independent review](../tests/evidence/main-integration/README.md). Historical receipts remain separately scoped. The final reviewed SHA and merge disposition are recorded in PR #5; engineering merge does not close product, provider, device or operational gates.

## Current implemented repairs

Home uses supplied identity and a single central brand on mobile, with Capture / Speak / Write before the retained direct input. DOM/keyboard order follows visual order, and keyed draft elements survive resizing. Focused multiline capture is readable and bounded; Save remains top-anchored through normal edits and frozen retries. Initial sign-in failure keeps Home recovery reachable until a successful retry enables Remember and Explore.

Static layered silver folds replace parallel bands and remain decorative on Home/Remember/Explore. People/Projects and supporting kind colors follow the approved restrained constellation palette. Existing source-validated curves are batched into at most four edge draw calls without inventing edges or changing node/camera/provenance semantics. Native thin-line appearance is retained in screenshots and independently reviewed.

Explore preserves its Canvas across pending requests at the same source revision, then fails closed on 401, 404 or other request errors. A revision change clears the retained projection. Retaining a pending scene does not authorize showing stale evidence after a failed request.

The controlled acceptance harness preserves primary errors, attempts every cleanup independently, and atomically publishes a passing receipt only after successful run/cleanup. Pure fault-injection tests and the actual synthetic HTTP/restart journey cover the repair. Reproduction addresses and current-versus-historical artwork statements are corrected.

## Verification and review governance

Run shared database/browser/restart work sequentially. Preserve failed trials as failed, never overwrite them with accepted logs or count partial receipts as passes. The pre-main-integration canonical journey used a scoped 180-second watchdog because software-rendered full-page captures consumed the earlier 90-second budget; every assertion and all 89 frame samples remain. The current test-only mobile 300-second budget likewise changes the harness allowance, not performance acceptance; neither converts the retained integrated timeout into a pass. Source/controller/API/lifecycle and security regressions remain covered.

Use deterministic exclusive file ownership because no existing Orloom/Jev service is available; do not add orchestration. Coordinator owns integration/receipts/GitHub operations; bounded builders own Home, atmosphere/renderer, test cleanup and capacity fixtures; Astra authors no product code and reviews the final integrated candidate plus any receipt-only descendant. Actual model cost/token telemetry is unavailable and must not be invented.

## Open real-use gates

Source-backed intelligence browser results use labeled fixtures. The realistic five-memory actual HTTP journey deliberately keeps remote processing disabled and abstains rather than inventing model output. Real-provider endpoint/models/credentials/privacy/prices/spending controls, physical iPhone Safari/desktop acceptance, live Access/Hyperdrive/grants/secrets and backup retention/restore deletion reconciliation remain unverified. Final aesthetic/product approval is distinct from an authorized engineering merge.

Follow [the concrete operator checklist](MONOLITH_PRIVATE_PILOT_READINESS.md) before any later deployment or personal-data admission. Never put secrets in chat/GitHub, use fixtures as live-quality proof, or infer authorization to deploy from this merge continuation.
