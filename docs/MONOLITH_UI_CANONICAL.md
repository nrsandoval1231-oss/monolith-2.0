# Monolith — canonical UI

Follow [PRD §4](PRD.md#4-product-experience), D020 and D025 in the [decision record](DECISIONS.md). The first action is writing. Use the [Software Factory kit, revision 3](../brand/family-manifest.json) for the standing book, Jost wordmark, Inter text and both themes.

## Navigation and responsive behavior

Keep Home, Remember, Explore and Connections centered on desktop, identity left and compact account controls right. Use safe-area-aware bottom navigation with comfortable 44px targets on mobile. Put the editor before secondary actions in visual and keyboard order. Connections opens the existing Sources dialog. Show only supported sources and their real availability. Avoid a permanent sidebar. Keep export, processing settings and account controls secondary. Ensure the mobile keyboard leaves the active line and save status visible.

## Page and interaction states

**Home and note editor.** A single multiline editor is ready for text or paste in the first viewport. No title, folder, mode selection or setup step. Use subdued save feedback, a clear New note action and a compact Recents list with access to all notes. Tap a note to continue editing in place. Show a first-line preview and local date before an automatic or owner title exists. On narrow phones, place the date below the title so the title keeps the available width. Place supported secondary capture actions below the editor. Speak, Photo and Upload remain deferred under the text release. Show dismissible contextual recall after a natural writing pause, once a saved revision has relevant evidence. Preserve typing focus.

**Save and recovery.** Distinguish local-only work, saving, saved, retry needed and conflicting edits. Announce meaningful transitions accessibly without interrupting typing. Show Saved only when the current text is acknowledged. Keep the draft through failed or ambiguous saves. Retry the same operation exactly. Protect newer input, including work in other tabs. If local recovery is unavailable, warn promptly. Offer recovery on return and explicit resolution of competing revisions.

**Organization.** After saving, let people browse collections by person, project, topic and date. Show useful tags and related notes below the writing surface without moving focus or replacing text. Let the owner rename, dismiss, correct and undo suggestions. Show why notes are related, with a passage from each. Make pending processing, disabled processing and unavailable processing distinguishable. Leave the editor usable in every state.

**Remember.** One input for keywords or questions. Show matching notes with snippets and local dates; the whole result row opens the note. The visible search action uses a magnifier for keyword search. Open the matching passage in one action and preserve scroll and query on return. Keep keyword lookup available without a model. Label any fallback. A grounded answer links each supported claim to the exact source revision. Preserve uncertainty and distinguish no results from service failure. Keep follow-ups explicit and bounded. Session history is temporary. Invalidate stale results after a revision, correction or deletion. Pass actual note IDs into Explore.

**Explore.** Use the full available viewport. Follow the approved Explore mockup for layout and interaction and the pinned Software Factory kit for all branding. Use Ivory in light mode and Night in Sovereign. Keep search above the scene, modes below, and zoom and recenter within easy reach. Keep Home as the default route. A direct `/#explore` link opens Explore.

- Universe shows one textured, softly lit sphere per original note. Radius increases with full Unicode note length within practical limits. Use stable volumetric clusters, depth of field, subtle idle motion and a free orbit. Pause movement while reading and honor reduced motion. Keep sparse archives sparse.
- Render only persisted, eligible source pairs. Keep accepted pairs solid and exclusively suggested pairs dashed. Group passages by source and retain all evidence records. Unprocessed notes stay isolated. Omit decorative particles, galaxy imagery, invented activity and inferred links.
- Select a sphere to preview the passage, emphasize its neighbours and dim unrelated notes. Follow a connection from the card or reader. Selecting a search result travels to its source. Focus isolates the selected note and its neighbours. List provides keyboard access to the same sources and their evidence. Preserve handoff, backtracking, exact citations and fallback when WebGL is unavailable.
- Universe requests include up to 2,500 eligible passages, 2,500 additional original notes and 20,000 persisted relationships. Disclose Partial archive when a limit is exceeded. Keep ordinary graph API bounds and lazy-load rendering independently of writing and retrieval.

**Note detail and history.** Show the current owner text first. A citation opens the cited revision with the passage highlighted and a clear historical label if applicable. Make the original, time, provenance and earlier versions easy to inspect. Keep the dialog title and Close action visible during scrolling; show dates in the browser timezone while preserving original timestamps. Separate Edit note from Correct interpretation. Preserve explicit deletion, export, undo where supported and review history. Never show a deleted passage as current evidence.

## Visual acceptance

Check desktop and mobile writing, save interruption and recovery, note history, collections, Remember with and without sources, Explore overview and focus, and the accessible list. Verify visible focus, screen-reader names and status, contrast, keyboard order, reduced motion and narrow-screen layouts. Sparse accounts stay sparse. No invented examples in live UI, competing primary actions, analytics dashboard or decorative graph on Home or Remember.

Retain relevant screenshots and compare new work against the [approved identity](BRAND.md). Record anything that still needs owner visual review. Functional tests alone cannot certify fidelity.

## Integration decisions

Extend the existing authenticated capture, detail, recall, review, correction, deletion and export contracts. Keep the React/Vite, Cloudflare Worker and PostgreSQL boundaries, owner isolation, no-store responses, revision checks and deletion reconciliation. Explore stays a read-only bounded projection. Opening it must never trigger model calls or infer relationships. Provider quality, production access, deployment, backup retention and physical-device performance require separate verification.

## Visual review

Keep [previous references](design-reference/04/README.md) for historical comparison. Check the new vectors at icon and header sizes. Verify both themes and the mobile keyboard on a physical device before final visual sign-off.
