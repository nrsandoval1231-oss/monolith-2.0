# Monolith — canonical UI

**December 18, 2026 · Product direction.** Follow [PRD §4](PRD.md#4-product-experience) and [D020](DECISIONS.md). The first thing the owner can do is write. Keep **Monolith** as the visible name and **Your world. Connected.** as the tagline. Use the same warm ivory surfaces, legible text, restrained accents and generous spacing across Home, Remember, Explore and every note. Apply [04 Sage & Clay](BRAND.md) exclusively under D021. Omit the version number from the visible lockup.

## Navigation and responsive behavior

Keep Home, Remember and Explore centered on desktop, identity left and compact account controls right. Use safe-area-aware bottom navigation with comfortable 44px targets on mobile. Put the editor before secondary actions in visual and keyboard order. Avoid a permanent sidebar. Keep export, processing settings and account controls secondary. Ensure the mobile keyboard leaves the active line and save status visible.

## Page and interaction states

**Home and note editor.** A single multiline editor is ready for text or paste in the first viewport. No title, folder, mode selection or setup step. Use subdued save feedback, a clear New note action and a compact Recents list with access to all notes. Tap a note to continue editing in place. Show a first-line preview and date before an automatic or owner title exists. Keep Speak, Photo and Upload file in one quiet row below the writing area as supported. Show contextual recall only when grounded in relevant notes and never shift focus.

**Save and recovery.** Distinguish local-only work, saving, saved, retry needed and conflicting edits. Announce meaningful transitions accessibly without interrupting typing. Show Saved only when the current text is acknowledged. Keep the draft through failed or ambiguous saves. Retry the same operation exactly. Protect newer input, including work in other tabs. If local recovery is unavailable, warn promptly. Offer recovery on return and explicit resolution of competing revisions.

**Organization.** After saving, let people browse collections by person, project, topic and date. Show useful tags and related notes below the writing surface without moving focus or replacing text. Let the owner rename, dismiss, correct and undo suggestions. Show why notes are related, with a passage from each. Make pending processing, disabled processing and unavailable processing distinguishable. Leave the editor usable in every state.

**Remember.** One input for keywords or questions. Show matching notes with snippets and dates. Open the matching passage in one action and preserve scroll and query on return. Keep keyword lookup available without a model. Label any fallback. A grounded answer links each supported claim to the exact source revision. Preserve uncertainty and distinguish no results from service failure. Keep follow-ups explicit and bounded. Session history is temporary. Invalidate stale results after a revision, correction or deletion. Pass actual note IDs into Explore.

**Explore.** Keep the existing React Three Fiber / Three.js scene with deterministic organic positions on the same warm ivory background. Use one continuous Universe from overhead to oblique views. Use matte sage and stone nodes with fine connections, sparse labels and clay for selection. Dim unrelated nodes on selection. Omit time sliders and view switches. Color and proximity describe layout only. Draw batched curves exclusively for supported persisted relationships. Distinguish suggested dashes from accepted edges with text equivalents. Keep unprocessed notes free of invented relationships. Counts reflect the bounded projection. Retain selection, focus, orbit, zoom, pan, recenter, search highlighting and an equivalent accessible list. Bound queries and GPU work. Load the scene separately so it never delays writing or search.

**Note detail and history.** Show the current owner text first. A citation opens the cited revision with the passage highlighted and a clear historical label if applicable. Make the original, time, provenance and earlier versions easy to inspect. Separate Edit note from Correct interpretation. Preserve explicit deletion, export, undo where supported and review history. Never show a deleted passage as current evidence.

## Visual acceptance

Check desktop and mobile writing, save interruption and recovery, note history, collections, Remember with and without sources, Explore overview and focus, and the accessible list. Verify visible focus, screen-reader names and status, contrast, keyboard order, reduced motion and narrow-screen layouts. Sparse accounts stay sparse. No invented examples in live UI, competing primary actions, analytics dashboard or decorative graph on Home or Remember.

Retain relevant screenshots and compare new work against the [approved identity](BRAND.md). Record anything that still needs owner visual review. Functional tests alone cannot certify fidelity.

## Integration decisions

Extend the existing authenticated capture, detail, recall, review, correction, deletion and export contracts. Keep the React/Vite, Cloudflare Worker and PostgreSQL boundaries, owner isolation, no-store responses, revision checks and deletion reconciliation. Explore stays a read-only bounded projection. Opening it must never trigger model calls or infer relationships. Provider quality, production access, deployment, backup retention and physical-device performance require separate verification.

---

**Historical material only.** The November register below records the previous implementation and asset provenance. The original palette, versioned lockup, capture labels, button order and screenshot comparisons are superseded wherever they conflict with the direction above.

## November reference register

- A — Home: locked desktop/mobile composition with metallic M, personal greeting, central capture field, Speak / Write / Capture / Add File, minimal recent text memories, silver ribbons; mobile voice emphasis.
- B — Remember: locked node-free editorial question, elegant input, contextual prompts and conversations, restrained ribbons. Empty state does not permanently reserve a source panel; the reference's response panel applies when real evidence is present.
- C — Explore: locked final organic neural constellation, left editorial introduction, central 3D universe, contextual glass panel, floating camera controls.
- Six-screen composite: explicitly rejected. Existing regression screenshots are evidence of earlier behavior, never design authority.

The original three approved JPEG references are now retained, individually identified and hashed in [the reference register](design-reference/README.md), supplied by the owner in commit `fd29595a28697351837254a08365945712302ed4`. The earlier reference-binary gate is closed. The owner subsequently supplied a 951 × 356 brand-sheet PNG screenshot in commit `a86a82f6892c42c8ffbeef1fc9e18981d8105499`, registered with its hash in the same reference register. It confirms the metallic M variations, lockups, palette and Sora/Inter typography. The owner then supplied 12 standalone vector logos in commit `69535599214d17b9cad9d9f083e272eec2ab4df0`. Exact supplied metallic M, Monolith 2.0 horizontal lockup and primary icon are now integrated; originals, transparent PNG renders and hashes are retained in the reference register. The standalone-brand-file gate is closed. Full composition/surface fidelity and product approval remain separate; no artwork was reconstructed from screenshots.

## November tokens and component rules

Obsidian #050607, Charcoal #121418, Graphite #1F2328, Slate #3A4048, Steel #8A8F98, Silver #E5E7EB. Restrained violet, teal, blue and amber distinguish Explore kinds. Sora headings and identity, Inter body/controls, self-hosted font packages. Editorial headline proportions use Sora without introducing a third typeface.

Deep backgrounds, thin translucent borders, subtle glass, soft silver illumination, controlled shadows and generous whitespace. Ribbons are abstract atmosphere, never memory relationships. Motion yields to reduced-motion settings. Native controls retain visible focus and meaningful labels. Input survives errors; unsupported capture modes show an honest unavailable state.
