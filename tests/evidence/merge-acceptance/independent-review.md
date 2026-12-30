# Independent engineering merge review

> Historical excerpt. Totals apply to the original run.

**Candidate:** `9c2c6e9c506ecb927ce0c0f8627023092298eca0`
**Product/test runtime:** `5e5e0eeec3dc3e64f6529a2adfbd53f46618c02b`
**Reviewer:** independent Astra; no product implementation authorship. Review performed 2026-11-09. The candidate was clean before this report; this report is the only file authored by the reviewer in this pass.

## Recommendation

**Recommend engineering merge of this candidate through the normal GitHub merge path, bound to the final expected head and current remote checks/review state.** No unresolved engineering blocker was found in the reviewed changes. The owner's later instruction authorizes this engineering merge; it does not authorize deployment, production processing or real-use pilot admission.

This recommendation is not full visual/product acceptance, physical-device performance approval, live-provider quality approval or operational readiness. Those gates remain open below. A report/metrics-only descendant requires exact-head confirmation before merge.

## Independent inspection and evidence

Read the repository instructions and governing PRD, decisions, architecture, canonical UI, private-pilot acceptance/readiness and lifecycle documents. Reviewed the final source changes, test/harness repairs, current documentation, retained failed trials and final receipts. The integrated candidate changes only documentation/evidence after the reviewed runtime commit; product source, browser tests and original supplied artwork remain unchanged.

- Verified all **33 screenshot SHA-256 hashes** against actual files and confirmed the manifest covers every PNG in this evidence directory. These comprise 31 current captures and two clearly named before-batching comparisons.
- Inspected eight representative fresh images directly: desktop/mobile Home, desktop Remember active, mobile source sheet, desktop focused Explore, desktop original detail, mobile Explore universe and the desktop explicitly mocked 120-node/200-edge renderer. Reopened all three approved original JPEG references for comparison. Prior independent review established byte-preserved owner SVG/runtime copies and transparent PNG/package integrity; this pass does not change those assets.
- Inspected final receipts: **105 automated tests in 17 files**, strict typecheck, production build; **74 browser checks** comprising `browser-standard-final.txt` 60, pilot 4, canonical 4 and intelligence 6. The earlier `browser-standard.txt` is a retained 58-check intermediate run, not the final count. Prior checks remain represented.
- Independently ran the three pure cleanup fault tests earlier in this review sequence; the retained `independent-helper-tests.txt` passes. Final database/browser results were assessed from the coordinator's retained executions rather than rerun concurrently against shared resources.
- Confirmed all four current canonical `cleanupFailures` arrays are empty. Actual authenticated local HTTP fixture processing/retrieval, correction/deletion/export/isolation and PostgreSQL restart receipts pass. The separate five-invented-source disabled-provider journey verifies originals, idempotency, correction history, deletion/export exclusion and restart persistence while returning processing 409 and abstaining truthfully. It does not claim live-provider success.
- Inspected the production smoke script and completed receipt: actual built bundle and committed security headers, decoded supplied brand images, favicon 200, three pages/lazy WebGL, no recorded CSP errors or external origins. API responses are explicitly mocked; this is not production authentication, routing or provider proof.

## Source, interaction and lifecycle findings

The Home textarea retains exact original bytes and frozen retry payload/key. Four visible focused lines and top-anchored Save address both focus-collapse and compact-retry pointer movement. Tests include native pointer down/up, strict retry payload checks, multiline recovery, keyboard order and the same textarea node across resizing. A single cleaned-up media listener drives keyed DOM order, matching mobile Capture/Speak/Write and desktop input-first layouts. Mobile Home has one central identity. Initial session failure now keeps recovery on Home and disables inaccessible destinations until retry succeeds; no authentication middleware or server authorization changed.

The static decorative atmosphere uses unique SVG identifiers, no external resources or motion loop, and remains outside graph semantics. Shared Explore fabric sits behind the existing transparent canvas. Palette changes affect presentation only. No provider runtime, API contract, database schema or dependency was added by this continuation.

Edge batching uses the same validated visible edges, endpoints and quadratic control points, sampled at 20 segments. Each independent segment is represented explicitly; cumulative dash distance resets per real relationship, avoiding joins between unrelated memories. At most four visual groups preserve suggested/accepted and selected highlight semantics. Replacement/unmount disposes the created geometries. Nodes, picking, camera and source provenance remain unchanged. Native thin-line rasterization can be approximately 1px rather than the prior 0.7px; the inspected images make that tradeoff reviewable.

The acceptance helper preserves primary errors, attempts every cleanup independently, and publishes a passing receipt atomically only after successful execution and cleanup. Fault tests cover primary/cleanup/publication failure paths. This addresses the prior cleanup masking/receipt overwrite finding. The other outstanding baseline findings—reproduction address errors and focused one-line review—are also repaired in source/docs and covered by evidence. Earlier owner-isolation, exact-original, correction/deletion/export, invalidation, stale handoff, guarded-navigation and source-validation repairs remain intact.

The renderer recenter test now compares canvas-relative positions, preserving the strict <2px bound and recording page scroll to distinguish auto-scroll from camera drift. The canonical journey watchdog changes only 90 to 180 seconds; independent trace inspection showed full-page screenshots exhausted much of the old budget. All behavior assertions and 89 frame samples remain. Failed trials are retained and are not counted as passes.

## Visual and performance limits

The supplied M/lockup/favicon are received and integrated; missing artwork is no longer a gate. Home hierarchy and folded atmosphere are closer to A; mobile source access remains above navigation, and detail clearly separates originals from interpretations. The current fabric lighting/material geometry is not pixel-identical to the references. Mobile retains text/file controls and real recent originals, creating a longer page than A's compact phone illustration. The mocked dense graph demonstrates supported colors and real renderer behavior but does not establish C's exact organic visual finish or any actual account's richness. Sparse persisted data must remain sparse.

Performance remains **unapproved**. Under software WebGL, the matched 120/200 renderer's 29-sample p95 improves from 4716.5 to 200.1ms desktop and 600 to 100ms emulated mobile after batching. These individual runs are useful engineering evidence, not statistical or hardware certification. The canonical persisted fixture still records 89-sample p95 **750ms desktop / 1716.6ms mobile**; orbit/cleanup p95 is **1233.2 / 400ms**. These adverse spikes remain material and must not be hidden behind functional pass counts.

The reduced-motion, pre-scrolled, one-mocked-original production A/B/A records all 29 samples per phase: atmosphere visible/hidden/visible p95 about **566.7 / 583.3 / 516.7ms**. It does not support attributing all stalls to the atmosphere, and does not prove general responsiveness. Earlier uncontrolled trials remain distinct. rAF intervals are not rendered FPS. Short heap samples, removed canvases and context-loss fallback do not prove long-session GPU leak freedom.

Before real-use pilot admission, retain separate gates for approved live-provider endpoint/models/credentials/privacy/prices/budgets and quality; authorized physical iPhone Safari and desktop-device interaction/performance; live effective grants/secrets; explicit backup retention, isolated restore and deletion reconciliation. Owner aesthetic/product approval and separately authorized deployment/processing remain outstanding.

## Merge governance

The retained effective-rules snapshot is empty; GraphQL reports no legacy branch protection/review requirement, and repository settings permit normal merge commits. The earlier admin endpoint 403 is disclosed. No rule, approval requirement or check was disabled. However, the baseline PR/check snapshots refer to historical head `3d1c42e32c492f39b93ce5dce63e4c50241682b2`, including an in-progress CodeRabbit run; they are not final-head remote-check certification.

Complete the normal expected-head merge with current remote status and resolve/record the repaired review threads through the coordinator's authorized PR workflow. Do not use an admin bypass or infer deployment authority. Subject to that normal merge gate and exact evidence-only descendant confirmation, the local engineering review supports merge.
