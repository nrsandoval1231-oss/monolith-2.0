# Architecture — implemented foundation and intelligence boundary

Web: React + TypeScript + Vite. API: Hono + TypeScript, Cloudflare Worker bundle.
Storage: PostgreSQL with pgvector. Canonical deployable boundaries remain
apps/web, apps/api and apps/worker; shared packages remain contracts, db, memory,
ui and config. No Redis, separate vector/graph database or queue service is used.
Private R2 upload/cleanup remains future work, not a delivered artifact pipeline.

Flow: authenticated capture → transactional PostgreSQL job → leased extraction →
source-validated candidates → owner-scoped reconciliation → embeddings → hybrid
vector/full-text/entity retrieval → extractive answer with exact source citations.
The worker runs as an owner-scoped CLI; the chosen runner is that CLI in a container on a
small VPS (D016, `infra/vps/`). The Cloudflare scheduled handler remains in the code,
unscheduled. Provider calls occur outside DB transactions. Durable leases,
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
120 interpretation nodes, 200 edges, and up to 30 original captures that have no valid
processed evidence. Counts are projection-scoped. Kind grouping and spatial proximity
are presentation, not new relationship inference. No unconstrained synthesis layer
is introduced.

Web note organization uses the same consent gate, lease, extraction request and
publication transaction as existing memory processing. Exact note text grounds
candidate labels. A capture contributes at most one membership per collection ID.
Project and topic IDs group normalized labels within an owner. Date memberships use
the original UTC capture day. Person mentions use note scope unless the original
supplies an explicit matching contact identifier. Labels alone never join people.
A separate owner override row survives revisions and processing. Reads fence
metadata by current note version and correction generation. The same row holds the
owner's collection memberships and names, which browsing and collection filters
combine with the machine's memberships. Enabled workers can
admit one existing eligible note at a time when idle, including notes saved with
processing disabled. Search continues to match the latest owner-authored text.

Grounded note relationships reuse the worker's validated owner-text passages,
embeddings and leases. Matching collection IDs and pgvector distance nominate
passages. Shared projects require independently quoted project and topic labels;
shared people require the same explicitly attached contact identifier. An explicit
temporal follow-up points from the later recorded note toward the earlier note.
The relationship is a possible connection and carries no claim of causation or
supersession. A stable pair stores the current evidence references, with immutable
owner review events. Publication leaves a reviewed link's judgement in place while
both quoted passages remain in the current notes and only re-points it at current
passages; it reads which links are reviewed from `reviewed_note_relationships`, not
from the review history. Revision and correction fences and endpoint deletion apply to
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

Processing status separates a failed attempt that will retry from one that needs
the owner, and records which usage limit (daily, monthly or total) deferred a job.
The web app reads status again when the window regains focus or becomes visible.
Notes whose current version could not be indexed for answers are counted in queue
health and marked in the note's interpretation panel.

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

## Note answers

Off unless `RECALL_NOTE_ANSWERS=true` (D026). The worker embeds windows over each
current note into `note_passages`; a failed note is retried with backoff, three times
per version and then once a day, counted in `note_index_attempts`. `POST /api/recall` then ranks whole
notes (word, meaning and identifier channels), lets the model propose follow-up
searches and set aside unrelated notes, and asks for claims over numbered sentences.
The server checks every claim against the sentences it cites and rebuilds citations
from stored offsets. Numbers, dates, times, identifiers, sums, negation and which
identifier goes with what are strict.

A number, date, month, weekday, time or identifier comes only from a cited note. It must
also sit in a sentence that shares a word with the clause stating it; where that sentence
names no subject of its own ("It costs $780.", "Part no. 8801."), a neighbouring sentence
or the note's title may supply the word. Another sentence of a cited note that supplies
such a fact is added to the citations. A claim about one person or thing is in doubt when
only a sentence opening with another name holds its fact or says what it says. A sum uses
the claim's calculation or figures in the cited sentences. From a note the claim does not
cite, only a name can be repaired outright, by a sentence that has no other name and none
of the claim's figures or days; a figure or day taken from another note is in doubt.

A year must be written in a cited sentence or title, be the one the calendar gives that
date for its note, follow from "last year", "this year" or "next year", or be calculated.
A value an owner correction only denies ("2 pm, not 11") is not given as current.

A claim is dropped when the cited text says the opposite: a refusal, a failure, something
only planned or possible, or an owner correction of a cited note that negates it, judged
on the correction alone. Every correction of a cited note is cited with the claim, and the
answer is marked partial when the claim does not say what the correction says. A claim
made mostly of a statement the owner rejected is dropped, unless it gives another figure
or day in its place or the rejected words are no longer in any supplied sentence of that
note.

Each claim therefore ends one of three ways. It is rejected, for good, on a fault wording
can show: no citation, a number, date, identifier or name no supplied sentence gives, wrong
arithmetic, a contradiction or negation, a corrected or rejected value, an invented year.
It is in doubt when the facts are in the supplied notes and only the two rules above (which
sentence a fact belongs to, and which subject) or a figure borrowed from another note stand
in the way. Otherwise it is accepted.

**Claim check** (on with note answers; `NOTE_CLAIM_CHECK=false` turns it off). A second,
short call to the answer model, without thinking, asks for yes or no on one claim, given
the notes it cites and up to eight others, then the claim and its calculation. All claims
of an answer are asked at once, for at most 10 seconds, within the same usage limits
(operation `check`) and nothing about them is logged. The probability of "yes" comes from
the server's token probabilities when it returns them, and is otherwise 1 or 0. A claim in
doubt is shown only at 0.5 or more; an accepted claim is removed below 0.05, unless the
server recomputed a figure it states. Without an answer (check off, failed, slow, over
budget, or under 3 seconds of the request left) claims in doubt are dropped and accepted
ones stay.

On 468 labelled synthetic claims measured once with the local 8B model, the combination
drops 19 of 403 correct claims (4.7%; the wording rules alone, with doubt counted as
dropped, 32) and releases 6 of 65 wrong ones (alone, 16). These claims were available while
the rules and prompt were written, so unseen results will be worse. The check costs one
call per claim, about a second each on the local machine, and on a hosted provider its
input tokens for every claim. It is the same model that wrote the answer, so it shares its
mistakes; it misses some wrong dates and arithmetic, which is why the wording rules stay
final on those. A provider that refuses `logprobs` with a structured reply fails the check
and leaves the wording rules alone. Known gaps include an unsupported detail or reason the
model believes, a wrong person the notes mention nearby, and "may be needed by June" told
as an expected date. A
response with `fallback` shows matching passages because the model was unavailable or
nothing it wrote could be verified. Notes changed during a model call invalidate the answer. The
model work has an 80 second deadline: a reasoning answer that will not fit is replaced
by one without reasoning, and any failure falls back to the extractive recall.
The optional request field `timeZone` (IANA) reads relative words such as "tomorrow"
from the day the current text was saved; it is not stored or logged. Without it only
written dates are resolved.
