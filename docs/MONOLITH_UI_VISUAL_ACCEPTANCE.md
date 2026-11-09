# PR #5 visual acceptance — private pilot

Status: **partially verified; product visual approval remains open.** This acceptance record supplements, rather than replaces, [the canonical design authority](MONOLITH_UI_CANONICAL.md). The user explicitly requested retained desktop/mobile comparisons and brand-asset status; the canonical document records design rules, while this document records observed evidence and unresolved acceptance gates.

## Standalone vector integration update

Owner upload `69535599214d17b9cad9d9f083e272eec2ab4df0` supplies 12 real standalone SVG assets. Exact supplied M, 2.0 horizontal lockup and primary icon are now integrated, replacing temporary text identity. [Originals, PNG exports and hashes](design-reference/README.md) are registered. Earlier missing-logo observations below are historical and are superseded for this integration; they do not describe the new runtime. Fresh evidence belongs under [brand-integration](../tests/evidence/brand-integration/README.md). Surface/ribbon/mobile composition, rich actual-data graph, live-provider and physical-device fidelity remain separate open gates.

## Original reference intake and subsequent repair

The owner upload `fd29595a28697351837254a08365945712302ed4` closes the missing page-reference-binary gate. All three originals have been directly inspected and are registered with hashes in [design-reference/README.md](design-reference/README.md). It does not supply standalone production brand artwork.

Runtime `4bf8aed6c0fb119945fef39d28198304a9513ead` makes bounded CSS repairs: a silver active navigation pill, brighter desktop capture rim, a question-led mobile Home heading, stronger central Speak rim, and more visible existing ribbons. The historical comparison and screenshots below describe the previous private-pilot runtime and remain retained as such; new screenshots and final disposition belong to [the reference-intake evidence](../tests/evidence/reference-intake/README.md). Changes do not imply exact visual approval. The central metallic M is still absent; mobile text capture remains ahead of voice; procedural ribbon geometry differs from the approved flowing silver fabric. No memories or relationships were added to imitate reference density.

## Authority and comparison limits

The three individually approved conversation images govern Home (A), Remember (B), and the final organic Living Mind (C). The brand sheet confirms the metallic M and wordmark. The rejected six-screen composite has not been used. The owner subsequently supplied all three original approved reference JPEGs in commit `fd29595a28697351837254a08365945712302ed4`; each has been visually inspected and its dimensions/hash recorded in [the reference register](design-reference/README.md). Reference-image intake is complete. Standalone transparent brand artwork remains absent. Existing application screenshots are implementation evidence, never replacement references.

Baseline inspected: PR head `c512206624dde4e5574850f52233951c0fd7d47b`, retained separately in [canonical-ui](../tests/evidence/canonical-ui/). Fresh private-pilot screenshots were visually inspected against runtime commit `1fd18cd4c15b2272718c527629defcd21f578885` after integrated repairs. The comparisons below apply to this fresh set. Screenshots use deterministic synthetic memory data and local development identity; neither their answers nor their graph establishes live-provider quality. The complete browser run retained 46 standard, 2 pilot, 4 canonical, and 6 intelligence checks (58 total); screenshots and passing checks do not certify exact visual fidelity.

## Desktop/mobile comparison

| State | Visually verified structure | Material differences / acceptance still open |
| --- | --- | --- |
| Home desktop | Centered navigation; central greeting, capture pill, four understated actions; three compact text-first recent cards; obsidian palette; no photos/sidebar/dashboard. | The large metallic M and header M are absent; text wordmark occupies the hero instead. Greeting has no owner name because the current session exposes no supported display name; do not hard-code “Nick.” Ribbons, input rim and glass illumination are markedly dimmer/flatter than A; active navigation is an underline rather than A's pill. Full brand and surface fidelity do not pass. |
| Home mobile | Prominent circular Speak control between Capture and Write; Add File remains secondary; capture and recall fields available; bottom navigation. | A shows a compact metallic mark, a question-led opening, and voice-first composition. The fresh capture repeats the desktop wordmark and greeting, placing the central text field ahead of voice. This is a material hierarchy difference requiring canonical comparison, not an invented alternative layout. Header/hero artwork and silver atmosphere remain missing/dim. |
| Remember ready desktop | Large centered editorial question, support copy, elegant pill, three clearly generic suggestions; calm and node-free. No permanently reserved evidence column. | B's distinctive editorial typography/proportions are not an exact match: implementation uses the required Sora rather than adding a third font. Ribbons and rim illumination are subtler. An empty session correctly has no fabricated Recent Conversations. Header metallic identity remains absent. |
| Remember ready mobile | Question wraps readably; suggestions stack; no graph or reserved panel; bottom navigation. | B supplies no separate mobile reference; this is a derived responsive state, not a claim of pixel agreement. Exact brand/surface fidelity remains open. Full-page captures do not establish keyboard/viewport behavior. |
| Remember active desktop | Oversized opening gives way to readable question, cited answer, uncertainty, follow-up and session history; contextual Sources / Timeline / Related panel; original-source action and Explore handoff. | Active layout is a supported derived state, not a reproduction of B's illustrative historical answer. Evidence remains denser/more textual than B's compact cards. Fixture disclaimers are honest test-mode boundaries. Answer quality is outside screenshot acceptance. |
| Remember active mobile | Readable single column, wrapped answer, follow-up and collapsible sources; retained viewport source-sheet screenshot leaves navigation available. | No independently approved mobile active reference. Long-page screenshots alone cannot certify touch, keyboard or source-sheet scrolling; retain browser receipts separately. Source-sheet metadata must remain readable without dominating the answer. |
| Explore universe desktop | Left editorial introduction, dominant real canvas area, right Your World panel, floating controls, restrained luminous nodes/edge; no rigid circular diagram. | The fresh capture has three real synthetic-source nodes and one persisted suggested edge. This correctly stays sparse; it cannot demonstrate C's rich organic multicolor cluster composition. C's atmospheric silver ribbons and dimensional luminous fabric are not visibly reproduced at this sparse density. Glass/pill illumination is flatter. Richness must come from supported data, never invented nodes/edges. |
| Explore focused desktop | Focus remains in the same universe; selected cluster and right panel are coherent; controls retained. | Three-node focus changes framing but does not establish organic expansion across several clusters. Fine depth and camera behavior require interaction evidence, not a static screenshot. |
| Explore universe/focused mobile | Graph, editorial introduction, contextual summary and floating controls adapt to a stacked page; bottom navigation retained. | C has no approved mobile counterpart. Large graph area and panel below it require real touch/device assessment. Sparse single-kind data cannot verify the approved violet/teal/blue/amber cluster differentiation. Do not assert mobile fidelity from software WebGL. |
| Memory detail desktop/mobile | Original capture precedes interpretations; source/time and processing provenance are distinct; transient dialog preserves the no-permanent-sidebar rule. | This is a derived state without its own approved screenshot. Scroll/focus, review/deletion and mobile safe-area behavior require regression checks in addition to screenshots. |

## Fresh evidence and regression comparison

| State | Desktop evidence | Mobile evidence |
| --- | --- | --- |
| Home | [Home](../tests/evidence/private-pilot/desktop-home.png) | [Home](../tests/evidence/private-pilot/mobile-home.png) |
| Remember ready | [Ready](../tests/evidence/private-pilot/desktop-remember-ready.png) | [Ready](../tests/evidence/private-pilot/mobile-remember-ready.png) |
| Remember active | [Answer and contextual sources](../tests/evidence/private-pilot/desktop-remember-active.png) | [Answer](../tests/evidence/private-pilot/mobile-remember-active.png), [source-sheet viewport](../tests/evidence/private-pilot/mobile-sources-sheet.png) |
| Explore universe | [Universe](../tests/evidence/private-pilot/desktop-explore-universe.png) | [Universe](../tests/evidence/private-pilot/mobile-explore-universe.png) |
| Explore focused | [Focused](../tests/evidence/private-pilot/desktop-explore-focused.png) | [Focused](../tests/evidence/private-pilot/mobile-explore-focused.png) |
| Memory detail | [Original](../tests/evidence/private-pilot/desktop-memory-detail.png) | [Original](../tests/evidence/private-pilot/mobile-memory-detail.png) |

No new material visual regression was observed in these 13 fresh images relative to the retained baseline. The multiline-capable Home field retains its pill geometry, leading capture icon and trailing submit control on desktop/mobile. The source-sheet viewport retains its rounded top, readable source tabs and bottom separation from mobile navigation. Explore universe/focus retain the same sparse organic scene, right contextual panel on desktop, stacked panel on mobile, and floating controls; changed graph orientation does not indicate invented relationships. All previously identified brand, atmosphere and mobile Home hierarchy differences remain open.

Browser execution receipts: [standard](../tests/evidence/private-pilot/browser-standard.txt), [pilot](../tests/evidence/private-pilot/browser-pilot.txt), [canonical](../tests/evidence/private-pilot/browser-canonical.txt), [intelligence](../tests/evidence/private-pilot/browser-intelligence.txt). These are engineering evidence for the captured runtime, not physical-device or live-model acceptance.

## Brand asset status and smallest required input

**Blocked:** the approved metallic M is absent in both global identity and Home's central hero. The current text-only identity is an explicitly incomplete boundary, not an approved substitute. No generated mark, approximate SVG or cropped reconstruction was introduced for acceptance.

The smallest input that unlocks faithful integration is an authorized original transparent metallic M plus the approved horizontal wordmark/lockup (SVG or sufficiently high-resolution transparent PNG); the three original approved reference images (Home desktop/mobile composition, Remember, final Explore) have now been received. Record supplied file hashes and retain them in `docs/design-reference/`. A standalone atmospheric ribbon asset is useful if part of the approved artwork; otherwise compare the existing procedural atmosphere directly against the original references. Source resolution and transparency should be preserved.

## Acceptance categories

- **Verified:** qualitative structure listed above; no photos, permanent sidebar, decorative Home/Remember graph, or inflated graph data in inspected screenshots.
- **Partially verified:** dark/silver styling, responsive composition, conversational hierarchy, contextual evidence and sparse Living Mind framing. Structural similarity is not visual sign-off.
- **Blocked:** exact metallic identity integration without standalone approved brand artwork; physical iPhone Safari/Desktop Chrome acceptance without actual devices; live answer quality without real-provider evidence.
- **Deferred:** final owner/product approval after original assets are integrated, differences are repaired, new screenshots are compared, and outstanding device/provider gates are explicitly accepted or closed. No merge or deployment is authorized by this record.

## Evidence integrity

Inspect viewport screenshots as well as full-page images: high-DPR full-page mobile images are not physical-device photos, and a fixed bottom bar may appear partway through a long capture. Emulated mobile Chromium, cloud browsers, and software-rendered WebGL do not certify iPhone Safari or physical touch performance. Still images cannot prove orbit, zoom, focus, context recovery, reduced-motion behavior, frame rate, memory stability or latency. Those claims require the separate execution receipts and private-pilot readiness checklist.
