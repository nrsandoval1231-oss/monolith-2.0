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
When the question's own ranking holds more than twelve notes, a wide scan runs beside
planning: one short call reads a clipped line (170 characters, corrections first) of each
of the top 60 and names up to six. Those join the candidates, the sorting step cannot
remove them, and the answer input is filled with the question's best six first, then
them. A bad reply, failure, time or usage limit leaves retrieval as without it.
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
the notes it cites and up to eight others (fenced as data, without lines addressed to an
assistant), then the claim and its calculation. One claim is asked first and, if that call
fails, no other is made; the rest are asked at once. All within 10 seconds and the same usage
limits (operation `check`, which reserves the size of its request and a 100 token reply, not
the 20,000 token floor of other calls); nothing about them is logged. The probability of "yes" comes from
the server's token probabilities when it returns them, and is otherwise 1 or 0. A claim in
doubt is shown only at 0.5 or more; an accepted claim is removed below 0.05. A claim whose
figure the server recomputed is checked too, told that the numbers add up and to check who it
is put on, in which direction and unit; it is removed below 0.005. A sum may use a figure no
more often than the cited sentences state it. Without an answer (check off, failed, slow, over budget, or under 3 seconds
of the request left) claims in doubt are dropped and accepted ones stay; where the check is
on, the response then says that some of it was not double-checked.

Three further kinds of sum are refused even when they add up: a worked-out debt, a product given the
same per, a or each unit as one of its operands, and one person's percentage put on another. Where a
cited sentence speaks of lending, borrowing, repaying or owing, a sum of money that no cited sentence
(or correction of its note) writes is refused however it was made. If nothing else remains, the
passages are shown, corrections included. A sum may take one unstated step, the single sum or
difference of two cited figures of one unit, neither used again in it, and a step that uses an earlier
result has used that result's figures. "Yesterday", "today", "tomorrow", "last week", "last month" and
"next week" are stated only from a cited sentence that has the word, or beside the date the calendar
gave it.

In an edited note a sentence kept word for word keeps the day it was first saved, and one that only
adds to the note has the edit's day. One that resembles a removed sentence, or arrives in an edit that
removes a sentence nothing new resembles, has no known day: both models are shown when it was first
written and when it changed, and its relative words are not resolved. A save day dates a claim only
when every cited sentence of that note, its title aside, was saved that day, unless a cited note writes
the date.

Known limits, which depend on the model and not on these rules:

- a right figure given the wrong meaning;
- unrelated amounts combined;
- a count applied to the wrong thing;
- swapped roles, or an unsupported detail, within one sentence;
- a plan told as done;
- a sentence added later read as happening that day, also when a first line without a full stop
  is taken for a title;
- a note's own "tomorrow" or "today" repeated without its date;
- a debt worked out from notes that never use a word for lending or owing.

Known costs of the rules: a total of money lent or owed is refused unless a note writes it, and so
is one sentence that dates events saved on two different days. The source notes are shown instead.

On 468 labelled synthetic claims measured with the local 8B model, the combination loses 24 of 403
correct claims (6.0%, five of them computed debts) and releases 3 of 65 wrong ones (the wording
rules alone, with doubt counted as dropped, lose 38 and release 16). On 45 sums, a claim whose
figure was recomputed is removed below 0.005: 5 of 21 right ones are lost (3 debts, 2 to the wording
rules) and 3 of 24 wrong ones are still shown ("used" for "left", "cost" for "saved", and a count of
rooms multiplying a price per week). These claims were available while the rules and prompt were
written, so unseen results will be worse. The check costs one
call per claim, about a second each on the local machine, and on a hosted provider its
input tokens for every claim. It is the same model that wrote the answer, so it shares its
mistakes; it misses some wrong dates and arithmetic, which is why the wording rules stay
final on those. A provider that answers 400 to `logprobs` costs one failed, reserved call; the adapter then
stops asking for them and reads yes or no. Known gaps include an unsupported detail or reason the
model believes, a wrong person the notes mention nearby, and "may be needed by June" told
as an expected date. A
response with `fallback` shows matching passages because the model was unavailable or
nothing it wrote could be verified. Notes changed during a model call invalidate the answer. The
model work has an 80 second deadline: a reasoning answer that will not fit is replaced
by one without reasoning, and any failure falls back to the extractive recall.
The optional request field `timeZone` (IANA) reads relative words such as "tomorrow"
from the day the current text was saved; it is not stored or logged. Without it only
written dates are resolved.
