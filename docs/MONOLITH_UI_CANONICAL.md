# Monolith — canonical UI

Follow [PRD §4](PRD.md#4-product-experience), D020 and D021 in the [decision record](DECISIONS.md). The first action is writing. [Monolith 04 Sage & Clay](BRAND.md) is the sole visual identity. Use its standing-book mark, spaced lowercase wordmark, Chalk canvas, Ink text, Playfair Display headings and Inter controls. Reserve the tagline for brand moments and use **Monolith** in prose.

## Navigation and responsive behavior

Keep Home, Remember and Explore centered on desktop, identity left and compact account controls right. Use safe-area-aware bottom navigation with comfortable 44px targets on mobile. Put the editor before secondary actions in visual and keyboard order. Avoid a permanent sidebar. Keep export, processing settings and account controls secondary. Ensure the mobile keyboard leaves the active line and save status visible.

## Page and interaction states

**Home and note editor.** A single multiline editor is ready for text or paste in the first viewport. No title, folder, mode selection or setup step. Use subdued save feedback, a clear New note action and a compact Recents list with access to all notes. Tap a note to continue editing in place. Show a first-line preview and date before an automatic or owner title exists. Place supported secondary capture actions below the editor. Speak, Photo and Upload remain deferred under the text release. Show dismissible contextual recall after a natural writing pause, once a saved revision has relevant evidence. Preserve typing focus.

**Save and recovery.** Distinguish local-only work, saving, saved, retry needed and conflicting edits. Announce meaningful transitions accessibly without interrupting typing. Show Saved only when the current text is acknowledged. Keep the draft through failed or ambiguous saves. Retry the same operation exactly. Protect newer input, including work in other tabs. If local recovery is unavailable, warn promptly. Offer recovery on return and explicit resolution of competing revisions.

**Organization.** After saving, let people browse collections by person, project, topic and date. Show useful tags and related notes below the writing surface without moving focus or replacing text. Let the owner rename, dismiss, correct and undo suggestions. Show why notes are related, with a passage from each. Make pending processing, disabled processing and unavailable processing distinguishable. Leave the editor usable in every state.

**Remember.** One input for keywords or questions. Show matching notes with snippets and dates. Open the matching passage in one action and preserve scroll and query on return. Keep keyword lookup available without a model. Label any fallback. A grounded answer links each supported claim to the exact source revision. Preserve uncertainty and distinguish no results from service failure. Keep follow-ups explicit and bounded. Session history is temporary. Invalidate stale results after a revision, correction or deletion. Pass actual note IDs into Explore.

**Explore.** Keep the existing React Three Fiber / Three.js scene with deterministic organic positions on the same Chalk canvas. Open one continuous Universe overhead and allow smooth rotation to oblique views, with zoom and progressive labels. Use matte Sage and Stone nodes, fine connections and Clay for selection. Dim unrelated nodes and expose the selected node’s sources. Omit time sliders and separate Map or Universe modes. Color and proximity describe layout only. Draw batched curves exclusively for supported persisted relationships. Distinguish suggested dashes from accepted edges with text equivalents. Keep unprocessed notes free of invented relationships. Counts reflect the bounded projection. Retain selection, focus, orbit, zoom, pan, recenter, search highlighting and an equivalent accessible list. Bound queries and GPU work. Load the scene separately so it never delays writing or search.

**Note detail and history.** Show the current owner text first. A citation opens the cited revision with the passage highlighted and a clear historical label if applicable. Make the original, time, provenance and earlier versions easy to inspect. Separate Edit note from Correct interpretation. Preserve explicit deletion, export, undo where supported and review history. Never show a deleted passage as current evidence.

## Visual acceptance

Check desktop and mobile writing, save interruption and recovery, note history, collections, Remember with and without sources, Explore overview and focus, and the accessible list. Verify visible focus, screen-reader names and status, contrast, keyboard order, reduced motion and narrow-screen layouts. Sparse accounts stay sparse. No invented examples in live UI, competing primary actions, analytics dashboard or decorative graph on Home or Remember.

Retain relevant screenshots and compare new work against the [approved identity](BRAND.md). Record anything that still needs owner visual review. Functional tests alone cannot certify fidelity.

## Integration decisions

Extend the existing authenticated capture, detail, recall, review, correction, deletion and export contracts. Keep the React/Vite, Cloudflare Worker and PostgreSQL boundaries, owner isolation, no-store responses, revision checks and deletion reconciliation. Explore stays a read-only bounded projection. Opening it must never trigger model calls or infer relationships. Provider quality, production access, deployment, backup retention and physical-device performance require separate verification.

## Approved assets and visual sign-off

The [brand specification](BRAND.md) defines the target. The [eight approved references](design-reference/04/README.md) include the 04 board. Production standing-book vectors and original outlined artwork remain outstanding. The wordmark uses Inter Medium as an approximation until the original artwork is supplied. Obtain approved, inspectable source assets before certifying the lockup, monochrome variant, Sage tile and favicon. Check those variants at their actual display sizes.

Keep the earlier images, supplied SVGs and their hashes in the [historical reference register](design-reference/README.md). The checked-in runtime still contains earlier brand assets. This documentation update makes the target explicit and leaves runtime restyling for authorized implementation. Compare implemented changes against the approved 04 board on desktop and a physical phone before claiming visual fidelity.
