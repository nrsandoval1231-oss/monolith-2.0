# Supplied vector logo integration

> Historical excerpt. Totals apply to the original run.

Owner upload `69535599214d17b9cad9d9f083e272eec2ab4df0` contains 12 standalone SVGs. [Asset register, transparent PNG exports, complete package and hashes](../../../docs/design-reference/README.md). All original SVGs match ZIP bytes; runtime mark, Monolith 2.0 horizontal lockup and primary favicon copies match their source originals. No redraw, tracing, generated mark or screenshot crop was used. PNGs are 2x transparent browser renders of original SVG bytes, not new source artwork. Reproduce with `node --import tsx tests/evidence/brand-integration/export-logos.mjs`.

Runtime change is limited to `Brand.tsx`, bounded brand CSS and the SVG favicon link in `index.html`. Original images reserve aspect-ratio dimensions, have accessible image names, use same-origin resources and introduce no dependencies or external font/network references. Existing Home capture and all memory/controller/API/graph/lifecycle code are unchanged. The header uses the supplied 2.0 lockup; Home uses the supplied M, with a compact mobile name. Tablet widths get bounded logo/nav spacing to preserve separate controls.

## Verification status

- **Verified:** safe flat archive extraction; 12 original-vector XML structures, 3 exact runtime copies, 12 transparent RGBA PNG exports and package/manifest integrity. `verify.txt` records 102/102 automated tests, strict typecheck and all production builds; `typecheck-final.txt` covers the new browser test. Accepted browser receipts record 48 standard + 2 pilot + 4 canonical + 6 intelligence = 60 passes, preserving prior 58 and adding 2 brand checks.
- **Partially verified:** final composition/surface fidelity and responsive comparison remain independent of successful file integration. Rich actual-data graph, physical-device performance and live-model quality are not proved by fixture screenshots.
- **Blocked:** real provider/privacy/cost configuration, authorized physical iPhone Safari/desktop Chrome testing and live grants/secrets/backup-restore receipts. See [operator checklist](../../../docs/MONOLITH_PRIVATE_PILOT_READINESS.md).
- **Deferred:** full product visual approval and separately authorized private deployment. No merge, deployment or processing enablement occurred.

## Trial integrity

`verify-database-unavailable.txt` is a failed prerequisite trial: PostgreSQL was stopped (`ECONNREFUSED 127.0.0.1:5432`), not a passing test receipt. `database-start.txt` records starting the existing local Docker database. `verify.txt` is the subsequent accepted rerun. Do not count skipped tests in the failed trial as passes. No test assertions were weakened.

Historical private-pilot and reference-intake receipts remain separate and unchanged. New screenshots should be retained here before restoring any canonical files overwritten by the existing screenshot harness. Browser/API intelligence checks use explicitly labeled development fixtures, not real external model calls. All physical-device/live-provider/production limits remain open.

## Exact runtime and fresh evidence

Runtime/assets commit: `df40a809bfefe8267963777244a47a6ba4614b52`, based on owner upload `6953559`. Later commits retain evidence/review only. Independent review is retained in `independent-review.md` and exact final-head confirmation in PR #5.

The new `tests/browser/brand.spec.ts` checks real decoded logo images, separate logo/navigation/Saved controls, and no horizontal overflow at 320/375/414/651/700/850/851/1024/1280px. The tablet overlap risk identified in static review was repaired before the passing run. Existing standard lifecycle/capture and all pilot/canonical/intelligence assertions remain intact.

`asset-integrity.json` independently reproducibly binds all 12 extracted SVGs to the owner ZIP, 3 public copies to source bytes, 24 package assets to manifest hashes and the package's manifest bytes. PNGs are RGBA exports. `png-exports.json` records dimensions. `production-build-smoke.json/.txt/.png` proves only a local Vite production-bundle renderer served with actual security headers and explicit synthetic API stubs; both brand images decode, favicon returns 200, no CSP errors or external requests, and all three pages/lazy WebGL load. It is not production authentication or live-provider proof.

### Fresh desktop/mobile comparison

| State | Evidence | Comparison and limit |
| --- | --- | --- |
| Home | [desktop](desktop-home.png), [mobile](mobile-home.png) | Exact supplied metallic M now replaces the text hero; exact 2.0 horizontal lockup replaces header text. Mobile retains a compact name under the M. Capture, understated actions and recent originals remain. Metallic asset-file integration is complete; the supplied vector's finish is not a pixel identity claim against the reference screenshot. Mobile text-before-voice/density and flat procedural ribbons remain open composition differences. |
| Remember ready | [desktop](desktop-remember-ready.png), [mobile](mobile-remember-ready.png) | Real logo appears in consistent header; node-free editorial opening remains. Required Sora and procedural atmosphere differ from B's illustrated treatment; empty history is not fabricated. |
| Remember active | [desktop](desktop-remember-active.png), [mobile](mobile-remember-active.png), [mobile sources](mobile-sources-sheet.png) | Cited fixture answer, original evidence, follow-up and safe source sheet retained; derived states are not live-model quality proof. |
| Explore | [desktop universe](desktop-explore-universe.png), [mobile universe](mobile-explore-universe.png), [desktop focus](desktop-explore-focused.png), [mobile focus](mobile-explore-focused.png) | Supplied identity now consistent; genuine bounded 3D and persisted suggested edge remain. Three fixture nodes/one edge cannot certify C's rich multicolor composition or high-density performance. No fake data added. |
| Memory detail | [desktop](desktop-memory-detail.png), [mobile](mobile-memory-detail.png) | Original-first transient detail and interpretation/provenance distinction remain. |

All 29 fresh screenshots are hashed in `screenshot-sha256.json`; historical evidence was restored. All four cleanupFailures arrays are empty. Software-WebGL sparse fixture timings: recall 136 ms desktop / 202 ms emulated mobile; Explore startup 1840 ms / 5368 ms. These are local headless measurements, not actual physical-device latency/FPS, smooth midrange-mobile certification or prolonged GPU-leak freedom. Keep physical-device and dense-graph gates open.

No external model calls or production enablement occurred. The prior controlled disabled-mode HTTP/PostgreSQL-restart journey remains historical; it was not rerun for logo-only changes. No merge/deployment was performed.
