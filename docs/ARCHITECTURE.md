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
notes (word, meaning and identifier channels) and answers in five steps (D027).

**Pool.** The first 40 notes of that ranking; 10 more found by three short notes the model
imagines could have held the answer (operation `imagine`); and up to 40 notes that share a
name or identifier with the best eight, rarer ones counting more, closeness in meaning
breaking ties. Names are words the owner writes capitalised more often than not. They are
computed from the current text, with no table, and kept in memory per owner until a note
changes. At 10,000 synthetic notes with embeddings the pool took about 1 second on the
development computer and the event loop was never held for more than 50 ms. A failed step leaves the
question's own ranking.

**Gather.** The best eight are always read. The rest are listed one line each (240
characters) in batches of 28, two calls at once on a local model and eight on a hosted one
(operation `gather`), with what a note holding the answer could say. Each call names up to
three. A batch is loaded right before it is sent; after a failure no further batch starts.

**Record.** Each gathered note, read again, becomes a numbered item: its exact sentences (a
note over about 600 characters gives its relevant ones), the date saved, correction and
outdated labels and worked-out dates. The model receives only the record, never note ids,
and cites items.

**Reply.** A local server is given a schema in which `disposition` comes first and only
"unknown" may have no claims; hosted strict schemas take no choice at the root, so there the
same rule is applied to the reply. A reply that breaks it is asked for once more without
reasoning.

**Check.** The reply is split into sentences, references to record items are stripped, and each
sentence is released or removed with a reason; no probability and no model call. A bare yes or
no travels with the next sentence, and a sentence that leans on a removed one goes with it.
Every identifier, number (keeping its unit, currency or counted noun), date, time and proper
name (a sentence's first word too, where it looks like one) must be written in a cited passage, in any usual format, or be worked out by the server:
from the calendar, or as a sum or date difference stated in the claim's calculation whose
operands the cited passages write. The day a cited note was saved is part of its record item, so
it counts as written there. A numbered label the
question asks about ("line 2") is excused only where a supplied item ties it to a name in the
cited passage, and that item is then cited too. A line that opens by addressing an assistant,
or says to ignore previous instructions, is never evidence. A sentence that states a rejected
statement, a value an owner correction replaced or exactly what a correction denies is removed;
a correction replaces a value only in the clause that shares its subject. A correction of a cited note is shown with the
answer, which is partial when the sentence does not repeat it.

**Known gaps, not fixed.** A word such as "Clinic" after a name the passage holds is released though the
passage does not write it; some wrong names that open a sentence, ordinary lower-case words that are also
people's names, and bare numbers after a label the code does not list are released too; and some denials
("It wasn't $900.") do not remove the denied value. See the
[review](../tests/evidence/memory-completion/evidence-first.md#independent-review-of-7b54dab).

The check judges stated values only. It does not judge meaning: a right figure given the
wrong subject, swapped roles, a negation or a plan told as done all pass with real values.

**Retry.** Once per question, when the record is empty, nothing is released or the first
sentence was removed: one more search uses the missing values, notes that write them go
straight into the record, others not yet read are gathered, and the model is told which
sentences lacked which values. A first sentence that is still removed, or nothing released,
gives "Your notes don't record this.", never the remaining sentences. No second answer is asked for when
nothing new was gathered and no note writes a missing value, even if the right note was already sent. After a first pass of
more than 25 seconds the second answer is written without reasoning.

Measured by running only the check over the written claims of two earlier runs (no model
call): all 33 claims known to be true that the earlier rules hid are released, 249 of 251
claims of the paid run and 235 of 272 of the local run are released whole. Of 13 claims known
to be false it removes 1; the other 12 write words and values that are in the cited notes. On
7 sets of labelled synthetic claims it loses 66 of 686 correct ones and shows 122 of 190 wrong
ones.

A response with `fallback` shows matching passages because the model was unavailable. Notes
changed during a model call invalidate the answer.
The model work has an 80 second deadline: a reasoning answer that will not fit is replaced by
one without reasoning, and any failure falls back to the extractive recall.
The optional request field `timeZone` (IANA) reads relative words such as "tomorrow"
from the day the current text was saved; it is not stored or logged. Without it only
written dates are resolved.

Rejected experiments:

- Wording rules that judged a claim's negation, tense, direction, debts and attribution from
  its words, and a model yes or no on each claim. Both hid more correct answers than they
  stopped wrong ones (D027).

- A scan of 60 ranked notes found the needed notes for 190 instead of 185 of 200 questions, yet
  answers fell from 71 to 64 of 80 on the development set, because more notes confused the local
  model.
