> Historical record clarification (2026-11-08): the final runtime 49b6bf05d637119c8aead4ab965258b27b94becc and evidence descendant c512206624dde4e5574850f52233951c0fd7d47b were both independently accepted in the original session. Earlier “pending” statements below describe interim review stages, not the final status. This record is preserved; the current pilot review is separate.

> Historical excerpt. Totals apply to the original run.

# Independent review — Astra

Reviewer role: read-only code reviewer; no product code authored or edited. Base c975bdefa1f907685338f4c7a63050909777c43a; initial integrated review f8b4a42fc8546fd0dd71043d4e443bde2890d642. Current status: ENGINEERING REVIEW ACCEPTED for final runtime49b6bf05d637119c8aead4ab965258b27b94becc; all seven material findings resolved. Exact visual/product acceptance remains gated. Evidence-only descendant SHA check pending. Historical findings below are retained with repair dispositions.

Read AGENTS.md, docs/PRD.md, docs/DECISIONS.md, docs/ARCHITECTURE.md, docs/MONOLITH_UI_CANONICAL.md, docs/MONOLITH_UI_IMPLEMENTATION.md. Inspected all new runtime TypeScript, changed integration/controller, source-validation dependencies, targeted tests, major responsive CSS, and completed canonical desktop/mobile screenshots.

## Findings against f8b4a42

1. **P2 — Multi-source recall handoff discards disconnected evidence.** apps/web/src/ExplorePage.tsx:53–55,77–79. Remember sends all evidence IDs, but graph request takes only first ID and returns its persisted neighborhood. Reproduce: recall two sources without a persisted relationship, press “Explore these memories”; only first source appears. Retain all explicit IDs in a bounded owner-validated request, without inventing links. Root accepted repair.
2. **P2 — Rejected recent interpretations exhaust graph limit before eligible older sources.** packages/db/src/graph.ts:52,77–79. SQL LIMIT121 precedes effective review rejection filter. Independent exact-commit PostgreSQL repro: 121 newer rejected interpretations and one older valid interpretation yield zero overview nodes, two original fallbacks; direct focused query still finds valid older node. `/workspace/scratch/astra-prelimit.mts`, `astra-original-graph.ts`, and `astra-prelimit-result.json` retained. Repro uses unique owner and deletes it afterward. Working-tree repair already returned the older valid node before exact-commit repro; final commit revalidation pending.
3. **P2 — Original capture nodes ignore search and selection styling.** apps/web/src/ExploreScene.tsx:230–255. Search reports match counts and filters list but original fallback sprites neither dim unmatched originals nor highlight selected original; processed-node branch implements both. Reproduce with disabled processing and two distinct original captures: search one, then select it. Root accepted repair.
4. **P2 — Unsupported arrow glyphs render visible missing-glyph boxes.** apps/web/src/RememberPage.tsx:178,227,366,386; ExplorePage.tsx:433; main.tsx View all action. Actual final desktop/mobile canonical screenshots show missing glyphs for ↗. Replace with shared SVG arrow. Root accepted repair.
5. **P2 — Remember duplicates expanded source lists and pushes mobile follow-up far below the answer.** apps/web/src/RememberPage.tsx:279 plus contextualContent118–230; apps/web/src/RecallPanel.tsx:36–70. Three-source fixture mobile screenshot shows source list unconditionally expanded in answer area and duplicated in contextual panel; follow-up requires several screens of scrolling. Canonical spec requires progressive/collapsible evidence. Use compact/collapsible evidence presentation in Remember, preserve legacy modal source behavior. Reported to root.

## Security, correctness, performance observations

No material new auth/owner isolation defect found: graph route inherits authenticated /api middleware and no-store; every graph SQL query includes owner predicates; foreign and absent focus both return404; source hash, exact span, latest correction revision, current extraction state and effective rejection are validated before output. Relationships are persisted, owner-scoped, unrejected and restricted to validated returned endpoints. Read-only repeatable-read transaction with statement timeout. Explicit node120, edge200, original30 bounds; original fallback does not fabricate semantic edges.

Main capture retains frozen pending draft/idempotency payload, error persistence, existing deletion/correction/export contracts. Remember guards in-flight responses with sequence revision; Explore aborts outdated requests and separates source revision. Native dialog provides modal focus isolation; page-hidden Remember remains outside visible navigation. Scene uses demand rendering, bounded DPR, lazy split and accessible list; provided final tests exercise actual WebGL context loss and repeated unmount. These observations are not a production certification.

Completed pre-repair screenshots reviewed: desktop Home, Remember ready/active, Explore universe, source detail; mobile Home, Remember active, Explore universe. Canonical overall composition appears coherent and source-first detail remains visible. Sparse fixture universe correctly has only3 nodes/1 persisted link; it must not be inflated to imitate rich reference art. Mobile full-page screenshots include fixed navigation at the viewport boundary; this alone does not establish obstructed scrolling.

Root retained final pre-repair verification receipts:98 tests/build; canonical4 desktop/mobile journey+cleanup tests; browser regression30 and intelligence6. Reviewer independently ran the focused PostgreSQL bug repro, not those entire suites. Performance artifacts measure software WebGL, only3 graph nodes, and emulated mobile; desktop orbit p95~216.6ms, mobile~33.4ms. No physical-device, maximal projection or long-duration/GPU leak claim supported.

## Explicit acceptance gates

Approved metallic M/source artwork and standalone approved reference binaries are missing. Text wordmark is an acknowledged temporary boundary, not an approved equivalent. Exact visual fidelity cannot be signed off from textual specification and these screenshots alone. Live provider quality, production auth/infrastructure, backup/restore/retention and physical-device performance remain unverified. Model/cost metrics unavailable; none invented. No merge/deploy/publish authorization inferred from tests.

## Repair review — c6ff5104571e44f6c6c412adbb4bb03a9ebd4c3f

Reviewed exact repair commit diff. Findings1–5 are repaired in source: bounded20-ID owner-validated graph union preserves disconnected explicit evidence; SQL filters effective latest content rejection before LIMIT; originals share query match set and selected/dim styling; SVG arrows replace unsupported glyphs; Remember renders only answer/uncertainty plus one contextual evidence area with provenance/review/temporal labels retained. Legacy RecallPanel keeps evidence by default.

Independently created isolated monolith_astra_test and ran `vitest run tests/graph.test.ts tests/graph-layout.test.ts`:11/11 passed, `/workspace/scratch/astra-repair-tests.txt`. Re-ran independent121-rejected reproduction against repair commit: older valid node is present, overviewNodeCount1, no original fallback; `/workspace/scratch/astra-prelimit-repaired-result.json`. No shared fixture database mutated by these repair checks.

Reviewed additional root-discovered context loss fix: listener now owned by World effect, unregisters on cleanup and checks mounted/connected before switching to fallback. Genuine live context loss still handled. Desktop accepted browser cleanup/handoff/recenter journey passed; fresh desktop Home/Remember active screenshots show proper SVG arrows and source layout. These runtime observations close original desktop findings, subject to final full test receipt.

New root-discovered mobile blocker prevents final approval at this SHA: Sources sheet last handoff action overlaps fixed bottom navigation. .remember-page z1 creates stacking context; sheet z30 remains below root nav z10. Accepted canonical mobile run failed ordinary handoff while waiting for graph response. Required repair: safe-area-aware sheet bottom clearance and last action reachable with normal touch; final CSS repair/revalidation pending. Do not report canonical accepted run as all green.

## Final runtime review — 49b6bf05d637119c8aead4ab965258b27b94becc

Reviewed exact final CSS/test diff. Mobile sheet bottom is offset by76px plus safe-area inset, height is constrained to available viewport and scroll padding retains final action. Inspected fresh `mobile-sources-sheet.png` viewport: “Explore these memories” is completely above fixed nav with visible clearance; correct SVG arrows. Inspected fresh mobile Remember active screenshot: follow-up directly follows answer/uncertainty, sources collapsed; source attribution preserved in opened sheet. Final canonical accepted log independently read:4/4 passed, including ordinary desktop/mobile handoff and recenter, source deletion reconciliation, and actual live context loss fallback. No forced action clicks used.

**Disposition: all five reviewer P2 findings and two additional root-discovered lifecycle/mobile findings resolved. No remaining actionable code defect found in reviewed runtime49b6bf0.** This is approval of the reviewed code change for PR review, not full exact-visual/product acceptance or permission to merge/deploy. Brand/reference fidelity gate remains open, as do the external quality/production/performance boundaries above. Refreshed final fixture contains3 real persisted synthetic sources and1 persisted relationship; previous9/15 measurements were from repeated setup captures and are superseded by refreshed artifacts.

Final full verification receipts and evidence-only descendant SHA check remain pending at time of this entry; isolated11-test independent verification applies to the runtime unchanged by this CSS-only descendant.

## Verification receipt completed

Independently inspected retained accepted logs after final runtime49b6bf0: npm verify typecheck,102/102 tests across16 files, web build completed; standard browser32/32, canonical4/4, intelligence6/6. These are root-executed retained runs; reviewer-executed isolated graph/layout11/11 and independent before/after PostgreSQL reproduction are distinguished above. No remaining known test failure in final accepted set.

Final performance artifacts:3 nodes/1 edge; desktop recall132ms, Explore2024ms; emulated mobile recall131ms, Explore3321ms. Software-WebGL orbit p95 desktop283.3ms, mobile16.7ms. Measurements vary and do not certify60fps, physical-device performance, maximum120-node GPU behavior, or long-session leak freedom.

Final engineering disposition remains accepted with no outstanding actionable code findings. Exact canonical visual fidelity is expressly NOT certified: approved metallic artwork and reference binaries are absent, text identity is temporary. Live provider accuracy/cost, production authentication/infrastructure and backup/restore remain external gates. No merge/deploy permission inferred.
