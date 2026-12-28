# Canonical UI implementation plan and execution ledger

> Historical implementation ledger. [D025 and the Obelisk family identity](BRAND.md) govern current branding. Use the [canonical UI guide](MONOLITH_UI_CANONICAL.md) for current behavior.

Goal: implement the authorized Home, Remember and Explore experience around the existing owner-scoped memory engine. Spec: [MONOLITH_UI_CANONICAL.md](MONOLITH_UI_CANONICAL.md), plus the user's complete master specification.

This document records the original implementation plan and historical repair ledger. The supplied artwork of that phase, 105/74 verification and the owner-authorized merge continuation are tracked in [the acceptance ledger](MONOLITH_PRIVATE_PILOT_ACCEPTANCE.md). Earlier missing-artwork and no-merge delivery boundaries below describe that original phase; the later merge authorization does not permit deployment.

## Reconnaissance

- Default branch main: c975bdefa1f907685338f4c7a63050909777c43a. PRs #1–#4 merged; #4 merged 2026-11-08 02:27:23 UTC, delivering memory intelligence. No merge dependency gate or duplicate implementation required.
- React/Vite capture controller, native dialogs, draft recovery and frozen retry payloads work by existing implementation/tests. Preserve them.
- Hono Cloudflare API and PostgreSQL/pgvector processing, recall, review, correction, deletion and export exist. Existing production boundaries remain.
- Reuse RecallPanel, SourceMemoryPanel, MemoryControls, source validation helpers, authenticated request middleware and database lifecycle cascades.
- At original reconnaissance, image/audio/file ingestion, durable conversations, production provider verification and approved logo files were missing. Logo files have since been supplied and integrated; the other boundaries remain. Artifacts schema is a boundary, not an ingestion implementation.
- No Orloom/Jev runtime exists here. Deterministic assignment below replaces unavailable routing; no orchestration is added to the consumer product.
- Existing tests/README's older no-parallel-builders convention is superseded by the user's explicit parallel implementation harness directive. No additional services or CI added.

## Shared contracts / ownership

- Home/global builder owns main.tsx, style.css, shared UI tokens, Brand.tsx, Atmosphere.tsx. Keeps existing modal controller and lifecycle semantics; separate page state owns navigation.
- Remember builder owns RememberPage.tsx and remember.css. Props: revision, mode, onOpen(captureId), onExplore(memoryIds), initialQuestion. Exact recall endpoint, session-only history, revision invalidation.
- Explore builder owns ExplorePage.tsx, ExploreScene.tsx, graph-layout.ts, explore.css and layout tests. Props: revision, focusIds, onOpen(captureId), onAsk(question). R3F scene lazy loaded with list fallback.
- Graph builder owns graph repository/routes/contracts and graph tests; mounts narrowly scoped route in app.ts. GraphResponse contains mode, clusters, nodes with validated evidence, persisted edges, original capture fallback and explicit bounds. Maximum 120 memory nodes / 200 edges / 30 originals. A validated ids list preserves up to 20 explicit recall sources and persisted neighbors, including disconnected evidence. Effective human rejections filter before the projection limit. No model calls.
- Coordinator owns setup, dependencies, docs, integration verification and evidence. Independent reviewer owns review only and checks final integrated commit.

## Steps and gates

1. Establish baseline npm ci, database migration, typecheck/tests/build and browser setup. Retain actual outputs.
2. Home: tokens, responsive navigation, actual draft capture/recent memories; verify durable retry and lifecycle regressions. The original missing-artwork gate was subsequently closed by the owner uploads; current aesthetic acceptance remains separately scoped.
3. Remember: ready/active states, real recall/evidence, bounded explicit followup context, actual session history, Explore handoff. Verify source-backed results and invalidation.
4. Explore: validated bounded graph API, source-scoped edges, stable organic 3D scene and accessible list. Verify owner isolation, rejected/stale/deleted exclusions, bounds and keyboard/mobile behavior.
5. Integrate: existing memory detail, loading/error/empty states, cross-page lifecycle reconciliation, screenshots, measured browser performance, all existing commands and targeted tests.
6. Commit integrated result, independent final review, fix material findings and targeted revalidation. Record exact reviewed SHA, then open review-ready PR with honest limitations. The original delivery prohibited merge/deploy; the later owner instruction authorizes engineering merge after review/checks, while deployment stays gated.

## Review focus

Ambiguous write retries must never duplicate originals. Corrections/deletions must remove stale recall/graph/session state. Unknown and foreign graph focus must be indistinguishable. Sparse accounts and disabled models must never gain fake data. WebGL failure, keyboard/touch and reduced motion must retain access to real memories.

## Dependency justification

Existing modules cannot render a genuine 3D graph: Three.js, React Three Fiber and Drei provide the explicitly requested scene and camera controls. @types/three supplies strict typing. Fontsource Inter/Sora packages self-host specified fonts without runtime third-party font requests. No new backend service or inference package is needed.

## Verification / metrics

Evidence lives in tests/evidence/canonical-ui. All receipts must distinguish baseline, actual PostgreSQL/API validation, deterministic fixture-only browser recall, mocked failure paths and external unverified behavior. Task/review outcomes and retries will be added after execution. Model usage/cost is not exposed by this harness; do not invent it. Started 2026-11-08 UTC. Historical engineering acceptance is complete within the documented local scope; visual and production acceptance gates remain open.

## Review repair ledger

- Initial integrated code: f8b4a42fc8546fd0dd71043d4e443bde2890d642.
- Independent Astra found five P2s: incomplete multi-source handoff; rejected sources starving the bounded projection; unhighlighted original captures; unsupported arrow glyphs; duplicated expanded Remember evidence. All repaired in c6ff5104571e44f6c6c412adbb4bb03a9ebd4c3f.
- Final browser handoff testing exposed stale context-loss callbacks on deliberate Canvas teardown; listener lifetime cleanup repaired in the same commit. Actual context-loss fallback remains tested.
- Final source commit and verification/visual/device/provider boundaries are indexed in tests/evidence/canonical-ui/README.md; final head and independent acceptance are recorded with the PR.
- Production deployment/merge are not part of this execution. Brand source artwork remains an external fidelity gate.

## Final local verification

Runtime head: `49b6bf05d637119c8aead4ab965258b27b94becc`. `npm run verify`: 102/102 tests and all builds. Browser acceptance: 32 standard +4 canonical +6 intelligence checks, all passed. Astra independently passed 11 targeted tests and accepted this exact runtime after all seven repairs; see retained independent-final.md. Mobile sheet repair and ordinary source handoff are retained in the final screenshot/tests. Final evidence-only head is recorded by the PR because a commit cannot contain its own SHA.

Final timing JSON reports actual software-rendered performance and three-cycle heap samples; no physical-device, maximum-density or long-session leak certification. Execution metrics record measured checkout-to-evidence duration, review retry waves and unavailable model/cost telemetry. Overall design/production definition of done remains gated on approved artwork/reference binaries and documented external verification.
