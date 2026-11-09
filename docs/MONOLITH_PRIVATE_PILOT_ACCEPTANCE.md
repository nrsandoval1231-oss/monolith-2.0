# PR #5 acceptance pass and evidence plan

Baseline inspected 2026-11-08: expected and actual remote PR head `c512206624dde4e5574850f52233951c0fd7d47b`; PR open and unmerged. Original acceptance receipts establish 102 automated tests and 42 browser checks. Existing seven independent-review repairs remain binding. No feature expansion, redesign, merge, deployment or production processing is authorized.

This requested acceptance report consolidates new visual, provider, device and operational evidence rather than creating another product specification. Canonical design authority remains MONOLITH_UI_CANONICAL.md and the three individually approved screenshots.

## Execution and ownership

1. Home/Remember builder: verify and repair review findings in main.tsx; own new pilot-home.spec.ts. Preserve multiline originals, single guarded navigation, local review state/global invalidation and initial loading.
2. Explore builder: verify and repair stale lifecycle handoff recovery in ExplorePage.tsx; own new pilot-explore.spec.ts. Preserve all-source handoff, bounded projection, source semantics, camera and context-loss cleanup.
3. Readiness builder: read-only configuration/security inventory; own MONOLITH_PRIVATE_PILOT_READINESS.md. No credential values, remote changes, provider calls or invented operational policies.
4. Visual assessor: inspect canonical images visible in the conversation and retained states; own MONOLITH_UI_VISUAL_ACCEPTANCE.md. Reference binaries were subsequently received at fd29595; standalone brand artwork remains an asset gate; no reconstructed logo.
5. Coordinator: shared textarea styling, narrowly scoped verification scripts/config, fresh screenshots, receipts, evidence hygiene and PR update. New acceptance scripts use existing dependencies/APIs only; they are necessary to reproduce the requested controlled pilot checks.
6. Independent Astra: final integrated commit and evidence review, no authored product code, no self-certification by builders.

Orloom/Jev are unavailable; existing collaboration tools provide deterministic allocation, at most four parallel builders, explicit file ownership and bounded review. No new orchestration infrastructure. Model/cost telemetry is not inferred.

## Gates and verification order

- Confirm configuration presence without exposing values. Current managed environment has no configured secrets/runtime variables; local memory mode is disabled. Cloudflare live account and device state require independent evidence, not local defaults.
- Reproduce new PR findings before code repair; retain RED/GREEN receipts. New tests complement the original 102/42 baseline, not replace it.
- Run all browser suites sequentially with fresh desktop/mobile screenshots. Preserve original evidence files; copy new screenshots/measurements to tests/evidence/private-pilot before restoring historical screenshot artifacts.
- Run real HTTP controlled synthetic capture/correction/delete/export/restart acceptance after browser sessions end. It intentionally uses disabled mode when real-provider prerequisites are absent and records semantic/live steps as blocked. Fixtures never establish live-model quality.
- Run strict typecheck, all unit/integration tests, production web/Worker dry-run builds, formatting, dependency audit and targeted production-header/build checks.
- Document Verified / Partially verified / Blocked / Deferred, actual metrics and exact external prerequisites. Physical iPhone Safari acceptance remains open without an authorized device. Headless/WebKit/emulation results must be labeled separately.
- Commit reviewed runtime, obtain independent exact-SHA review, retain docs/evidence, recheck final evidence-only head and update PR #5. No merge or deployment.

## Approved asset intake

The owner supplied three original reference JPEGs in commit `fd29595a28697351837254a08365945712302ed4`, registered with hashes in [design-reference/README.md](design-reference/README.md). Standalone approved metallic M/wordmark and the brand-sheet binary remain missing. Their intake location is PR branch `feat/canonical-monolith-ui` under `docs/design-reference/`: monolith-mark.svg (or transparent PNG), monolith-wordmark.svg (or PNG), and approved-brand-sheet.png. The page references retain their original JPEG names; they do not need re-uploading. Preserve source originals and hashes; runtime copies must use the supplied original artwork. Never put provider secrets in GitHub. Fetch and inspect remote asset commits before integration; do not overwrite concurrent work.

## Current disposition

Acceptance in progress. This document is a plan and ledger, not a passing receipt. Final statuses are recorded below after verification, linked to retained evidence and the final PR SHA. The earlier acceptance remains historical and is not proof that this pass ran.

## Completed local work

Runtime repairs are retained at 1fd18cd4c15b2272718c527629defcd21f578885. Fresh verification preserves 102 automated checks and the original 42 browser checks; 16 new targeted browser regressions bring the total to 58. Controlled realistic synthetic memory testing passes available capture/lifecycle/restart operations with processing disabled and explicitly records live-model steps as blocked. The actual production-bundle/Pages-header smoke passes locally with renderer API stubs. New screenshots and comparisons, safe configuration/device inventory, known trial failures, and operational gates are indexed under tests/evidence/private-pilot.

The branch has not been merged or deployed. The owner has been given the exact GitHub artwork intake location. The original packaging lacked approved binaries; the subsequent upload supplies all three page reference JPEGs, while standalone brand artwork and provider/device configuration remain unavailable; complete visual/private-pilot approval is not claimed. Exact final independent review and final SHA are recorded with PR #5.

Independent Astra review accepted the exact integrated candidate b8279460d0a7dcb25a3fe8ee3ca67daa4084c6f0 for local engineering scope. It checked all 29 screenshot hashes, 102 automated and 58 browser receipts, empty cleanup failure arrays and explicit test limitations. This does not grant visual, real-provider, physical-device, production or deployment acceptance. The descendant evidence-only final head is confirmed separately in PR #5.

## Merge continuation authorized by the owner

The owner's subsequent instruction, “keep going until you can merge,” authorizes completing remaining engineering/visual repairs and merging PR #5 after required checks and independent review pass. This supersedes earlier merge-only prohibitions for this PR; it does not authorize deployment, production processing, infrastructure provisioning or a real-use pilot.

The merge pass verifies the three outstanding review threads (acceptance cleanup/receipt integrity, reproduction addresses, focused multiline draft readability), fixes canonical mobile ordering and ribbon rendering, retains all prior functionality, and adds explicit bounded renderer fixture evidence. Local/fixture engineering proof remains distinct from live-provider quality, physical-device acceptance, final owner aesthetic sign-off and operational readiness. Those gates must remain documented after an engineering merge.
