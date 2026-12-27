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

A small local model invents labels, which grounding then drops. With `MODEL_LOCAL` a
second short call, after the note's memories are committed, lets it only choose among
the note's own phrases and capitalised names (listed in the JSON schema). Grounding still
decides what is kept. The call is metered and capped like extraction; if it fails or the
note has changed, the organization published with the memories stays.

Grounded note relationships reuse the worker's validated owner-text passages,
embeddings and leases. Matching collection IDs and pgvector distance nominate
passages. Shared projects require independently quoted project labels and a shared
topic: a label of both notes, or, where each passage names one project, a two or three
word phrase both passages use. Where there is a local yes or no pair check (a local runtime), these
only nominate a pair: every shared-project, shared-topic, complementary or follow-up link needs the
check to say the passages report on one matter (yes at 0.5 or more). Without a check, shared labels
link and phrases do not;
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

Where the model chooses labels (a local runtime), publishing a note makes no new links; it only
re-points reviewed ones. The worker then files the note: labels, pair checks, and only then links, from
the final labels. Until then neither another note's publication nor the backfill links to it. A failed
filing is retried from idle ticks, three attempts in all (usage limits are not counted); after the last,
only links the passages spell out (an explicit statement or a shared contact) are made. Backfilled
links are limited in the same way. Model adjudication of relationships is not
used in that configuration.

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
The server checks every claim against the notes it cites and rebuilds citations from stored
offsets. It checks what is written, not what it means: meaning is the model check's question
(D027).

**Support check.** Every figure, date, time, identifier and name in a claim must be written in
a cited note, or be worked out by the server: from the calendar, as the difference of two
known dates or times, or as a sum in the claim's calculation whose operands the cited notes
write (a plain addition takes a figure no more often than it is written). The day of saving
dates a claim only through a cited sentence that an edit did not change. A name the cited
notes lack may come from one or two other supplied sentences, which are then cited, when it
is the question's own name for the subject or completes a name the cited notes use in part;
a figure, date or identifier never may. Another sentence of a cited note that holds a fact is
added to the citations. Text addressed to an assistant is never evidence.

A claim ends one of three ways. It is rejected when it has no citation, states a fact no
cited note holds or a sum that does not add up, gives an identifier to the wrong thing, is
mostly a statement the owner rejected, or states a value an owner correction of a cited note
denies. It is in doubt when another note had to supply a name, or an item can be read more
than one way (an unknown word opening a sentence, a count written in words, a figure that
only might follow from the note's). Otherwise it is accepted. Every correction of a cited
note is cited with the claim, and the answer is marked partial when the claim does not say
what the correction says. A statement about what the notes lack moves to what is missing.

**Claim check** (part of note answers). A second, short call to the answer model, without
thinking on a local model and with little reasoning on a hosted one, asks for yes or no on
one claim, given the notes it cites and up to eight others (fenced as data, without lines
addressed to an assistant), then the claim and its calculation. One claim is asked first and,
if that call fails, no other is made; the rest are asked at once. All within 10 seconds and
the same usage limits (operation `check`, which reserves the size of its request and its
reply, not the 20,000 token floor of other calls); nothing about them is logged. The
probability of "yes" comes from the server's token probabilities when it returns them, and is
otherwise 1 or 0. A claim in doubt is shown only at 0.5 or more; an accepted claim is removed
below 0.05, and below 0.005 when the server recomputed its figure (the check is then told that
the numbers add up and to check who it is put on, in which direction and unit). A claim with
no result (failed, slow, over budget, or under 3 seconds of the request left) is not released;
when nothing is left the matching passages are shown. A provider that answers 400 to
`logprobs` is asked again without them.

**Second look.** When the first answer releases nothing, or is partial or unknown, and ranked
notes were not read, up to 150 of them are listed one line each (200 characters, corrections
first, rejected statements out) in batches of 20, two calls at once on a local model and eight
on a hosted one (operation `scan`). Each call names up to three notes, with the best eight
notes already read shown for context. The named notes are sorted like any others and the
answer is written and checked again from the notes the first answer cited, the first pass's
best six and the ones kept. It replaces the first answer only when it releases a claim and
either the first released none or it is complete. It runs inside the same deadline and only
when enough of it is left; any failure keeps the first answer.

Measured: replaying the saved replies of one paid-model run over 220 questions, the checks
give 190 of 200 answerable and 20 of 20 unanswerable questions, against 165 answerable with
the wording rules they replaced. On 876 labelled synthetic claims with the local 8B model as
the check, the combination loses 40 of 686 correct claims and shows 46 of 190 wrong ones
(with the wording rules: 52 and 21). The labelled claims were largely written to exercise
those rules, so they overstate how often a wrong claim is written, but the check does miss:
a right figure given the wrong meaning, unrelated amounts combined, swapped roles, negation
and reversal, a plan told as done, a value marked outdated by the owner given as current, a
debt worked out wrongly, and an unsupported detail or reason. It is the same model that wrote
the answer, so it shares its mistakes. Source notes are cited with every claim.

A response with `fallback` shows matching passages because the model was unavailable or
nothing it wrote could be verified. Notes changed during a model call invalidate the answer.
The model work has an 80 second deadline: a reasoning answer that will not fit is replaced by
one without reasoning, and any failure falls back to the extractive recall.
The optional request field `timeZone` (IANA) reads relative words such as "tomorrow"
from the day the current text was saved; it is not stored or logged. Without it only
written dates are resolved.

Rejected experiments:

- Wording rules that judged a claim's negation, tense, direction, debts and attribution from
  its words. They refused correct answers faster than they stopped wrong ones: 165 of 200
  answerable questions on the saved paid-model run, against 190 without them (D027).

- A scan of 60 ranked notes found the needed notes for 190 instead of 185 of 200 questions, yet
  answers fell from 71 to 64 of 80 on the development set, because more notes confused the local
  model.
