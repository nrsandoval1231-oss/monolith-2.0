# Monolith — Canonical Product Requirements

**Version 0.4 · Memory engine amendment D022 · December 18, 2026 · Owner-approved product direction**

**Your world. Connected.**

## 1. Vision

**Write it once. Find it again, even when you barely remember it.**

Monolith is a private note-taking app that organizes itself. Open it, start typing and put it away. Your words are saved. Monolith gives the note a useful title, files it under the people and subjects it concerns, and connects it to relevant earlier notes. Later, a few remembered words or an ordinary question bring you back to the right passage.

Three promises guide the product.

- **Capture effortlessly.** Writing is enough. No filing step, mandatory title or manual trigger for organization.
- **Organize automatically.** One note can belong to several useful collections. You can change any suggestion.
- **Recall easily.** Find a note by its words, its context or a vague clue. Open the source in one step.

The long-term ambition is a personal memory that helps you think with everything you have learned. Earn that trust through reliable everyday notes first.

This PRD describes the target. See [root STATE](../STATE.md) for current verified behavior and remaining gates. The [local builder handoff](HANDOFF_LOCAL_BUILDER.md) and [pilot readiness record](MONOLITH_PRIVATE_PILOT_READINESS.md) retain dated evidence. Approval of the product direction grants no permission to deploy, start the pilot, import private data or spend money.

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

Use **Monolith** as the visible name and the [Obelisk family identity](BRAND.md). Retain Home, Remember and Explore. The everyday actions are writing, reopening and finding notes. Details belong in the [UI guide](MONOLITH_UI_CANONICAL.md).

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

### 8.1 One memory engine across Home, Remember and Explore

Target architecture under [D022](DECISIONS.md). See [implemented architecture](ARCHITECTURE.md) for current limits. Capture should be effortless, organization automatic, recall trustworthy and discovery useful. Monolith must earn the right to interrupt.

1. **Capture.** Preserve §7 records. Commit owner text and make it keyword-searchable independently of inference. Rebuild derived data from retained sources and owner decisions. Never reconstruct the owner's words from summaries.
2. **Understand.** After consent and a saved revision, coalesce work through existing PostgreSQL leases. Extract attributable passages for people, organizations, projects, places, dates, equipment, quantities, units, decisions, constraints, commitments, preferences, lessons and unresolved questions. Preserve speaker, uncertainty and negation. “Could supply four” cannot become “ordered four.” Leave missing years unresolved.
3. **Organize.** Maintain one stable note across collections. Separate explicit statements, machine interpretations, cross-note hypotheses and owner decisions. Keep original language searchable alongside derived fields. Preserve corrections and overrides on rebuild.
4. **Connect.** Generate candidates for shared entity, shared project, semantic resemblance, temporal follow-up, dependency, supersession and analogy. Record type, direction, both revision-specific spans, rationale, confidence, provenance, review history and invalidation. Distinguish shared context, dependency, delegation, independent verification, complementary responsibilities, supporting evidence, contradiction, supersession and follow-up. Conceptual similarity may support discovery or a hypothesis. A shared name or high similarity can nominate a pair but cannot prove identity or causation. Present analogies as hypotheses. Require evidence for every hop. Preserve rejection and undo.
5. **Retrieve and rank.** Route exact, semantic, entity, temporal and bounded graph searches by intent within PostgreSQL/pgvector. Always retain a direct path to eligible owner passages. Compare the existing weighted scorer with reciprocal rank fusion and optional reranking. Test 100 candidates, 20 passages and five results as starting limits. Deduplicate by note while retaining evidence. Check owner, applicable consent, revision, deletion and feedback before use and again before display.
6. **Present and learn.** Remember answers multi-note questions with attributable passages. Show which claims are stated, which are inferred and which remain unknown. Return a supported partial answer when some parts lack evidence. Explore distinguishes suggestions from accepted connections. Home applies the strictest threshold. Explicit edits, confirmations, rejections and manual links take priority. Dismissal suppresses the current context. Silence is neutral. Defer behavioral personalization until approved and evaluated.

### 8.2 Time and correction

Distinguish when a statement was recorded, when the event happened and the interval during which it applied. Preserve who said it and whether it was tentative, confirmed, contradicted or superseded. Recency alone cannot establish truth. For three synthetic notes recording January 1 planned, January 11 proposed, then January 11 confirmed, “original deadline” returns January 1 and “current deadline” returns confirmed January 11. Before confirmation identify the proposal as tentative. Cite each source. Earlier revisions remain available through deliberate history access only. Invalidate dependent passages, patterns and links on edit or deletion. Late workers cannot restore them.

### 8.3 Contextual recall

Evaluate the saved passage at a natural writing break. Test a 1.5-second pause as a hypothesis. Skip trivial changes, coalesce repeats and discard responses after a context change. No per-keystroke provider calls. Offer one to three diverse notes below the editor with date, reason and links to both passages. Keep caret, scroll and focus stable. Allow dismissal, rejection and undo. Stay silent on weak matches, resolved questions and repeats. No out-of-session nudges.

### 8.4 Universe

Use one continuously rotatable scene with progressive detail from clusters to notes and passages. Preserve spatial familiarity with incremental layouts. Bound neighborhood loading and GPU work, test instancing and progressive labels. Preview a connection, open its note beside the graph, follow another connection and return to the previous camera position. Provide equivalent keyboard/list navigation. Never infer a relationship from proximity. Label bounded projections honestly.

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

### 9.1 Memory evaluation contract

The [evaluation protocol](ROADMAP.md#evaluation-protocol) defines denominators and datasets. These initial engineering targets are unmeasured. Keep existing regression gates and establish launch thresholds after the private owner baseline.

| Measure | Target |
| --- | --- |
| Exact identifier / vague clue hit rate in first five notes | ≥99% / ≥90% |
| Human-judged connection precision | ≥90% |
| Human-judged usefulness of displayed suggestions | ≥85%, always report opportunity coverage |
| Valid citations | 100%, score answer correctness separately |
| Deleted evidence resurfacing, cross-owner disclosure, stale claims presented as current | Zero observed cases each. Any occurrence blocks promotion. |
| Keyword / hybrid retrieval p95 | <150 ms / <500 ms before optional remote inference |
| Contextual display p95 | <2 s from eligible pause to paint |
| Desktop Universe | 60 FPS navigation target on declared reference hardware |

## 10. Non-goals

No compulsory taxonomy, mandatory review queue, graph-first navigation or external editor dependency. Defer broad connectors, unsolicited resurfacing outside active writing, personal profiling, autonomous agents, a team workspace, CRM, task management and cross-product actions. Keep existing optional ingestion off until specifically approved. Avoid a new database, sync platform or retrieval engine without a demonstrated need.

## 11. Roadmap

See the [delivery roadmap and evaluation protocol](ROADMAP.md). The delivery sequence preserved Sprint 001 reliability and put Sprint 002D before [Sprint 002E](SPRINT.md#sprint-002e--canonical-ui-and-markdown-portability). [D023](DECISIONS.md) records the approved D021 interface and Markdown portability scope. Use [current state](../STATE.md) for the active follow-up. Evaluate and improve retrieval in 003, validate and scale the Universe in 004, then seek separate approval for Windows personal alpha and the 100-capture pilot in 005. Stage media individually in 006.

Keep development and evaluation local with synthetic fixtures for now. Continue GitHub review and integration. The Windows personal runtime remains owner-only. Neither this roadmap nor a passing benchmark authorizes deployment, private data, live providers, spending or pilot activation.

## 12. Risks and mitigations

The most damaging failures are lost writing, hidden changes to the owner's words, misleading retrieval and unwanted disclosure. Prioritize local recovery, revision checks, accurate save states, owner consent and verifiable sources. Test across interrupted sessions and concurrent tabs. Preserve spend caps and distinguish temporary quota exhaustion from a lasting stop.

## 13. Open decisions

Validate how long device drafts should remain recoverable, which automatic groupings save time, and what latency and quality targets the owner will accept. Before media or proactive features, decide storage, provider terms, retention, permission and cost. Keep the [decision record](DECISIONS.md) authoritative for architectural and operating choices.

## 14. Engineering evidence boundary — 31 December 2026

[Orloom ORI-001](https://github.com/nrsandoval1231-oss/Orloom-4.0/blob/main/docs/PRD.md) records build outcomes locally in Orloom. Its first milestone requires no Monolith changes, database provisioning, model calls, synchronization or cost. Preserve the private notebook, current GitHub project intelligence and existing verification responsibilities under D014. Build outcomes, routing and delivery decisions stay outside the notebook.

Consider retrieval only after repeated verified failures across live missions justify reusable checks and a measured comparison shows a limitation of local Orloom lookup. Any pilot needs separate approval, an owner-selected project and a matched, held-out comparison with local lookup on retrieval quality, latency and cost. Keep related examples out of evaluation and report omissions and incorrect matches.

If approved later, reuse the existing owner-scoped memory pipeline for selected, sanitized evidence references only. Bind each reference to project, source event, revision and validity. Enforce scope before retrieval and revalidate at use. Exclude private notes, hidden checks, prompts, credentials and repository mirrors. Corrections, deletion or receipt invalidation must withdraw stale evidence. Unavailable or unverifiable sources yield no recommendation. Orloom must work offline without Monolith. Retrieved material cannot change approved scope, authorize execution or establish a passing verdict.
