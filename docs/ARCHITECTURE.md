# Architecture — implemented foundation and intelligence boundary

Web: React + TypeScript + Vite. API: Hono + TypeScript on Node.js.
Storage: PostgreSQL with pgvector. Canonical deployable boundaries remain
apps/web, apps/api and apps/worker; shared packages remain contracts, db, memory,
ui and config. No Redis, separate vector/graph database or queue service is used.
The [Windows personal runtime](PERSONAL_DEPLOYMENT.md) serves the built app
and API on loopback. Tailscale Serve provides private HTTPS and the runtime
checks the owner credential and enrolled device. Local development uses
a separate database and an explicit development identity. Uploads remain deferred.

Flow: authenticated capture → transactional PostgreSQL job → leased extraction →
source-validated candidates → owner-scoped reconciliation → embeddings → hybrid
vector/full-text/entity retrieval → extractive answer with exact source citations.
The owner-scoped processor runs locally. Use the CLI for development and
the Windows supervisor for personal use. Provider calls occur outside DB transactions. Durable leases,
attempt limits, source revisions and global request generations protect retries,
corrections, deletion and processing-version upgrades. Defaults make no model calls.

Owner text edits append revisions to existing web captures. PostgreSQL serves the
latest note text for keyword search and recent activity, while retaining the first
capture and each saved version. Revision writes and processing publication serialize
on the capture. Processing jobs carry both the note version and correction version.
Originals, text revisions, user-authored corrections, generated interpretations and
human reviews are distinct. AI candidates remain unreviewed; model suggestions never silently
become verified user facts. Historical decisions, proposed conflicts/supersessions
and user overrides are inspectable with provenance. The UI adds Home, Remember, and a lazy React Three Fiber Explore scene. A read-only
owner-scoped /api/graph projection reuses source validation and persisted relationships:
120 interpretation nodes, 200 edges, or 30 original captures when no valid processed
evidence exists. Counts are projection-scoped. Kind grouping and spatial proximity
are presentation, not new relationship inference. No unconstrained synthesis layer
is introduced.

Web note organization uses the same consent gate, lease, extraction request and
publication transaction as existing memory processing. Exact note text grounds
candidate labels. A capture contributes at most one membership per collection ID.
Project and topic IDs group normalized labels within an owner. Date memberships use
the original UTC capture day. Person mentions use note scope unless the original
supplies an explicit matching contact identifier. Labels alone never join people.
A separate owner override row survives revisions and processing. Reads fence
metadata by current note version and correction generation. Enabled workers can
admit one existing eligible note at a time when idle, including notes saved with
processing disabled. Search continues to match the latest owner-authored text.

Grounded note relationships reuse the worker's validated owner-text passages,
embeddings and leases. Matching collection IDs and pgvector distance nominate
passages. Shared projects require independently quoted project and topic labels;
shared people require the same explicitly attached contact identifier. An explicit
temporal follow-up points from the later recorded note toward the earlier note.
The relationship is a possible connection and carries no claim of causation or
supersession. A stable pair stores the current evidence references, with immutable
owner review events. Revision and correction fences and endpoint deletion apply to
editor, Remember, Explore and the current relationship export. The editor reads a
bounded active list and pages eligible rejections independently by stable
relationship ID from either endpoint. Idle workers can
inspect one already processed note locally without calling a provider.

Contextual recall runs while writing, once a short pause and the exact save
acknowledgement both apply. The editor requests existing grounded connections
for the saved revision and its current edit position. The read uses current
eligible source evidence and offers up to three distinct related notes. It calls
no model. Opening the paired passages keeps the editor mounted, and dismissal
remains local to the writing context. Durable review decisions continue through
the 002C relationship API.

While the worker is pending, an unchanged and focused editor rechecks the
same saved revision with adaptive backoff. A server hint for deferred work sets
the earliest retry. Each context gets at most 14 reads in a 105-second window
starting at the first read. Completion, terminal failure, focus loss, and
source or editor invalidation end the lifecycle.

Security: verified identity and owner predicates at runtime boundaries, strict
requests, private responses, composite owner foreign keys, source/hash validation,
state/cost bounds, privacy-safe errors, and cascade deletion for all derived data.
The API retains capture-first UI, source detail, deletion and versioned JSON export.
Model configuration is explicit; fixtures are development-only and clearly labeled.

Operational contracts/limits: [MEMORY_INTELLIGENCE.md](MEMORY_INTELLIGENCE.md).
Fixture-only evaluation: [RETRIEVAL_EVALUATION.md](RETRIEVAL_EVALUATION.md).
Retention/export/privacy: [DATA_LIFECYCLE.md](DATA_LIFECYCLE.md).
Production infrastructure, real provider quality/cost, backup retention and restore
reconciliation are unverified operator responsibilities, not implied by local tests.

GitHub project intelligence adds a disabled-by-default, read-only GitHub App adapter
inside the existing API/DB/memory boundaries. It selects high-value documentation,
then stores immutable captures/content versions and commit observations, using the
existing job/embedding/recall pipeline. Current-document pointers fence historical
knowledge; profiles are source-linked read projections. Personal-account ownership
is verified during OAuth finalization and token minting; organization installations
are not supported in Phase 1. Runtime import requires explicit security/retention
approval, independently of ordinary personal capture processing. Operation and
remaining live-pilot gates are in MEMORY_INTELLIGENCE.md. No repository mirror,
second memory engine, external verification integration or deployment is introduced.

## Sprint 003 project boundaries

Memory Engine 2.0 extends the established persistence and processing boundaries.
Structure-aware passages and independent retrieval channels feed an
owner-scoped evidence shortlist. Relationships expand from a bounded candidate
set and retain both revision-specific passages. Review decisions live separately
from machine evidence. Remember answers only from eligible passages and
indicates gaps. Home queries after the existing saved writing pause. Explore
continues to read a bounded persisted graph. Controlled reprocessing reuses the
worker and version fences. Benchmarks and the sprint record identify which
behaviors have been verified.

## Note search (D026, proposed)

When a model is configured, the worker embeds each current note (the whole note,
then two-sentence windows) into `note_passages` after extraction. Indexing stops
once the owner's usage for the day passes half the daily token or cost limit, and
starts no further note after 15 seconds of a tick. Failures back off in
`note_index_attempts` and never affect notes or extraction. A note the provider
rejects (other 4xx, over budget, unusable response) is limited on its own. After
outage failures (network, timeout, 401, 403, 408, 429, 5xx) a provider that is down gets one
probe per interval, and indexing stops for the day once five are on record; the
record of a note since indexed, reprocessed or deleted is gone and no longer
counted. Remember's
matching notes then come from `NoteSearch`: exact identifiers first, then BM25
word ranks over current text and passage embedding ranks fused by reciprocal
rank fusion, up to ten notes, cited ones included. Each shows one snippet read
with its eligibility in the same statement: an exact slice of the current
revision, or of the owner's correction when there is one, never a sentence the
owner rejected. Without a model, or before any note is indexed, the earlier word
match over original text is used; it is also the fallback when the ranking fails
or the passage table or its grant is missing. A question embedding is given three
seconds, and after one failure the rest of the request uses words alone. The
extractive answer is unchanged. When notes are indexed, the "Please clarify which
project" reply also lists the notes matching the whole question; its answer text,
parts and missing-evidence flag are as before. Without an index it lists none.

## Note answers (D026, proposed, off by default)

With `RECALL_NOTE_ANSWERS=true`, `NoteRecall` answers from the current original
notes; with it unset, recall is as described above. Questions scoped to
repositories always use memory recall.

1. Pool: the `NoteSearch` ranking of the question, of short notes the model
   imagines, and the notes sharing a name or identifier with the best ones,
   merged by reciprocal rank fusion, at most 100.
2. Evidence record: every pool note. The best eight and those a short gathering
   call picks are set out in full; the rest are one line each. Gathering only
   chooses the part. The record is limited to 19,000 characters, so a local
   model needs 12,288 tokens of context per request. Whole notes go in; only past
   the limit are the lowest-ranked long notes trimmed, then cut to their best
   sentence, then left out, and each is reported.
3. One model call, which returns sentences, each with the items it cites.
4. When the reply is unknown, one more search with what was missing adds notes
   to the record (never removes) and asks again. With no sentence from either,
   the reply is "Your notes don't record this." and the nearest five notes.
5. The check warns and never withholds: names, numbers, dates and identifiers not
   found in the cited note are listed on the sentence, as are a missing citation
   and a conflict with the owner's correction, rejection or "outdated" mark.
6. Citations are built from offsets and re-read before the response, with the
   notes' corrections and owner decisions; if anything changed, the question is
   answered once more, then the reply says so.

### Evidence delivery and reading experiments

`RECALL_EVIDENCE_DELIVERY` widens the per-channel candidate depth from 60 to 100 and the fused pool from 100 to 120. Remember's search snippets retain the existing 500-code-point cap. The writer packs source paragraphs and imported exchanges from current eligible revisions and corrections. It gives separate sources early opportunities to contribute, retains both speakers, and fills spare space with smaller complete turns or neighboring sentences. It orders selected evidence by capture time and preserves the exact whitespace between contiguous sentences. Item headings identify the source and visual gaps indicate discontinuities. The writer receives item numbers, never capture IDs.

The packer budgets the serialized UTF-8 user message, including metadata and calendar annotations. It reserves 10% of the configured byte limit for a second search. Use `RECALL_EVIDENCE_BYTES` to fit the actual model context, including model framing, system prompt and completion. Bytes here are a conservative input sizing unit, and model usage is measured separately in tokens. The provider's existing token and spending limits still apply. Each omitted candidate and each source with eligible sentences left out is accounted for. The writer sees omission counts and the response reports incomplete coverage. Owner-rejected text and ineligible revisions stay outside the record.

`RECALL_INTELLIGENT_READING` adds instructions to inventory facts by source, resolve updates, use distinct events when counting and preserve units and uncertainty. Calendar annotations and the existing calculation and summation checks feed the same citation-verified writer. `RECALL_EVIDENCE_MULTI_HOP` reuses the existing bounded query decomposition and bridge search to add candidates before that writer. `RECALL_PASSAGE_ANSWERS` still selects the original standalone passage-answer path. All three experiments default off. See the [evaluation protocol](../tests/longmemeval/README.md) and [verification receipt](../tests/evidence/longmemeval/README.md).

Questions, note text and time zone are not logged.
