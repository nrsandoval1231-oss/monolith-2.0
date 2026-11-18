# Your memories belong to you

This policy documents implemented behavior and operational limits. It is not a
claim that production storage, backups or R2 have been provisioned. It accompanies
the canonical PRD; it does not replace it. No new service or dependency is needed.

## Originals, interpretations and corrections

A capture's original text, source and capture/save timestamps are immutable.
A user interpretation is a separate note linked to that capture. Saving creates
an append-only version with a stable UUID, increasing version number, server
correction timestamp and `author: user`. An empty version clears the current
interpretation while keeping its history. To restore an older version, copy it
into a new version. Inspect history from the original's detail view.

Optimistic version checks prevent overwriting another session's interpretation.
Retry keys make ambiguous correction requests safe to repeat. User notes are not
model observations or evidence quotations. Generated interpretations live in the separate `memories` table with exact
source spans/hashes, model/processing version and unreviewed status. PR #4 adds
opt-in processing and source-grounded hybrid recall. A latest user correction
invalidates older extraction revisions immediately; its new processing job is
queued transactionally. Ordinary basic search still matches original text only.
User-authored notes and AI interpretations remain separate and inspectable.

## Active PostgreSQL deletion

DELETE is an owner-scoped transaction. It locks the original, reserves its
submission key in a content-free tombstone, schedules any future object cleanup
intents, deletes the source and cascades its corrections, artifacts, processing
jobs and interpretation records, embeddings, human reviews and both relationship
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

Working drafts live in per-tab session storage. The latest recovery copy is in
local storage, scoped to the authenticated subject. Both are unencrypted. They
survive reloads; after several unsaved tabs close, only the latest local recovery
copy is restored. The shared local copy holds only the most recent draft across
tabs; a tab whose unsaved draft is no longer that copy asks before it is closed.
That prompt cannot protect against a browser crash, an OS kill or a mobile
tab discard. Confirmed saves clear only their matching submission.

Deleting a capture clears matching submission keys from this tab and the shared
recovery copy; a content-free BroadcastChannel notification invalidates matching
open-tab drafts and saved detail/list views. On app entry, recovered draft keys
are reconciled against owner-scoped server tombstones. A late submission still
gets 410 and clears its stale draft. Unrelated unsaved thoughts are preserved.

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

**Gate 1 backup (owner decision D015, 2026-11-17): free daily encrypted backup plus
Neon's 6-hour history.** Expect up to 24 hours of loss after a total failure, less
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

Superseded by the above for Gate 1; the earlier staging selection follows.

**Selected for private staging (owner decision, 2026-11-16): the Neon Free plan's
6-hour history window, with no snapshots.** This records a choice, not a
verification. Before real personal data is deployed the operator must still record
encryption/access controls and provider commitments, and show evidence of a
recovery test. Do not claim a period in application code.

- **Coverage:** Neon's history window (point-in-time "instant restore") on the root
  branch `production` of project `monolith-preflight`. The Free plan keeps 6 hours of
  history, capped at 1 GB of changes (Neon documentation, read 2026-11-16). No manual
  or scheduled snapshots exist and no schedule is configured.
- **Deletion expiry:** a deleted capture or derived memory may remain restorable from
  history for up to about 6 hours after deletion. Neon's behavior beyond that window
  has not been verified here; obtain it from Neon rather than assuming it.
- **Recovery consequence:** a mistake or data loss noticed after the window cannot be
  restored by Neon. The only longer-lived copy is the owner's own JSON export, which
  Monolith cannot revoke or delete (see Personal JSON export below). Changing plan or
  window changes this paragraph; update it in the same change.
- **Tested:** on 2026-11-16 a scratch branch was created from a past point in time and
  the SQL reconciliation below was run on it (`tests/evidence/deploy/restore-drill.txt`).
  Coverage was partial: no memories or embeddings existed, and a full restore over
  `production` was not attempted.
- **Not done:** access to restore (project ADMIN) and encryption terms have not been
  reviewed.

Deleting active data does not expire backups. Never expose a restored database
until deletions since the backup snapshot have been reapplied and verified,
including tombstones that prevent old submissions from returning. This project
does not implement an external deletion journal or automate backup reconciliation.
Manual post-restore reconciliation (the only mechanism; there is **no deletion
journal**, so the live database's `capture_tombstones` and pending
`object_deletion_tasks` are the sole record of what was deleted since a snapshot):

1. Before restoring, copy the live tombstone rows (`owner_id`, `capture_id`,
   `idempotency_key`, `object_cleanup`, original `deleted_at`) and pending object
   tasks to an operator-kept file. They hold no memory text. **This list exists only
   if it is exported regularly (or before every planned restore).** If the live
   database is lost with no recent export there is no record, and every deletion
   since the snapshot comes back. Tombstones also cascade from `users` (migration
   003), so deleting an owner erases that owner's deletion record; keep the list
   for as long as any snapshot older than those deletions exists.
2. Restore to a scratch database only, never over live and **never reachable by the
   app, including writes**. Reconciliation must finish before the restored copy takes
   any write: a stale offline retry creates a new capture id under the same
   idempotency key, so an id-based delete misses it and the tombstone insert still
   succeeds.
3. For each kept row (creating the `users` row first if that owner was created after
   the snapshot): delete every capture matching its `capture_id` **or** its
   `(owner_id, idempotency_key)` through the application delete path
   (`LifecycleRepository.delete`, which writes object tasks, tombstone and audit and
   cascades memories, embeddings, relationships, reviews and jobs), not a raw
   `DELETE`. Then make sure the tombstone exists with the original `capture_id`,
   idempotency key and `deleted_at` (`ON CONFLICT DO NOTHING`), and restore the
   pending object tasks. The application delete path stamps the tombstone with the
   deleted capture's own id and the reconcile time, so when a stale retry created a
   new capture id, `UPDATE capture_tombstones` to set the original `capture_id` and
   `deleted_at` (the drill does exactly this). The tombstone is what makes a stale
   retry return 410.
4. Verify before exposure: the listed captures and their derived rows are absent;
   `captures` joined to the kept list on `(owner_id, idempotency_key)` returns
   nothing; every kept tombstone is present; and re-submitting each deleted key
   returns 410.

Without step 3 a capture deleted after the snapshot reappears with its derived
data, and a capture created and deleted after the snapshot has no tombstone, so a
stale retry would be accepted. `npm run test:restore-drill` demonstrates both gaps
and the fix on a throwaway database (see
`tests/evidence/staging-gates/README.md`); it does not prove any provider's
backup, PITR or retention behavior.

A tested retention/recovery mechanism is a production blocker, not a delivered
guarantee. The existing container restart test proves local persistence and
reconnection, not backup restoration or secure backup erasure.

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

## Remaining production blockers

Live Access/Hyperdrive/edge/model verification; correct least-privilege grants for
the new tables; actual database TLS/encryption; operator-selected backup period and
restoration/deletion reconciliation; large-account export procedure; physical
mobile/accessibility testing. Before future uploads, add verified R2 cleanup.
No merge, deployment or production infrastructure change is authorized by this PR.

### Capture-local review order

Direct and carried review decisions remain immutable owner history. Their internal positive `review_order` is assigned while holding the capture lock, so carry uses serialized event order rather than transaction-start timestamps. Migration 007 backfills ordering metadata without changing original review fields, and restores the immutable-update trigger in the same migration transaction. Prior commit order cannot be recovered from old timestamps; that historical limit is explicit. The ordering value is local to an owner's capture and may appear in that owner's machine-readable export; it is not a global activity counter or new user-approval version. Deletion still cascades through the existing memory-review foreign keys. API/processor upgrades must be coordinated with migrations 006/007 because omitted order values fail closed.
