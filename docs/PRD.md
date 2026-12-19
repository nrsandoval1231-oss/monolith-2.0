# Monolith — Canonical Product Requirements

**Version 0.4 · December 18, 2026 · Owner-approved product direction**

**Your world. Connected.**

## 1. Vision

**Write it once. Find it again, even when you barely remember it.**

Monolith is a private note-taking app that organizes itself. Open it, start typing and put it away. Your words are saved. Monolith gives the note a useful title, files it under the people and subjects it concerns, and connects it to relevant earlier notes. Later, a few remembered words or an ordinary question bring you back to the right passage.

Three promises guide the product.

- **Capture effortlessly.** Writing is enough. No filing step, mandatory title or manual trigger for organization.
- **Organize automatically.** One note can belong to several useful collections. You can change any suggestion.
- **Recall easily.** Find a note by its words, its context or a vague clue. Open the source in one step.

The long-term ambition is a personal memory that helps you think with everything you have learned. Earn that trust through reliable everyday notes first.

This PRD describes the target. See the [handoff](HANDOFF_LOCAL_BUILDER.md) and [pilot readiness record](MONOLITH_PRIVATE_PILOT_READINESS.md) for verified behavior and remaining gates. Approval of the product direction grants no permission to deploy, start the pilot, import private data or spend money.

## 2. Problem

During a call, the useful detail might be a person's name, a number, a change of date or a half-formed question. Filing the note interrupts the conversation. Six months later the owner may remember only “that job where the utility was late.” A folder hierarchy and an exact title are poor prerequisites for finding it.

The product succeeds when the owner can jot down an untidy fragment, walk away and recover the right detail later without first building a filing system.

## 3. Target users and wedge

Start with one consenting owner moving between calls, site visits, ideas and ordinary life. A three-word reminder and a page of meeting notes deserve the same simple entry point.

| What to carry forward | How it should feel in Monolith |
| --- | --- |
| Recall · editable notes, automatic collections and source-backed questions | Reopen the note, keep writing, or browse by person, project, topic or date. |
| Recall 2.0 · one quick input, useful titles, restrained tags and portable Markdown | Paste rough text once. Keep the words exactly as written and take them with you. |
| Monolith · durable storage, grounded recall, reviewed connections and 3D Explore | Find the note, see why another one is related and inspect both sources. |

Keep the current Monolith repository and [architecture](ARCHITECTURE.md). Use the earlier projects as design references only. Do not merge their branches, migrate their vaults, require an external editor or add a parallel memory store.

## 4. Product experience

Use **Monolith** as the visible name and the sole approved [04 Sage & Clay identity](BRAND.md). Retain Home, Remember and Explore. The everyday actions are writing, reopening and finding notes. Details belong in the [UI guide](MONOLITH_UI_CANONICAL.md).

### Home · Open and write

Put an editable text area in the first viewport on phone and desktop. A tap on the phone or typing on desktop should be enough to begin. Keep setup and AI settings out of the writing path. Show a compact list of recently edited notes and an obvious way to start another one or reach the full library.

Protect unsaved text immediately on the device where storage is available. Autosave after a brief pause and checkpoint on an explicit transition such as Done or New note. Do not depend on a final network request when the app closes. Acknowledge server persistence only for the exact revision saved. Show pending local work and offer recovery if the app closes before confirmation.

Reopen a note in place. Continue writing without creating duplicate notes. Keep the first saved version, earlier revisions and owner corrections available in history. A deliberate new note remains separate even if its words match an existing note.

### Organization · No filing required

Save first. Make the current text searchable immediately after the server acknowledges it. A first-line title and date give every note a useful place in Recents while interpretation is pending or disabled.

With processing enabled and authorized, organize in the background. Suggest a concise title, a few useful tags and relevant connections. Group by people, projects, topics and dates. A note can appear in multiple views without copies. Let the owner rename, dismiss, correct or undo suggestions without a mandatory review queue. Preserve explicit owner choices after edits and reprocessing.

### Remember · Find the passage

One field accepts a name, phrase, date or question. Show matching notes with dates and snippets. For a question, add a concise answer with citations when the evidence supports one. A tap opens the relevant passage and its revision. Follow-up questions may use explicit conversation context.

A phrase match should still work when AI is unavailable. Distinguish unavailable, pending and deliberately disabled processing. If semantic recall fails, label any fallback and preserve the question. Explain conflicting evidence or say which detail the notes do not establish.

### Explore · Follow a connection

Show related notes in the editor first. Each suggestion explains the connection and opens both passages. Keep the existing 3D constellation and an equivalent accessible list for deeper exploration. A person can do all everyday work without opening the graph. Spatial proximity never establishes a fact.

## 5. MVP scope (P0)

The first usable release is a private single-owner **text notebook**. These requirements describe the intended release. D012 and D016 still govern the alpha.

1. Authenticated owner-only access, private by default.
2. Type or paste text, autosave, recover interrupted work, start a new note and reopen an existing one without setup or a model call.
3. Stable note identity, immutable original, versioned edits, capture and save timestamps, provenance, operation IDs and conflict-safe retries.
4. Automatic titles, tags and collections after consent, with accurate processing status, bounded retries and owner overrides. Distinguish waiting, scheduled retry, required intervention and terminal failure. Keep uncertain names, dates and technical values faithful to the source.
5. Recent notes, browsable collections and fast keyword search over current text. Add semantic retrieval when available. Respect time, permission and deletion boundaries.
6. Natural-language questions with grounded answers, source passages, date context and appropriate uncertainty.
7. Evidence-backed relationships with confidence, explanation, confirm, reject and undo. Changes of ID or processing order cannot reverse a directional link.
8. Edit notes, review and correct interpretations separately, delete notes and derivatives, and export readable Markdown alongside the existing machine-readable export. No silent merging of duplicates.
9. Clear privacy controls, consent for external processing, least privilege, encryption in transit and at rest, content-free operational logs, documented retention and tested recovery.
10. Accessible mobile and desktop writing, browsing, recall and source inspection, including keyboard, screen reader and non-3D paths.

See, Speak, attachments and explicit duplicate merging remain follow-on capabilities. The text release can be complete without them. Existing functionality and evidence must remain intact. Before releasing media capture, verify secure uploads and recovery of the original separately from transcription or image interpretation. Any later duplicate merge must preserve both sources and their provenance.

## 6. User journeys

### The acceptance story · “What happened with that delayed utility job?”

Use fictional data. Save each line as an untitled note without selecting a folder, project or tag.

| When | What the owner types |
| --- | --- |
| March 3 | “Riverside call with Jo. Utility service slipped. May need 5–10 MW of temporary power by June. No commitment.” |
| March 18 | “Riverside update. Jo says utility service is now expected in August. Temporary power is still an option.” |
| April 2 | “Jo at the neighborhood garden wants five volunteers for Saturday.” |

1. Close and reopen the app. Find all three notes in Recents. Reopen the March 18 note and change August to September. Verify one updated note, its unchanged first version and its earlier date in history.
2. Search for “Riverside” with processing unavailable. Find both project notes with the latest text. Restore processing and verify the automatic project collection and suggested connection. A shared first name alone cannot establish identity or bring the garden note into the project.
3. Ask “What happened with that delayed utility job?” Recover both relevant notes. The answer should distinguish the expected September service date from the tentative 5–10 MW need. Each citation opens the supporting passage. The superseded August estimate can appear only as history.
4. Ask “How much did we commit to?” The notes establish no commitment. Never turn a proposed range into an order.
5. Reject the relationship and verify that it disappears from active suggestions in the note, Remember and Explore. Both notes should still be searchable on their own. Undo it. Delete the March 18 note. Repeat the question. Neither September nor August may survive as an active sourced answer.

### Everyday control

- **Keep going.** Type during an in-flight save, interrupt connectivity and reopen. Recover the newer text without duplicating the note or losing a different tab's draft.
- **Take it with you.** Export notes with readable filenames, dates, stable references and working relative links. Open the Markdown without Monolith. The structured export retains history and provenance.
- **Forget.** Remove active text, revisions and derived records according to the lifecycle policy. Retain only documented operational records. Explain remaining backup retention accurately.

## 7. Core data contracts

| Record | Required meaning |
| --- | --- |
| Owner and note | Owner-scoped stable ID, immutable original capture and time, current owner-authored revision, optional owner title and timestamps |
| Draft and write | Recoverable device draft, note or pending creation ID, base revision, ordered local edits, retry key for one immutable operation and last acknowledged version |
| Revision | Append-only owner-authored text, parent or expected version and save time. Restoring an older version creates a new revision of the same active note. |
| Interpretation and correction | Derived title, tags, entity candidates, claims, source revision, exact evidence span and model version. Keep owner feedback distinct from changes to the note itself. |
| Connection | Both endpoint revisions and supporting passages, rationale, direction if meaningful, confidence and review state |
| Processing and lifecycle | Versioned embeddings, job generation and status, attempts, retry eligibility, content-free audit events, tombstones, export references and any later artifact metadata |

These are logical requirements. Extend existing contracts where possible. An existing capture opens as one note with its original intact. Preserve existing interpretation corrections and their history. Never reinterpret them silently as owner edits to the original. The [current lifecycle documentation](DATA_LIFECYCLE.md) describes today's implementation. Update it with the implementing changes.

## 8. Intelligence contract

- **Write independently of AI.** Protect the local draft, persist the note and make its latest text findable before model work. Coalesce rapid edits. Never call the provider per keystroke. Only process eligible revisions under explicit consent and existing budgets.
- **Keep edits authoritative.** A newer revision immediately makes stale claims, snippets, embeddings and links ineligible for current answers. A late job cannot republish stale or deleted text. History stays inspectable until deletion.
- **Organize conservatively.** Separate quoted evidence, uncertain interpretations and owner decisions. Never infer an identity from a name alone. A title or summary cannot replace the original. Each connection must explain why it matters.
- **Retrieve honestly.** Distinguish no matches, an unavailable service, an unanswered question and evidence supporting uncertainty. Keep reported quantities, units, qualifiers and attribution intact. Do not silently change how a question is submitted.
- **Remain portable.** Preserve existing export and deletion guarantees. Use deterministic writes and stable links. Respect explicit edits and overrides when retrying or rebuilding derived data.

## 9. Success criteria / acceptance

**Can I jot something down now and find the right passage months later without remembering what I called it?**

- On desktop and phone, start typing from Home without a title, settings visit, AI connection or filing choice. Verify draft recovery after reload and loss of network. If device storage fails, show the risk immediately and offer a way to preserve the text before leaving.
- Prove that retries create one note, equal text in two deliberate new notes creates two, and an older response or another tab cannot erase a newer draft. Surface competing edits for resolution. No blank notes or silent overwrites. A deleted note must never reappear when an offline draft reconnects.
- Demonstrate the Section 6 story through the application. Test text-only retrieval independently of AI. Score a missing required source as a miss even if the system honestly abstains. Also test when evidence really is insufficient.
- Demonstrate that a note appears in multiple collections without duplication, an owner-edited title survives reprocessing and an unrelated name stays separate. Confirm that only links involving the selected note appear in its review controls.
- Correct an interpretation and verify that recall changes while the owner text stays intact. Verify revision-specific citations. Check deletion across drafts, revisions, derivatives, vectors, graph, exports and stale retries. Rehearse a populated restore that preserves a surviving note and excludes a later-deleted one. Preserve owner isolation.
- Check keyboard and screen-reader operation, narrow screens, reduced motion and the list alternative to Explore. Preserve interaction and source context on return from a result.
- Separate execution, source coverage, human accuracy and connection usefulness in evaluation results. Account for every question exactly once.

**100-capture owner pilot.** Start only after the applicable [readiness checks](MONOLITH_PRIVATE_PILOT_READINESS.md) and owner sign-off. Use real notes over time. Keep the pilot material private. Measure time to start writing, save reliability, time until searchable, re-finding success from vague clues, manual filing effort, correction burden, grounded answer accuracy, citation validity, connection usefulness, latency, cost and trust. Include unseen questions and changes of mind. Each week, record a specific useful rediscovery or a reason a connection failed. Set numerical launch thresholds after the owner baseline. Synthetic tests do not certify daily use.

## 10. Non-goals

No compulsory taxonomy, mandatory review queue, graph-first navigation or external editor dependency. Defer broad connectors, proactive resurfacing, personal profiling, autonomous agents, a team workspace, CRM, task management and cross-product actions. Keep existing optional ingestion off until specifically approved. Avoid a new database, sync platform or retrieval engine without a demonstrated need.

## 11. Roadmap

| Order | Deliverable | Exit evidence |
| --- | --- | --- |
| 001 · Write and find | Open-to-type Home, durable autosave, revision history, Recents and keyword search. Preserve the existing capture, review, recall, export and deletion paths. | The owner can write, close, reopen, revise and find the latest note with AI disabled. Prove recovery, concurrency and stale-data exclusion. |
| 002 · Organize | Background titles, tags, automatic collections, editable suggestions, linked notes and readable Markdown export. | The Riverside notes organize themselves. Owner overrides survive reprocessing. Both related passages open and exported links resolve. |
| 003 · Remember | Strengthen vague-question retrieval, uncertainty, source inspection and follow-ups. Complete the shared warm ivory experience including optional 3D Explore. | Section 6 passes end to end. Include unrelated notes, changed dates, a rejected link and a missing answer. |
| 004 · Certify and learn | Verify the deployed release, owner controls, model terms, backup and restore, and physical iPhone experience. Run the approved 100-note pilot. | Record actual results and decide what saves the owner the most work. |
| Later · Expand selectively | Speak, See, file import, duplicate merging, individually approved sources and eventually broader personal understanding. | Add one capability at a time with evidence, retention controls and demonstrated user value. |

Fix defects on the path being changed. Avoid a separate infrastructure rewrite. Preserve existing work throughout. [D020](DECISIONS.md) records the scope decision.

## 12. Risks and mitigations

The most damaging failures are lost writing, hidden changes to the owner's words, misleading retrieval and unwanted disclosure. Prioritize local recovery, revision checks, accurate save states, owner consent and verifiable sources. Test across interrupted sessions and concurrent tabs. Preserve spend caps and distinguish temporary quota exhaustion from a lasting stop.

## 13. Open decisions

Validate how long device drafts should remain recoverable, which automatic groupings save time, and what latency and quality targets the owner will accept. Before media or proactive features, decide storage, provider terms, retention, permission and cost. Keep the [decision record](DECISIONS.md) authoritative for architectural and operating choices.
