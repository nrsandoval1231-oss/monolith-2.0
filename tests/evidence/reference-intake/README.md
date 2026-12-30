# Approved-reference intake and visual repair pass

> Historical excerpt. Totals apply to the original run.

The owner added three original approved reference JPEGs at `fd29595a28697351837254a08365945712302ed4`. Each was independently viewed and mapped to Home A, Remember B and Explore C; original bytes, names, dimensions and SHA-256 are retained in [the reference register](../../../docs/design-reference/README.md). Standalone transparent metallic M/wordmark and brand-sheet binary were not included. No production artwork was generated, traced or cropped from the screenshots.

This pass changes only presentation CSS: mobile Home becomes question-led; the existing central Speak receives a silver rim; the desktop active navigation uses a silver pill; desktop capture rim and the existing procedural silver ribbons are more visible. Capture state, API contracts, source evidence, correction/deletion semantics and graph topology are unchanged. Mobile text capture remains directly available above the action row: this differs from A's depicted mobile hierarchy, and is explicitly not full visual sign-off.

The retained private-pilot receipts remain historical evidence. This directory records the new pass rather than overwriting that evidence. `browser-standard-interrupted.txt` is an interrupted scheduling attempt, not an acceptance result: it was stopped before validation to avoid overlapping shared test state and a builder's temporary UI server. Final passing receipts must be read separately.

## Acceptance gates

- **Verified:** original reference intake/identity/hashes; 102 automated tests across 16 files, strict typecheck, production web build; 58 browser checks (46 standard + 2 pilot + 4 canonical + 6 intelligence); no substitute artwork.
- **Partially verified:** bounded visual repair; fresh desktop/mobile screenshots inspected against actual approved JPEGs. The independent exact-commit review is retained separately. Exact brand/surface fidelity remains open.
- **Blocked:** standalone approved M/wordmark integration; real-provider quality/privacy/cost configuration; physical iPhone Safari/desktop-device acceptance; live secrets/grants and backup/restore evidence. See [operator checklist](../../../docs/MONOLITH_PRIVATE_PILOT_READINESS.md).
- **Deferred:** full product approval and separately authorized private deployment; no merge, deployment or production enablement was performed.

Next owner input: add the original transparent mark and horizontal lockup as `docs/design-reference/monolith-mark.svg` (or transparent PNG) and `monolith-wordmark.svg` (or transparent PNG) on the existing PR branch. Page reference screenshots are already received; do not upload them again or place credentials in the repository.

## Runtime binding and reproduction

Runtime and reference register commit: `4bf8aed` (parent `fd29595a28697351837254a08365945712302ed4`). The only runtime change relative to the upload is `apps/web/src/style.css`; its reviewed diff SHA-256 is `3eb116ffdc119dceada4bf74d56c351f0d6e9e38e1f6e1fe4b2785163a9569e0`. No dependencies, authentication, API, database or graph-engine code changed. Later commits retain evidence/documentation only.

Run sequentially using the existing disposable local test databases: `npm run verify`, `npm run test:browser`, `npm run test:browser:pilot`, `npm run test:browser:canonical`, `npm run test:browser:intelligence`. Capture harnesses use development identity and explicit fixture processing; they are not live-provider or physical-device evidence. Preserve the historical canonical screenshots by copying fresh artifacts to this directory and restoring the tracked historical originals afterward.

## Fresh visual comparison

| State | Evidence | Observed comparison / remaining difference |
| --- | --- | --- |
| Home | [desktop](desktop-home.png), [mobile](mobile-home.png) | Desktop silver active pill and capture rim are closer to A. Mobile now leads with the question and prominent silver Speak. Missing M/lockup, repeated text identity and text field before voice remain material differences; ribbons are more visible but still flatter than A. |
| Remember ready | [desktop](desktop-remember-ready.png), [mobile](mobile-remember-ready.png) | Calm node-free opening and three generic prompts preserved. Empty session does not invent conversations or reserve a source panel. Required Sora remains distinct from B's illustrative serif typography; silver fabric and mark remain unresolved. |
| Remember active | [desktop](desktop-remember-active.png), [mobile](mobile-remember-active.png), [mobile source sheet](mobile-sources-sheet.png) | Readable cited fixture response/follow-up, contextual sources and mobile sheet preserved. Derived states, not live-model or physical-device approval. |
| Explore full universe | [desktop](desktop-explore-universe.png), [mobile](mobile-explore-universe.png) | Real 3D projection, editorial left introduction, contextual right/stacked panel and floating controls preserved. Three nodes/one suggested edge remain sparse; cannot certify C's rich multicolor universe or maximum-density performance. |
| Explore focus | [desktop](desktop-explore-focused.png), [mobile](mobile-explore-focused.png) | Focus remains within the same graph, with no fake nodes/edges or circular redesign. |
| Original detail | [desktop](desktop-memory-detail.png), [mobile](mobile-memory-detail.png) | Original/provenance remain distinct from interpretations; transient source detail retained. |

All 28 screenshots from the fresh suites are hashed in `screenshot-sha256.json`; original baseline/private-pilot images were restored and preserved. A/B/C are design authority; fixture screenshots are implementation evidence only. Exact side-by-side comparison requires accounting for mockup framing and viewport differences; no pixel-perfect claim is made.

## Receipts and measurement limits

`verify.txt` records102/102 plus typecheck/builds. `browser-standard.txt`, `browser-pilot.txt`, `browser-canonical.txt`, `browser-intelligence.txt` record46/2/4/6 passes respectively. `format.txt` records CSS formatting. All four fresh performance JSON cleanupFailures arrays are empty. Headless software WebGL Explore startup measured3087ms desktop /4190ms emulated mobile; recall render171ms each. These measurements are sparse fixture integration timings, not physical-device latency, rendered FPS, prolonged leak freedom or live-provider performance.

The previous real local disabled-provider HTTP/lifecycle/PostgreSQL-restart journey and built CSP smoke remain linked from [the private-pilot receipt](../private-pilot/README.md). They were not rerun for this CSS-only pass, and never establish live-model quality or deployed configuration. No new external model call, production processing enablement, merge or deployment occurred.
