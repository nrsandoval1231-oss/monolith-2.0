# Monolith — Canonical Product Requirements

**Version 0.3 · December 18, 2026 · Owner-approved product vision**

**Your world. Connected.**

## 1. Vision

**Everything that makes you, you.**

Monolith is a private personal intelligence system. It turns the thoughts, experiences, conversations, ideas and decisions you choose to keep into a living, interconnected memory you control.

**Remembered. Connected. Understood.**

> Monolith doesn't think for you. It helps you think with everything you've learned.

The defining experience is rediscovering something you already knew at the moment it becomes useful again. A thought you save today may explain a decision next month or change how you approach a different problem years from now. You should be able to follow that connection back to the exact moment it came from.

Orloom builds your ideas. Foxglove understands your software. GridLens understands your market. **Monolith understands you.** Each product stands alone.

This document defines the intended experience. See the [builder handoff](HANDOFF_LOCAL_BUILDER.md) for the running release and [pilot readiness](MONOLITH_PRIVATE_PILOT_READINESS.md) for outstanding checks. Approval of this vision grants no deployment, data access, pilot start or provider spend.

## 2. Problem

A photograph preserves a sketch. A message records a decision. A voice memo explains why it mattered. Months later, the person who made the decision may remember only the outcome. Searching by filename or project assumes they already know where to look.

Monolith must preserve the context that tends to disappear first. Who said it? What did I believe at the time? What changed my mind? Where else have I encountered this problem?

## 3. Target users and wedge

Start with one consenting creator, builder or entrepreneur moving between work, family, learning and personal projects. A half-formed thought deserves the same ease of capture as an important decision. The owner should never need to predict how a memory will become useful.

**Before adding a feature, ask** whether it will make a moment easier to keep, a past thought easier to recover, a meaningful connection easier to understand, or the owner's control stronger. If none applies, defer it.

## 4. Product experience

The three destinations are **Home, Remember and Explore**. Capture is the purpose of Home. Use **Monolith** as the visible name throughout. Keep a calm, warm ivory palette across all three experiences, including the 3D scene. Preserve generous space, legible type and accessible contrast. No dashboard cards, decorative metrics, permanent sidebar or mandatory taxonomy.

### Capture · Keep the moment

Open directly into a quiet space to capture or ask. **See** keeps a photograph, sketch or screenshot. **Speak** keeps a voice note or a conversation the owner has permission to record. **Write** keeps text. The complete experience gives all three equal standing on mobile. No title, folder, tag, project or form is required.

Let the owner save in one deliberate action. Confirm durable storage promptly and show interpretation progress separately. Preserve the draft through interruptions. Make it clear which capabilities are available, what will leave the device and how to inspect the original.

### Remember · Recover the context

Ask one natural question across memories. Answer plainly, with dates and sources where they matter. Let the owner follow up, inspect the exact passage or original, see the sequence of events and correct a mistaken reading. Distinguish a proposal from a decision, a quote from an inference and a change of mind from a contradiction.

A useful answer can be “Your notes contain two estimates. Neither records a final decision.” Show both sources. When the reason is missing, say so.

### Explore · Discover a connection

Move through an interactive 3D constellation of people, places, projects, ideas, experiences and decisions. Start from a memory, question or search result. Select a connection to see **why these belong together**, the evidence on both sides and what remains uncertain. Move back to the original without losing your place.

Show only supported connections. Position and color help navigation. They never establish a relationship. Keep suggestions distinguishable from accepted links and offer confirm, reject and undo. Sparse accounts stay sparse. A readable list must support the same essential inspection and review tasks with keyboard, reduced motion and no WebGL.

## 5. MVP scope (P0)

The full MVP includes the following requirements. The current private alpha is a smaller, single-owner text experience under [D012 and D016](DECISIONS.md). An unavailable capability is unfinished work even when its control is visible.

1. Private authenticated single-owner access by default. No public sharing.
2. Direct text capture and secure retention of original image and audio uploads. Gate transcription and image interpretation separately. A stored file alone does not establish understanding.
3. A durable ledger with immutable original content, optional title, capture and save times, provenance, processing state and an idempotency key.
4. Asynchronous extraction of candidate entities, ideas, decisions and claims. Distinguish quotes, inference and uncertainty. Show waiting, scheduled retry, operator intervention and terminal failure accurately.
5. Semantic and keyword retrieval with permission filtering, date awareness and source links. Tell the owner when a retrieval mode is unavailable or changes.
6. Grounded answers to personal questions, including follow-ups. Cite supporting captures, preserve uncertainty and decline unsupported claims.
7. Evidence-backed relationships with explanations, confidence and reversible human review. A directional relationship must retain its meaning across reprocessing.
8. Review and edit interpretations, mark errors, merge duplicates deliberately, delete a capture and its derivatives, and export personal data. Keep originals distinct during review and merge.
9. Clear privacy controls, secure uploads, encryption in transit and at rest, least privilege, content-free operational logs and documented deletion and retention behavior.
10. Responsive, accessible capture, recall, source inspection and exploration on mobile and desktop.

## 6. User journeys

### The experience to prove first

Use this fictional example as a repeatable product test. No real personal content is required.

| Moment | What the owner saves or asks | What Monolith should do |
| --- | --- | --- |
| March 3 | “We chose Saturday for the repair café because the volunteer mechanics work weekdays.” | Save the original and distinguish the choice from the reason. |
| March 18 | “We moved the repair café to Thursday evening. The workshop is closed on weekends.” | Retain both dates and the new constraint. Keep the earlier rationale available. |
| June 2 | “Planning a neighborhood bike clinic. The mechanics are only free on weekends.” | Preserve this independently without asking the owner to file it under the café. |
| June 3 | “Why did we abandon Saturday for the repair café?” | Explain the venue constraint, cite March 18 and use March 3 to show why Saturday was attractive. |
| Follow-up | “Did we ever confirm the bike clinic venue?” | Say the saved material does not establish a venue. Do not transfer the café's restriction to the clinic. |
| Explore | Open the bike clinic and inspect related experiences. | Suggest the earlier scheduling tradeoff using the relevant originals. Explain the shared volunteer constraint and make clear that the clinic venue is unknown. Let the owner reject the suggestion. |

The discovery is that checking both volunteer availability and venue hours may matter again. The owner decides whether that lesson applies. The graph must never imply these events shared a location or the same volunteers.

### Control over time

- **Correct.** Change an interpretation, inspect the previous version and ask again. The owner can still open the unchanged original.
- **Forget.** Delete a source. Remove active derivatives, embeddings, search results and links. Track object cleanup and explain backup retention accurately. A stale retry must not restore the source.
- **Take it with you.** Export originals, metadata, corrections, relationships and interpretations with stable source references in a documented machine-readable format.

## 7. Core data contracts

| Record | Required information |
| --- | --- |
| User, capture and artifact | Owner, capture ID, type, original reference or text, capture and save times, source, idempotency key, state and linked artifacts |
| Memory and entity | Capture ID, kind, text, provenance span, confidence, version, review state and attributable entities |
| Memory relation | Endpoints, direction where meaningful, type, rationale, evidence references, confidence and review state |
| Embedding, processing job and audit event | Model, version and vector, job status, attempts and error code, audit actor, action, target and timestamp |

Enforce owner isolation on every personal record, including in single-owner use. Keep original captures, model interpretations, owner corrections and review history distinct. See [architecture](ARCHITECTURE.md) and [data lifecycle](DATA_LIFECYCLE.md).

## 8. Intelligence contract

Capture → normalize → extract → link → index → retrieve → synthesize.

Every generated claim about the owner's life must be traceable to retained evidence. Preserve attribution, time, uncertainty, conflicting accounts and later corrections. Use deterministic ingestion, versioned prompts and models, bounded retries and explicit cost controls. Never fabricate a memory or present a model inference as a personal fact.

| Capability | Question it answers | Evidence required |
| --- | --- | --- |
| Capture | What did I save? | Exact original with provenance |
| Recall | What did I know, and when? | Relevant sources in their time context |
| Connection | Where have I seen this before? | A defensible link the owner can inspect and reverse |
| Understanding | How has my thinking changed? | Multiple dated sources, counterexamples and a clearly labeled interpretation |
| Discovery | What might I be overlooking? | Useful cross-context suggestions with an explanation and owner feedback |

Prioritize the first three. Explore can surface unexpected links when the owner asks. Broader pattern interpretation and proactive resurfacing require measured precision, owner consent and controls to dismiss or disable them. No autonomous action on external services.

## 9. Success criteria / acceptance

**The central test** — Can the owner recover a forgotten reason or discover a useful connection, understand why it was shown, and verify it in the original?

- Persist a capture across sessions. Retrying an ambiguous save creates exactly one capture.
- Exercise Section 6 through the product. Require both relevant sources for the change of plan. Test a distractor and a missing fact. Missing evidence must be reported honestly and recorded as a retrieval miss when the required sources exist.
- A capture's review view must show only links involving that capture. Regenerating identifiers cannot reverse a conclusion. Reject and undo a connection, then verify the effect in Remember and Explore.
- Correct an interpretation and verify subsequent retrieval. Verify deletion across originals, derivatives, vectors, graph, export and stale retries. Rehearse restoration with both surviving and later-deleted synthetic data under the published retention policy.
- Test owner isolation and mobile keyboard and screen-reader operation. Verify the essential Explore journey without 3D rendering.
- Score execution, source coverage, citation validity and human usefulness separately. Account for every question once. Distinguish supported uncertainty from a failure to retrieve evidence.
- For the complete MVP, recover a voice or image original and distinguish its derived interpretation. Test duplicate merging without losing provenance.

**100-capture owner pilot.** Begin only after the applicable [readiness checks](MONOLITH_PRIVATE_PILOT_READINESS.md) and explicit owner sign-off. Use genuine moments across time. Keep private notes and scored answers outside the repository.

Each week, ask questions with known answers, include at least one change of mind and inspect suggested connections across contexts. Record a concrete example of a useful rediscovery or why a suggestion failed. Measure grounded answer accuracy, citation validity, retrieval recall, appropriate abstention, connection usefulness, capture friction, save-to-ready latency, response time, cost and trust. Separate synthetic results from real use. Set numeric launch thresholds after the baseline with the owner.

## 10. Non-goals

No CRM, task manager, project control room, generic chatbot, social graph harvesting, autonomous outreach, financial or health profiling by default, general web research engine, multi-agent orchestration, cross-product write access or public marketplace. No hidden ingestion from connected apps.

## 11. Roadmap

| Phase | Outcome and sequencing |
| --- | --- |
| 0 · Foundation | Contracts, local development, durable schema, authentication, privacy and accessible design foundations. |
| 1 · Trustworthy text experience | Prove Capture → Remember → Explore with real application paths and synthetic data. Fix relationship correctness, processing feedback and recall reliability. Preserve correction, deletion and export. |
| 2 · Everyday use | Certify the deployed owner experience. Begin the approved 100-capture text pilot when ready. Apply the warm ivory experience consistently. Extend to Speak and See with verified private storage, interpretation, deletion and restore behavior. Measure richer connections. |
| 3 · Connected memory | Introduce individually authorized read-only sources and evaluate owner-controlled resurfacing once the evidence supports it. |
| Later | Explore longer-term understanding, discovery and portable memory APIs. User-approved actions or multi-user SaaS need separate decisions and mature privacy and retention controls. |

The text pilot can begin before media is ready. Its results cannot certify media or the complete MVP. Existing connector code grants no permission to ingest real repositories.

## 12. Risks and mitigations

False memories require inspectable evidence and honest uncertainty. Unrelated links require review and negative tests. Incorrect merges require reversibility. Sensitive originals require explicit source consent, least privilege and tested deletion. Vendor lock-in calls for exportable records and replaceable adapters. Bound cost and latency through queued work, embedding reuse and spend limits. Keep one canonical PRD and deliver small, testable improvements.

## 13. Open decisions

Use the [decision record](DECISIONS.md) for chosen infrastructure and the [handoff](HANDOFF_LOCAL_BUILDER.md) for operational evidence. Keep these choices explicit before expanding scope.

- Which media retention and deletion terms, transcription and image providers, and costs will the owner accept?
- Which latency and quality thresholds are justified by the owner pilot?
- What evidence and feedback should permit proactive discovery, and how will the owner control it?

Implementation stays within the existing architecture unless a new decision records a concrete need. Preserve the distinction between product ambition, implemented behavior and demonstrated results.
