# Monolith — canonical UI

**Current direction · December 18, 2026.** Follow [PRD §4](PRD.md#4-product-experience) and [D020](DECISIONS.md). Use **Monolith** without a version number and one warm ivory visual treatment across Home, Remember and 3D Explore. See, Speak and Write are the primary capture modes. Keep **Your world. Connected.** as the tagline.

The November 8 references below record the prior dark design and its implementation. Retain the interaction, accessibility, evidence and performance requirements. The old palette, versioned lockup, capture labels and screenshot comparisons are historical wherever they conflict with the current direction. Evaluate future visual changes against the owner-approved warm ivory design.

## November reference register

- A — Home: locked desktop/mobile composition with metallic M, personal greeting, central capture field, Speak / Write / Capture / Add File, minimal recent text memories, silver ribbons; mobile voice emphasis.
- B — Remember: locked node-free editorial question, elegant input, contextual prompts and conversations, restrained ribbons. Empty state does not permanently reserve a source panel; the reference's response panel applies when real evidence is present.
- C — Explore: locked final organic neural constellation, left editorial introduction, central 3D universe, contextual glass panel, floating camera controls.
- Six-screen composite: explicitly rejected. Existing regression screenshots are evidence of earlier behavior, never design authority.

The original three approved JPEG references are now retained, individually identified and hashed in [the reference register](design-reference/README.md), supplied by the owner in commit `fd29595a28697351837254a08365945712302ed4`. The earlier reference-binary gate is closed. The owner subsequently supplied a 951 × 356 brand-sheet PNG screenshot in commit `a86a82f6892c42c8ffbeef1fc9e18981d8105499`, registered with its hash in the same reference register. It confirms the metallic M variations, lockups, palette and Sora/Inter typography. The owner then supplied 12 standalone vector logos in commit `69535599214d17b9cad9d9f083e272eec2ab4df0`. Exact supplied metallic M, Monolith 2.0 horizontal lockup and primary icon are now integrated; originals, transparent PNG renders and hashes are retained in the reference register. The standalone-brand-file gate is closed. Full composition/surface fidelity and product approval remain separate; no artwork was reconstructed from screenshots.

## November tokens and component rules

Obsidian #050607, Charcoal #121418, Graphite #1F2328, Slate #3A4048, Steel #8A8F98, Silver #E5E7EB. Restrained violet, teal, blue and amber distinguish Explore kinds. Sora headings and identity, Inter body/controls, self-hosted font packages. Editorial headline proportions use Sora without introducing a third typeface.

Deep backgrounds, thin translucent borders, subtle glass, soft silver illumination, controlled shadows and generous whitespace. Ribbons are abstract atmosphere, never memory relationships. Motion yields to reduced-motion settings. Native controls retain visible focus and meaningful labels. Input survives errors; unsupported capture modes show an honest unavailable state.

## Navigation and responsive behavior

Home | Remember | Explore: centered desktop destinations, identity left, compact account/memory controls right. Mobile safe-area-aware bottom navigation and comfortable 44px controls. No permanent sidebar. Source detail is a transient dialog accessible from all three pages. Export and account controls stay secondary.

## Page and interaction states

**Home:** greeting without inventing the owner's name; central draft-backed capture; four understated capture actions; up to three real recent originals. Desktop places the input before actions; mobile places Capture / Speak / Write before the retained input, with matching DOM/keyboard order and one central brand. Focus exposes four scrollable original lines; Save stays top-anchored through focus and retry. Write opens multiline durable composer. Pending ambiguous writes retain immutable retry payload and key. Audio, image and files are unavailable until actual ingestion exists. No dashboard cards, scores or photography.

**Remember:** calm node-free ready state with at most three clearly generic prompts unless grounded suggestions exist. Active question transitions to readable cited answer and follow-up input. Sources, timeline and related evidence are progressive/collapsible; no empty-state reserved panel. History is session-only, never advertised as durable. Existing recall API remains authoritative; context is explicit and bounded, never fabricated assistant memory. Revision changes invalidate source-bearing state. Explore handoff contains actual memory IDs.

**Explore:** real React Three Fiber / Three.js scene with deterministic organic positions; fine connections only for persisted supported relationships. People use restrained violet, Projects warm amber, factual ideas teal and events blue; kind color and proximity denote layout/grouping, not proof. Native batched curve geometry reuses validated edges and distinguishes suggested dashes from accepted edges. Original captures without extraction remain originals with no invented semantic edges. Cluster counts describe the bounded projection, not unsupported global totals. Selection, focus, orbit, zoom, pan, recenter, search highlighting and accessible list are available. Focus stays within the same organic universe. Source detail shows original text before interpretations and review history. Suggestions remain labeled unconfirmed. Queries and GPU work are bounded; scene loads separately from capture.

**Memory detail:** immutable source first, timestamp/provenance, progressively disclosed processing/interpretation history, user correction, deliberate deletion and export access. Preserve source-versus-inference distinction and existing optimistic concurrency/idempotent lifecycle controls.

## Prohibited patterns

No photos, permanent sidebar, generic AI dashboard, analytics-first Home, decorative nodes on Home/Remember, fabricated memories/edges/counts/answers, competing primary actions, exposed agent orchestration, unbounded graph queries, duplicate memory engine or database, automatic merge/deploy/publish, or unapproved design reinterpretation.

## Visual acceptance

Retain desktop/mobile Home, Remember ready/active, Explore universe/focused cluster, memory detail and mobile Explore screenshots. Compare layout, spacing, brand, typography, color, hierarchy and responsive interaction with the individual references. Functional tests alone cannot certify visual fidelity. Standalone supplied vector artwork and all three original reference binaries are now available; asset availability alone does not certify visual fidelity. Sparse real accounts must remain sparse even when the reference depicts a rich universe.

## Integration decisions

Reuse the established authenticated capture, recall, detail, review, correction, deletion and export contracts. Add only a read-only bounded graph projection over the existing PostgreSQL engine; no model invocation or new relationship inference. Preserve owner isolation, no-store responses, latest correction/source validation and deletion reconciliation. Retain the existing React/Vite and Cloudflare Worker boundaries. Provider quality, production auth/deployment, backup retention and physical-device performance remain separate external verification gates.
