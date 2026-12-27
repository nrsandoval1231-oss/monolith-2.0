# Your memories belong to you

This policy documents implemented behavior and operational limits. It is not a
claim that production storage, backups or R2 have been provisioned. It accompanies
the canonical PRD; it does not replace it. No new service or dependency is needed.

## Originals, interpretations and corrections

A capture's first saved text, source, capture time and first save time are immutable.
Version 0 is the capture itself, including all existing text captures. Web notes append
owner-authored versions in `note_revisions` under the same capture ID. Each version
has a server save time and its previous version number is implicit. The API compares
the expected version under the capture lock. An exact retry returns that operation's
version and save time, even if a later revision exists. A competing write returns 409.
Restoring a first or earlier version saves its text as a new revision of the same note.

Recents and keyword search read the current owner text directly from PostgreSQL.
The browse cursor orders by latest save time and capture UUID. Keyword search covers the
current text, the effective title and the effective tags. It returns notes holding the whole
query as written first, then notes holding every word in any order, each group newest first.
Matching is literal and case-insensitive (wildcard characters are ordinary text) and does not
require an interpretation or a model. A result opens at the matching text of the version
searched; a match found only in a title or tag opens the note.

An interpretation correction is separate. It has a stable UUID, version, server
correction timestamp and `author: user`. An empty correction clears the current
interpretation while preserving history. Previous corrections remain visible after a
note edit. Corrections contribute to new evidence only when they apply to the
current note version. A correction made for an earlier version is shown as unused;
**Use for this version** appends it again as a new correction of the current version,
and is refused if the note or its corrections changed in the meantime. Nothing reapplies
it automatically. Without a written answer, a current correction is returned as its own
passage labelled as the owner's correction, it accompanies any matching passage of the note
it corrects, and that passage is marked as corrected.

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
`410 capture_deleted` response clears its matching draft. The list of recoverable drafts
also asks the server whether each draft's note was deleted. Such a draft is labelled, its
text is hidden until asked for, and it is removed only when the owner chooses. Generic missing-resource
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

## Future R2, embeddings and relationships

No upload or R2 deletion consumer exists. Artifact rows and any source object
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

## Backups and deployment gate

**Historical hosted staging backup arrangement (owner decision D016, 2026-11-22; it extends the 2026-11-16 Neon-only choice):**

This arrangement is not connected to the separate Windows personal deployment. The personal database, daily encrypted archive, hourly protected deletion ledger, and restore path are documented in [Windows personal deployment](PERSONAL_DEPLOYMENT.md) and [disaster recovery](DISASTER_RECOVERY.md). Do not use the staging resources or credentials to reconstruct the personal notebook.

1. **Neon's history window** (point-in-time "instant restore") on the root branch `production` of project
   `monolith-preflight`: **6 hours on the Free plan**, capped at 1 GB of change history (Neon documentation, read
   2026-11-22). Paid plans keep longer (Launch up to 7 days); a plan change alters this paragraph and must update it
   in the same change. No manual or scheduled Neon snapshots are used.
2. **Nightly dumps taken from a VPS** (`infra/vps/`, runbook `infra/vps/README.md`): `pg_dump` over a direct
   connection with a read-only role, a client of the same major version as the server, one consistent snapshot,
   compressed, dated, encrypted to a public key, mode 600. **30 days of dumps are kept; older ones are deleted
   automatically** (after a new dump succeeds, never below 3 dumps).

This records choices, not verified recovery. Do not claim a period in application code.

- **Deletion expiry (plainly):** deleting a capture removes it from active data immediately, but **a deleted memory
  remains in backups for up to 30 days** (in every nightly dump taken before the deletion, until that dump expires;
  **longer while backups are failing**, because expired dumps are pruned only after a new dump succeeds and the newest
  three are always kept, so a run of failures leaves old dumps in place until it is fixed; the `backup` service reports
  `unhealthy` when no dump is under 36 hours old)
  and in Neon's history for up to about 6 hours. Neon's behavior beyond its window has not been verified here; obtain
  it from Neon. Nothing here erases a backup early. A restore therefore must re-apply deletions before use (below).
- **Recovery consequence:** a mistake noticed within the Neon window is best undone with Neon's history, which carries
  writes and deletions only up to the chosen moment. **Rewinding to a past moment also rewinds the deletion record:**
  a capture deleted after that moment returns, without its tombstone. An instant restore therefore follows the same
  rule as a dump restore: export the deletion record first (`export-tombstones`), keep the app and processor stopped,
  re-apply every recorded deletion and verify before reconnecting. The automated `reconcile` refuses a database it
  did not create, so for an instant restore this is a manual procedure (`infra/vps/README.md`, "Backups"). A dump is a point in time: a restore from it loses everything
  written after it except deletions that the deletion record re-applies (new captures, corrections and reviews are
  not recoverable from it). Beyond 30 days nothing but the owner's own JSON export remains, which Monolith cannot
  revoke or delete (see Personal JSON export below).
- **Confidentiality:** dumps contain private capture text. They are written mode 600 in a mode 700 directory and
  are encrypted with `age` to a public key; the VPS holds only the public key, and the private key is kept off the
  VPS by the owner. Unencrypted dumps are refused unless explicitly enabled. Disk or provider-level encryption on
  the VPS has **not** been reviewed.
- **Neon dump quirk:** a real Neon dump carries `ALTER ... SET (pg_attver=N)` column options that ordinary PostgreSQL
  rejects (found by the earlier staging restore drill, below). `infra/vps/restore.ts` removes exactly those lines, reports
  the count, rolls back on any other load error, and the drill covers both.
- **Tested locally:** `npm run test:restore-drill` and `tests/vps-backup.test.ts` run the shipped scripts against a
  throwaway PostgreSQL with synthetic data (receipt: `tests/evidence/backup-restore/`). On 2026-11-16 a scratch Neon
  branch was restored from a past point in time and manually reconciled (`tests/evidence/deploy/restore-drill.txt`);
  that coverage was partial (no memories or embeddings, no full restore over `production`).
- **Not done:** a live dump from Neon, a restore of a live dump, the backup role on the real database, VPS disk/provider encryption, key custody and access (project ADMIN) review.

Deleting active data does not expire backups. Never expose a restored database until deletions since the dump have
been re-applied and verified, including the tombstones that prevent old submissions from returning. There is **no
external deletion journal**: the live database's `capture_tombstones` and pending `object_deletion_tasks` are the
sole record of what was deleted since a dump. Reconciliation is automated by `infra/vps/restore.ts`
(`restore` and `reconcile`, sharing `infra/vps/reconcile.ts` with the drill):

1. **The deletion record.** One consistent snapshot (a single repeatable-read transaction; its timestamp is the transaction
   start, never later than the snapshot). Read from the live database through the read-only backup role (`--live-from-env`), or
   loaded from a file made earlier with `export-tombstones` (ids, keys and dates only, no memory text). **If the live
   database is lost and there is no recent file, every deletion since the dump comes back.** Tombstones also cascade
   from `users` (migration 003), so deleting an owner erases that owner's deletion record; keep an exported file for as
   long as any backup older than those deletions exists.
2. **Restore into a new, empty database only,** never over live and never reachable by the application. The tool
   refuses a non-empty target and a target equal to the live database (same host and database), and loads the dump in
   one transaction. Reconciliation finishes before anything can write: a stale offline retry creates a new capture id
   under the same idempotency key, so an id-based delete misses it and the tombstone insert still succeeds.
3. **Reconcile.** For each recorded tombstone (creating the `users` row first if the owner was created after the dump)
   delete every capture matching its `capture_id` **or** its `(owner_id, idempotency_key)` through the application
   delete path (`LifecycleRepository.delete`, which writes object tasks, tombstone and audit and cascades memories,
   embeddings, relationships, reviews and jobs), then set the tombstone's original `capture_id` and `deleted_at`
   (insert it when absent) and restore pending object tasks. Idempotent.
4. **Verify,** content-free: no listed capture, memory, embedding or job remains (other derived tables follow by
   foreign-key cascade), `captures` joined to the record on `(owner_id, idempotency_key)` returns nothing, and every
   tombstone is present. The tool prints `SAFE TO USE (relative to the deletion record exported at X)` (exit 0) only
   then. That is proof against the record it was given, **not** against deletions made after the record was exported:
   the tool refuses a record that is not at least 60 seconds newer than the dump and warns about one older than 24 hours or empty, but cannot know
   about newer deletions. A restore without a record (`--no-tombstones`) exits 3 and is not safe.
5. **Guards.** `reconcile` changes only a database that `restore` itself created (it leaves a
   `monolith_restore_marker` table, which the live database never has), so it cannot be pointed at the live database
   under any name or address; `restore` refuses a non-empty target. Remote connections must say
   `sslmode=verify-full`. The dump's `.sha256` file is checked to catch damage in transfer. It does **not** stop a
   substituted dump: the VPS holds the public encryption key, so anyone who can write to the dump directory can create a
   valid-looking dump and checksum. Treat write access to that directory as sensitive, and compare a dump's checksum
   with one recorded off the VPS when it matters.

The drill records three KNOWN GAPs of a plain restore and checks that reconciliation closes each: a capture deleted
after the dump reappears with its derived data; a capture created and deleted after the dump has no tombstone, so a
stale retry of its key would be accepted; and a stale retry written before reconciliation creates a new capture id under
the deleted key. It also covers the pending object-task path and a positive control that the verifier flags an
unreconciled copy. It does not prove any provider's backup, PITR or retention behavior.

A tested retention/recovery mechanism on the real infrastructure is a production blocker, not a delivered guarantee.
The existing container restart test proves local persistence and reconnection, not backup restoration or secure
backup erasure.

### Earlier backup arrangements (superseded by D016, retained for the evidence they hold)

**Gate 1 backup (owner decision D015, 2026-11-17): free daily encrypted backup plus
Neon's 6-hour history.** _Superseded for alpha by D016 (above); `infra/backup/` and its `npm run backup*` scripts remain in the repository, unscheduled, and its real staging drill below is retained as evidence._ Expect up to 24 hours of loss after a total failure, less
(down to the 6-hour window) when Neon's history can still serve the restore point.
A deleted capture can remain in a retained backup for up to 14 days; restore-check
re-applies deletions before any restored copy is used.

- `npm run backup`: `pg_dump -Fc` of the staging database, encrypted (AES-256-GCM,
  scrypt key) with `BACKUP_PASSPHRASE`, written to `BACKUP_DIR` (an absolute folder
  outside the repo; the script refuses a folder inside it), verified decryptable and
  a valid archive before it counts, newest 14 kept. pg_dump comes from PATH or the
  pinned `pgvector/pgvector:pg17` Docker image. Never prints secrets.
- `npm run restore-check`: decrypts the newest backup, restores into a local scratch
  database (`RESTORE_SCRATCH_URL`, localhost, name ending `_scratch`, dropped
  afterwards), reads the content-free tombstone and pending object-task record from
  the live database (read-only), re-applies every deletion through the application
  delete path, and verifies that nothing deleted survives and every tombstone is
  present with its original `deleted_at`. It reports how many captures would have
  reappeared without that step.
- Private settings live in `%USERPROFILE%\.monolith-backup.env` (outside the repo):
  `BACKUP_DATABASE_URL` (Neon direct URL of a role that can read every table),
  `BACKUP_PASSPHRASE` (16+ characters), `BACKUP_DIR`, `RESTORE_SCRATCH_URL`. Keep the
  passphrase also in the owner's password manager: a backup without it is
  unrecoverable. The env file and the backup folder should not be synced to the
  same place.
- Schedule: `npm run backup:schedule` creates a per-user Windows task at 03:00 local
  time (output appended to `%USERPROFILE%\monolith-backup.log`). Remove with
  `schtasks /Delete /TN MonolithStagingBackup /F`. The computer must be on; a missed
  day widens the loss window and is visible as a missing file.
- Neon metadata: a Neon dump carries Neon-only `ALTER COLUMN ... SET (pg_attver=N)` lines that
  ordinary PostgreSQL rejects. restore-check removes exactly those lines, reports the count
  in its receipt (186 on 2026-11-18), and loads everything else with `ON_ERROR_STOP`. Any other
  difference fails the check.

The earlier staging selection follows.

**Selected for private staging (owner decision, 2026-11-16): the Neon Free plan's
6-hour history window, with no snapshots.** This records a choice, not a
verification. Before real personal data is deployed the operator must still record
encryption/access controls and provider commitments, and show evidence of a
recovery test. Do not claim a period in application code.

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
- `noteRelationships`: current links between notes. A link that is no longer current but
  has owner reviews is also listed, with `current: false` and without its rationale, so
  review history never points at a missing link. Deleting either note removes both.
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
time and current revision number. Its filename is
`YYYY-MM-DD-<title>-<short-id>.md`: the UTC capture date, the current effective title
(or first line) reduced to letters, numbers and hyphens in any script and cut to 100 bytes,
`untitled` if nothing remains, and the first eight characters of the note ID. Notes whose
names would differ only in letter case use the full ID. Because the name follows the title,
it can change between exports when the note or its title changes; the ID inside the file
does not. The heading and link labels use the current effective title.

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

Live Access/Hyperdrive/edge/model verification; correct least-privilege grants for
the new tables; actual database TLS/encryption; operator-selected backup period and
restoration/deletion reconciliation; large-account export procedure; physical
mobile/accessibility testing. Before future uploads, add verified R2 cleanup.
No merge, deployment or production infrastructure change is authorized by this PR.

### Capture-local review order

Direct and carried review decisions remain immutable owner history. Their internal positive `review_order` is assigned while holding the capture lock, so carry uses serialized event order rather than transaction-start timestamps. Migration 007 backfills ordering metadata without changing original review fields, and restores the immutable-update trigger in the same migration transaction. Prior commit order cannot be recovered from old timestamps; that historical limit is explicit. The ordering value is local to an owner's capture and may appear in that owner's machine-readable export; it is not a global activity counter or new user-approval version. Deletion still cascades through the existing memory-review foreign keys. API/processor upgrades must be coordinated with migrations 006/007 because omitted order values fail closed.

### Notebook runtime schema

Migration 011 adds the revision table and provenance fields. Apply the migration
and [least-privilege role delta](../infra/cloudflare/notebook-grants.sql) before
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

Migration 021 adds the owner's collection memberships and collection names to the
same override row (`added_collections`: collection ID, kind, label, and the owner's
name when renamed). They apply without regard to processing state, so they survive
edits, reprocessing and different machine wording. Renaming a collection also keeps
the notes then in it as owner memberships. A name is stored on those memberships, so
it is forgotten when the last such note is deleted. Deleting a note removes its
memberships with the row. JSON export carries them in `noteOrganizationOverrides`.

Apply migrations 011, 012 and 021 before the matching runtime, then the notebook and
processing grants: owner choices cannot be saved until the API role may update
`added_collections`, and publication reads `reviewed_note_relationships`. The
[notebook grants](../infra/cloudflare/notebook-grants.sql) enable reads and owner
choices with processing disabled. Enable generated-organization writes only with
the [processing grants](../infra/cloudflare/processing-grants.sql) and the existing
processing opt-in. Backups can contain metadata until operator retention expires.

### Grounded note relationships

Migration 013 stores a stable note pair, references to the two supporting memory
passages and append-only owner reviews. A rejection applies to the pair through
reprocessing and edits. While both quoted passages remain word for word in the
current notes, a confirmed or rejected link keeps its type, direction and evidence
identity, whatever a later run would suggest; processing moves it onto the current
passages, copying a quoted passage into the new interpretation set when extraction
bounded the text differently (unless the owner rejected that interpretation). If a
quote is gone the link is no longer shown as confirmed; the decision is retained and
applies again if the words return before another link replaces the stored one. Undo restores the prior applicable decision. Rejected relationships
have their own paginated list and require explicit undo before returning to
active suggestions. Current reads require
both endpoint revisions and correction generations to remain eligible. Deleting
either note cascades through the pair and its reviews. Structured JSON adds
`noteRelationships` for the current projection and `noteRelationshipReviews` for
review history. Existing `relationships` remains the legacy memory-edge section.
Apply migration 013 and the updated notebook and processing role grants before
starting matching runtimes. The API role records reviews and the processor role
writes generated links. Historical backup retention remains as documented above.

## Note answers

Applies when `RECALL_NOTE_ANSWERS=true`; the default is off (D026).

**Sent to the configured model at indexing time:** each current note's text (with its
latest correction) to the embedding endpoint. **At question time:** the question and previous
question to the embedding endpoint and to a call that imagines notes that could answer it
(those are embedded too); then one line of the closest notes and of each further candidate
note, 28 to a call, so that the model names the ones worth reading; then the question with the
relevant sentences of the gathered notes to write the answer (made a second time without
reasoning if the first attempt fails or will not fit). No note id is sent. When the answer is
empty or its first sentence cannot be checked, one retry may repeat the search and the listing
of notes, and sends the sentences that could not be checked, with their missing values, to the
answer call. Names and identifiers that connect notes are kept in the server process's memory
for up to 20 owners; a deletion or edit replaces them at that owner's next question, not at once,
and they end with the process. They are never stored. Rejected statements are handled as described below. A local model keeps this
on the machine.

**Stored:** `note_passages` holds offsets and vectors, no text. `note_index_attempts`
holds counts and times for failed indexing, no text or error detail. Both are deleted
with their note by cascade, are not part of JSON or Markdown export, and are included
in database backups until those expire; both can be regenerated, so a restore needs
neither.

**Rejected statements.** A sentence that is mostly a rejected statement is left out of
what the model is sent. A longer sentence that contains one and says more is still sent
and may be quoted as a source for something else; a claim that restates the rejected
statement is dropped. A claim with another figure or day in its place is not a
restatement, and nothing is refused once an edit has removed the rejected words. A
rejection stays with the note across versions until the owner changes the review: writing
the same words again in a new version does not undo it. Matching passages shown without a
written answer leave out any passage containing it. The original note is unchanged and
note search still finds it (needs owner confirmation, D026).

**Enable:** apply migrations 020 and 022, then the
[processing grants](../infra/cloudflare/processing-grants.sql) for both roles, then
start the matching API and worker with the flag. **Roll back:** unset the flag and
restart; recall returns to extracted memories. The two tables may stay, and earlier
code ignores them.
