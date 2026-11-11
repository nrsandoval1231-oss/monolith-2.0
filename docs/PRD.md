# Monolith 2.0 — Canonical Product Requirements
Status: Approved direction. Private-pilot implementation exists with retained local evidence (see ARCHITECTURE.md and tests/evidence); production infrastructure, live model quality and the 100-capture pilot remain unverified.
Version: 0.2 | 2026-11-11

## 1. Vision
Monolith is a personal intelligence system that turns a person's thoughts, experiences, ideas, and decisions into a living, interconnected, user-controlled memory. Its purpose is to help people think with the context of their own lives, not to think on their behalf.

**Positioning:** Everything that makes you, you.
**Promise:** Remembered. Connected. Understood.
**Principle:** Monolith doesn't think for you. It helps you think with everything you've learned.

In the creator's ecosystem: Orloom builds your ideas. Foxglove understands your software. GridLens understands your market. Monolith understands YOU. These are independent products, not required dependencies.

## 2. Problem
Knowledge fragments across conversations, notes, voice memos, images and projects. Existing assistants frequently lose the original rationale, chronology, source and relationship between ideas. Repeatedly reconstructing context is costly; ordinary search retrieves documents but rarely explains meaningful connections with evidence.

## 3. Target users and wedge
Initial user: a high-context creator, builder or entrepreneur juggling many ideas and projects. Start with one consenting individual and real longitudinal use, not a team workspace or generic productivity suite.
Initial wedge: instant capture plus grounded, longitudinal recall and unexpected but defensible cross-memory connections.

## 4. Product experience
Landing experience is calm, premium, near-blank and capture-first. Three equally accessible actions: **See** (image), **Speak** (audio), **Write** (text). One universal question field enables retrieval. A memory detail view shows original source, capture time, extracted interpretation, connections and correction/deletion controls. No left sidebar, enterprise dashboard, mandatory project taxonomy, social feed or decorative metrics. Capture should never require filling out a form.

## 5. MVP scope (P0)
1. Private single-user access with authentication; no public sharing by default.
2. Capture text directly. Accept image/audio uploads and retain original artifacts securely; transcription and image interpretation may be staged behind explicit capability flags until implemented. Do not claim semantic interpretation exists merely because uploads work.
3. Durable capture ledger with immutable original content, user-entered title optional, timestamps, provenance, processing state and idempotency key.
4. Asynchronous memory processing: extract candidate entities, ideas, decisions and claims; preserve original source; distinguish quoted fact, model inference and uncertainty. Failed jobs retry safely and surface their status.
5. Semantic and keyword retrieval with source-linked results, date awareness and permission filtering.
6. Ask Monolith: answer only from retrieved, attributable memories when a personal-history question is asked; link supporting captures, state uncertainty, and abstain when evidence is missing.
7. Relationships between memories with evidence links, confidence, and human correction.
8. Memory review: edit interpreted summary, mark incorrect, merge duplicates, delete a capture and derived data, export personal data.
9. Clear privacy controls, secure upload handling, encryption in transit and at rest, least privilege, logging without raw private content, and defined deletion behavior.
10. Mobile-responsive, accessible capture and retrieval experience.

## 6. User journeys
**Capture:** Open → See/Speak/Write → capture in one action → immediate saved confirmation → processing status → editable interpretation. Original always retained unless deleted.
**Recall:** Ask a natural question → retrieve ranked evidence → grounded synthesis → inspect exact original capture → correct if needed.
**Connect:** Open a capture → view related memories with explicit why-linked explanation → accept/reject relationship.
**Forget:** Delete source → remove derivatives, embeddings and references, and schedule object/backups cleanup under documented retention policy; show completion state accurately.
**Portability:** Export originals, metadata, relationships and interpretations in documented machine-readable format.

## 7. Core data contracts
User; Capture (id, owner_id, type, original_ref, original_text, captured_at, created_at, source, idempotency_key, state); Artifact; Memory (id, capture_id, kind, text, provenance_span, confidence, version, review_state); Entity; MemoryRelation (from, to, type, rationale, evidence_refs, confidence, review_state); Embedding (model, version, vector); ProcessingJob (status, attempts, error_code); AuditEvent (actor, action, target, timestamp). All user-owned records enforce tenant isolation even in single-user MVP. Capture originals and AI interpretations are separate; user corrections never silently overwrite originals.

## 8. Intelligence contract
Capture → normalize → extract → link → index → retrieve → synthesize. Every generated assertion must be traceable to source material. Keep observed evidence separate from interpretation; track temporal validity and conflicting assertions. Use deterministic ingestion, versioned prompts/models and bounded retry queues. No autonomous actions on external services. Never fabricate memories or present inference as fact. Proactive resurfacing is deferred until precision is measured.

## 9. Success criteria / acceptance
- Text capture persists and remains retrievable across sessions; duplicate submissions do not create duplicate captures.
- A question requiring two separate captures returns both with accurate source references or explicitly says insufficient evidence.
- An unrelated capture is not asserted as a connection without a defensible explanation.
- User can inspect and correct an interpretation; correction affects future retrieval.
- Deletion removes active originals, derivatives and searchable vectors with verified behavior; backups follow published retention.
- Cross-user access attempts are denied in automated tests.
- Mobile capture and core recall flow are keyboard/screen-reader usable.
- A 100-capture real-world pilot measures grounded answer accuracy, citation validity, retrieval recall, connection usefulness, latency and user trust. Define numeric launch thresholds after baseline testing; do not invent them now.

## 10. Non-goals
No CRM, task manager, project control room, social graph harvesting, autonomous outreach, financial/health profiling by default, general web research engine, multi-agent orchestration, cross-product write access, or public marketplace. No hidden automatic ingestion of connected apps.

## 11. Roadmap
**Phase 0:** contracts, foundation, local dev, schema, authentication, security baseline and design tokens.
**Phase 1:** text capture, durable storage, processing jobs, grounded search/ask, provenance, corrections and deletion.
**Phase 2:** voice/image capture and interpretation, richer connections, personal export and 100-capture proof.
**Phase 3:** opt-in connected sources, safe resurfacing, permissioned read-only integrations.
**Later:** user-approved actions, portable memory API, multi-user SaaS only after privacy and retention controls mature.

## 12. Risks and mitigations
False memories → source-linked assertions, review states and abstention. Sensitive data → private-by-default, explicit connectors and least privilege. Incorrect merges → reversible relationship suggestions. Vendor lock-in → exportable schemas and model adapters. Cost/latency → queueing, batching, embedding cache and spend caps. Scope creep → one canonical PRD and small evidence-based slices.

## 13. Open decisions
Choose authentication provider, object storage retention and backup deletion policy, embedding model, transcription/image interpretation providers, deployment environments and explicit numerical quality gates before production. These are decisions to make, not features already delivered.
