# Monolith — canonical UI

Follow [PRD §4](PRD.md#4-product-experience), D020 and D025 in the [decision record](DECISIONS.md). The first action is writing. Follow the [shared identity](BRAND.md) for the standing book, Jost wordmark, Inter text and both themes.

## Navigation and responsive behavior

Keep Home, Remember and Explore centered on desktop, identity left and compact account controls right. Use safe-area-aware bottom navigation with comfortable 44px targets on mobile. Put the editor before secondary actions in visual and keyboard order. Avoid a permanent sidebar. Keep export, processing settings and account controls secondary. Ensure the mobile keyboard leaves the active line and save status visible.

## Page and interaction states

**Home and note editor.** A single multiline editor is ready for text or paste in the first viewport. No title, folder, mode selection or setup step. Use subdued save feedback, a clear New note action and a compact Recents list with access to all notes. Tap a note to continue editing in place. Show a first-line preview and local date before an automatic or owner title exists. On narrow phones, place the date below the title so the title keeps the available width. Place supported secondary capture actions below the editor. Speak, Photo and Upload remain deferred under the text release. Show dismissible contextual recall after a natural writing pause, once a saved revision has relevant evidence. Preserve typing focus.

**Save and recovery.** Distinguish local-only work, saving, saved, retry needed and conflicting edits. Announce meaningful transitions accessibly without interrupting typing. Show Saved only when the current text is acknowledged. Keep the draft through failed or ambiguous saves. Retry the same operation exactly. Protect newer input, including work in other tabs. If local recovery is unavailable, warn promptly. Offer recovery on return and explicit resolution of competing revisions.

**Organization.** After saving, let people browse collections by person, project, topic and date. Show useful tags and related notes below the writing surface without moving focus or replacing text. Let the owner rename, dismiss, correct and undo suggestions. Show why notes are related, with a passage from each. Make pending processing, disabled processing and unavailable processing distinguishable. Leave the editor usable in every state.

**Remember.** One input for keywords or questions. Show matching notes with snippets and local dates; the whole result row opens the note. The visible search action uses a magnifier for keyword search. Open the matching passage in one action and preserve scroll and query on return. Keep keyword lookup available without a model. Label any fallback. A grounded answer links each supported claim to the exact source revision. Preserve uncertainty and distinguish no results from service failure. Keep follow-ups explicit and bounded. Session history is temporary. Invalidate stale results after a revision, correction or deletion. Pass actual note IDs into Explore.

**Explore.** The canonical Universe is a continuous real 3D note graph over a charcoal-to-ink canvas in both themes, with no galaxy image, decorative stars or invented connections. Render one matte Sage or Sand sphere per original note; radius monotonically follows its full Unicode text length, with practical minimum and maximum sizes. Group all validated passages by source and every eligible persisted relationship by its distinct source-note pair, retaining all evidence records; accepted pairs are solid and exclusively suggested pairs dashed. Use deterministic volumetric positions, free orbit above and below the graph, smooth zoom, pan, recenter, progressive labels and focus. Dim unrelated notes; preserve selected sources, exact citations, handoff and search. Keep sparse accounts sparse, unprocessed notes isolated, no time slider, no alternate modes, and one accessible list row per note. Universe requests include up to 2,500 eligible passages, 2,500 additional original notes and 20,000 persisted relationships, with explicit Partial archive disclosure if any limit is exceeded. The ordinary graph API retains its legacy bounds. Never infer relationships to fill space. Load the scene separately from writing and search.

**Note detail and history.** Show the current owner text first. A citation opens the cited revision with the passage highlighted and a clear historical label if applicable. Make the original, time, provenance and earlier versions easy to inspect. Keep the dialog title and Close action visible during scrolling; show dates in the browser timezone while preserving original timestamps. Separate Edit note from Correct interpretation. Preserve explicit deletion, export, undo where supported and review history. Never show a deleted passage as current evidence.

## Visual acceptance

Check desktop and mobile writing, save interruption and recovery, note history, collections, Remember with and without sources, Explore overview and focus, and the accessible list. Verify visible focus, screen-reader names and status, contrast, keyboard order, reduced motion and narrow-screen layouts. Sparse accounts stay sparse. No invented examples in live UI, competing primary actions, analytics dashboard or decorative graph on Home or Remember.

Retain relevant screenshots and compare new work against the [approved identity](BRAND.md). Record anything that still needs owner visual review. Functional tests alone cannot certify fidelity.

## Integration decisions

Extend the existing authenticated capture, detail, recall, review, correction, deletion and export contracts. Keep the React/Vite, Cloudflare Worker and PostgreSQL boundaries, owner isolation, no-store responses, revision checks and deletion reconciliation. Explore stays a read-only bounded projection. Opening it must never trigger model calls or infer relationships. Provider quality, production access, deployment, backup retention and physical-device performance require separate verification.

## Visual review

Keep [previous references](design-reference/04/README.md) for historical comparison. Check the new vectors at icon and header sizes. Verify both themes and the mobile keyboard on a physical device before final visual sign-off.
