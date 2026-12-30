# Your memories belong to you

This policy documents implemented behavior and operational limits. It accompanies
the [canonical PRD](PRD.md). Verify the actual installation separately.

## Originals, interpretations and corrections

A capture's first saved text, source, capture time and first save time are immutable.
Version 0 is the capture itself, including all existing text captures. Web notes append
owner-authored versions in `note_revisions` under the same capture ID. Each version
has a server save time and its previous version number is implicit. The API compares
the expected version under the capture lock. An exact retry returns that operation's
version and save time, even if a later revision exists. A competing write returns 409.
Restoring a first or earlier version saves its text as a new revision of the same note.

Recents and keyword search read the current owner text directly from PostgreSQL.
The browse cursor orders by latest save time and capture UUID. Search uses a literal
case-insensitive match and does not require an interpretation or a model.

An interpretation correction is separate. It has a stable UUID, version, server
correction timestamp and `author: user`. An empty correction clears the current
interpretation while preserving history. Previous corrections remain visible after a
note edit. Corrections contribute to new evidence only when they apply to the
current note version.

Editing a note retires its previous evidence in the same transaction. With configured
processing, the transaction also queues the new note version. The processor reads
the current text, checks the note version before extraction and checks it again
under lock before publication. New capture evidence records the source version through
its job. Source inspection can reopen that exact revision and highlight the stored
Unicode span. The original and interpretation reviews preserve their own provenance.

## Active PostgreSQL deletion

DELETE is an owner-scoped transaction. It locks the original, reserves its
submission key in a content-free tombstone, schedules any future object cleanup
intents, deletes the source and cascades its note revisions, organization and
owner overrides, corrections, artifacts, processing jobs and interpretation records,
embeddings, human reviews and both relationship
endpoints, then inserts a metadata-only audit event. If
any step fails, all steps roll back. Originals and histories are absent from
subsequent detail/search/pages/exports whose snapshot starts after deletion.
An already-running export may reflect its earlier snapshot.
Metadata-only audit events (action, timestamp, capture UUID) intentionally survive
deletion; they hold no text, hash or interpretation.

Repeating an owned deletion returns the same receipt. Unknown and foreign IDs
both return 404. Concurrent deletes and old capture retries serialize by owner
and submission key. Deleted keys return 410 and cannot recreate content, even
with changed text. A different owner can independently use the same key. Typing
an intentional new thought with a new key is allowed; deletion does not prohibit
users from ever writing the same words again.

Tombstones retain only owner ID, capture UUID, submission UUID, deletion time and
object-cleanup status. Audit events retain UUID, owner, capture UUID, action and
event time. Neither retains source text, correction text, hashes of personal
text or original object references. These metadata are retained for the account
lifetime so retries cannot resurrect deleted content. There is no automated
account-deletion workflow in this release; an operator must implement and verify
account removal separately. Ordinary API clients cannot list others' metadata.

This is logical deletion from active PostgreSQL tables and indexes, not secure
erasure of database pages, WAL, replicas, logs or historical backups. Database
maintenance and physical-media handling are infrastructure responsibilities.

## Browser drafts and local copies

Unsaved note text is written immediately to owner-scoped local storage, one key
per editing session. It is unencrypted. Each entry holds the current text, last
acknowledged text and version, and the exact pending request when a write has
started. Saves are debounced, with a checkpoint on navigation and a bounded retry
for transient failures. Only the matching operation can advance the acknowledgment.
A later keystroke remains recoverable if the response arrives late. The browser
does not rely on a request sent during unload.

Recovery offers each unsaved draft individually. A browser with Web Locks can
take over a slot that another editor has released. When Web Locks are unavailable
or the stored entry lacks a lock-backed ownership marker, recovery leaves the
original entry available and opens a separate local slot. The copy keeps the
original capture submission key and any frozen create or edit request. Concurrent
copies can therefore replay one creation and resolve divergent edits through
version checks. If copies diverge before either has frozen a creation request,
the first successful create owns the shared key and the other draft shows a
conflict. The existing separate-note action intentionally starts a new submission.
A prior-format capture draft is migrated to a new slot on entry. If recovery storage
fails, the editor warns immediately and offers the text for copying. Recovery
checks the active editor again after the server read and leaves newer typing in
place if it cannot be protected. A competing server version can be reviewed and
resolved only from the draft and request that opened that version.

Deletion clears matching browser entries for the note ID and shared submission key, including recovery copies.
The same-origin lifecycle channel sends only identifiers and lifecycle metadata
and refreshes open search and evidence views. When opening a recovery draft, the
client checks the server if reachable. A confirmed submission tombstone or a
`410 capture_deleted` response clears its matching draft. Generic missing-resource
or gateway responses leave the exact write and newer text available for retry.
A stale write for a deleted capture cannot recreate the note. A separate new
note requires a deliberate new identity.

Browser cleanup is best effort: blocked storage, suspended/offline tabs, other
profiles/devices, copied text, screenshots, browser history or OS caches cannot
be remotely erased by this API. During outages, entered text is retained and
server tombstones enforce non-resurrection when requests resume. Clear site data
on each device to remove remaining browser copies. Failed correction text stays
in memory while its detail view remains open; leaving asks before discarding an
unsaved interpretation. Correction drafts are not persisted to browser storage.

## Future uploads, embeddings and relationships

No upload or object deletion consumer exists. Artifact rows and any source object
reference become minimal `object_deletion_tasks` in the same deletion transaction.
A receipt says `objectCleanup: pending` when such references exist, never that an
object was physically removed. Tasks retain object keys (not object contents)
until a future consumer verifies removal. That consumer must be idempotent,
retry failures, remove completed task keys under an explicit operator policy,
and be operational before uploads are enabled. No task consumer is implied here.

PR #4 embeddings and relationships use composite owner FKs and deletion cascades.
Deleting either relationship endpoint removes the link. Reprocessing verifies
source existence, latest correction, current lease and newest request generation
before publication, so pending/running work cannot recreate deleted evidence.
Retired generations remain history only while their sources exist. No recall or
answer cache survives independently of the source. Browser recall is invalidated
on matching deletion notifications; external/offline clients must refresh.

Content-free model usage/reservations retain account-level operation, time, token
and cost metadata, not source/prompt/response text, source hashes or capture IDs.
They remain after source deletion to prevent quota reset and are exported to the
owner. Account removal cascades this metadata. Remote processing is opt-in and
requires an approved provider, retention/no-training terms and spend limits;
no provider behavior is guaranteed by local code. Read MEMORY_INTELLIGENCE.md.
Future external indexes still require verified transactional cleanup consumers.

## Personal backups and recovery

The [Windows personal runtime](PERSONAL_DEPLOYMENT.md) schedules a daily
encrypted PostgreSQL archive and an hourly encrypted deletion ledger. The
computer must be on and the owner signed in. Archives have a 30-day retention
policy. A deleted note can remain in an older archive until that copy expires.
The owner must also protect any separately retained copies.

Verify replication to an independent destination and keep the recovery key
separate. Recover only into a fresh isolated database. Reapply the latest
deletion ledger and verify its coverage before cutover. Stop if the ledger
is missing, stale, or incomplete. The [disaster recovery procedure](DISASTER_RECOVERY.md)
covers verification, restore and deletion reconciliation. A successful local
test drill establishes behavior on its disposable fixtures only.

## Personal JSON export v1

`GET /api/export` is authenticated, owner-scoped and `no-store`. It returns an
attachment named `monolith-memories-v1.json`. Nothing is written to server object
storage or a public URL. The UI parses a complete response before creating a
local download; failures do not start downloads. Exports are private files under
the user's control; Monolith cannot revoke or delete downloaded/copied files.
Delete or encrypt them yourself on shared devices.

The document uses `schemaVersion: "monolith.memory-export.v1"`, ISO 8601
`exportedAt`, and a final `complete: true` marker. Record fields use the stable
SQL names shown in migrations (timestamps carry timezone offsets):

- `captures`: stable `id`, `type`, exact `original_text`, `original_ref`,
  `captured_at`, `created_at`, `source`, `state`.
- `noteRevisions`: `capture_id`, `version`, exact `text` and `created_at`. The initial
  version stays in `captures.original_text`. The write operation ID is omitted.
- `corrections`: `id`, `capture_id`, `version`, exact `text`, `base_version`,
  `created_at`, `author: "user"`; includes every version, not only the current one.
- `memories`: available interpretation/provenance records including source span,
  source SHA-256, evidence kind, confidence, model/prompt versions and review state.
- `artifacts`, `processingJobs`: available metadata linked by capture UUID.
- `auditEvents`, `deletions`, `objectDeletionTasks`: account-scoped lifecycle
  metadata, with no deleted text. Object task keys are private metadata.
- `relationships`: suggested/conflicting/superseding links with owner-preserving
  memory IDs, explicit type, rationale, confidence and review status. Their source
  provenance is linked through exported memory IDs.
- `embeddings`: metadata only (`id`, `memory_id`, `model`, `dimensions`,
  `created_at`); `capabilities.embeddings` is `"metadata"`. Regenerable full vector
  values are deliberately excluded from the standard export so they do not consume
  the unchanged 8 MiB portability budget. Original sources, exact supporting spans,
  extraction versions and relationships remain exported; embeddings can be rebuilt
  using the recorded model/dimensions (provider availability remains external).
- `memoryReviews`: all interpretation-review versions, decisions, timestamps and
  `origin`: `owner` for a direct human review, `carried` for an owner decision
  copied onto a re-extracted memory by reprocessing (exact source kind and quote
  match; rejections across source revisions, other decisions only within the same
  revision and only when the new memory's interpretation is unchanged; a rejection
  carries on source kind and quote alone, even if the quote is later read
  differently, and the owner overrides it by accepting the new memory). Carried
  acceptances may need re-confirmation after an extractor or model change that
  rewords subject or predicate. Carried rows are not new human actions.
- `modelUsage`: content-free reservation/actual-usage metadata. Failed/missing
  actual usage remains unknown, never an invented zero charge.

Owner IDs, internal submission keys, processing request keys and lease tokens are
omitted. Schema-v1 additions are additive; capability flags describe supported
format/features rather than live-model availability or quality. IDs are stable across
exports; array order is not an identity. Original captures and correction versions
are never flattened or conflated. All arrays share **one repeatable-read MVCC
snapshot**, including when new writes/deletions happen during export. Retrying
starts a fresh snapshot; it does not append to an old or partial file.

The initial synchronous API deliberately supports **8 MiB of UTF-8 JSON and
100,000 total records**, reading batches of 100 rows (maximum 500 internally).
It checks a 20-second application deadline and 5-second statement timeouts.
Exceeding size/row/application-time budgets returns 413 `export_limit`; database
failures (including database statement timeouts) return a retryable 503. The API assembles the bounded document before returning
any body. No partial JSON is marked successful. Request/edge failures may still
truncate transport; the UI validates parsing/version/completion before download.

Accounts beyond these limits need an operator-assisted secure database export;
retrying an unchanged oversized account will not shrink it. Scalable asynchronous
exports are intentionally not claimed. Do not deploy for a dataset exceeding
these supported limits without an agreed export path. Neither the export nor its
contents are sent to an AI provider, analytics service or third-party telemetry.

## Portable Markdown export

In All notes, **Export Markdown** downloads `monolith-notes.zip`. Unpack it and
open `Monolith/README.md` in a Markdown reader. The `notes` folder holds one file
per current saved web text note. The index and confirmed or suggested grounded
relationships use relative paths, so moving the unpacked folder keeps links
working. Dates are in UTC. Each file has the note's stable ID, capture time, save
time and current revision number. Its filename uses the UTC capture date and the
full stable ID in the form `YYYY-MM-DD-<note-id>.md`. Edits and title overrides
leave that path stable. The heading and link labels use the current effective title.

Owner-authored text is stored verbatim inside a literal text block with a fence
chosen to preserve any markup in the note. Use the structured JSON export for
earlier revisions, corrections, review history, integration metadata and audit
records. The Markdown archive includes no active links to rejected, deleted or
outdated evidence. Links and note contents are read in one owner-scoped snapshot.

`GET /api/export/markdown` is authenticated, rate-limited and `no-store`. The
archive and its uncompressed documents are both limited to 8 MiB. The snapshot
can include up to 10,000 notes and inspect up to 20,000 relationship rows, with
batched reads and the existing 20-second overall read budget. The API only
returns an attachment after assembling a complete archive. A transport error or
incomplete API response prevents the browser from starting the download.
Downloaded copies stay under the owner's control.

## Remaining production blockers

Verify owner and device admission, role grants, storage protection, backup
freshness, restore and deletion reconciliation on the personal installation.
Check physical mobile and assistive technology behavior, large-account export,
and provider settings if processing is enabled. Uploads remain deferred until
object cleanup has been implemented and verified.

### Capture-local review order

Direct and carried review decisions remain immutable owner history. Their internal positive `review_order` is assigned while holding the capture lock, so carry uses serialized event order rather than transaction-start timestamps. Migration 007 backfills ordering metadata without changing original review fields, and restores the immutable-update trigger in the same migration transaction. Prior commit order cannot be recovered from old timestamps; that historical limit is explicit. The ordering value is local to an owner's capture and may appear in that owner's machine-readable export; it is not a global activity counter or new user-approval version. Deletion still cascades through the existing memory-review foreign keys. API/processor upgrades must be coordinated with migrations 006/007 because omitted order values fail closed.

### Notebook runtime schema

Migration 011 adds the revision table and provenance fields. Apply the migration
and [least-privilege role delta](../infra/personal/notebook-grants.sql) before
starting the new API and processor. Coordinate API and processor versions so old
workers cannot claim jobs for edited text. Existing backup roles with default read
privileges include the table. The disposable restore drill verifies a kept note's
original and revision and removes a later-deleted note and its revision.

Migration 012 stores generated organization separately from owner title, tags and
collection dismissals. Reads project generated values only when the note version
and correction generation still match. Owner overrides remain effective across
revisions and processing runs. JSON v1 adds `noteOrganization` for the current
generated projection and `noteOrganizationOverrides` for owner choices, including
empty tag overrides and dismissed collection IDs. Both are owner-scoped.

Apply migrations 011 and 012 before the matching runtime. The
[notebook grants](../infra/personal/notebook-grants.sql) enable reads and owner
choices with processing disabled. Enable generated-organization writes only with
the [processing grants](../infra/personal/processing-grants.sql) and the existing
processing opt-in. Backups can contain metadata until operator retention expires.

### Grounded note relationships

Migration 013 stores a stable note pair, references to the two supporting memory
passages and append-only owner reviews. A rejection applies to the pair through
reprocessing and edits. Confirmation carries while the same evidence basis is
still current. Undo restores the prior applicable decision. Rejected relationships
have their own paginated list and require explicit undo before returning to
active suggestions. Current reads require
both endpoint revisions and correction generations to remain eligible. Deleting
either note cascades through the pair and its reviews. Structured JSON adds
`noteRelationships` for the current projection and `noteRelationshipReviews` for
review history. Existing `relationships` remains the legacy memory-edge section.
Apply migration 013 and the updated notebook and processing role grants before
starting matching runtimes. The API role records reviews and the processor role
writes generated links. Historical backup retention remains as documented above.
