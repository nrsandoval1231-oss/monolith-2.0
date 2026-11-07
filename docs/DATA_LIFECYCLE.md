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
model observations or evidence quotations. Future model interpretations remain in
the separate `memories` table with model/prompt/source provenance. None are
created by this milestone. Basic search currently matches original text only;
user notes are included in exports/history, not semantic or keyword recall.

## Active PostgreSQL deletion

DELETE is an owner-scoped transaction. It locks the original, reserves its
submission key in a content-free tombstone, schedules any future object cleanup
intents, deletes the source and cascades its corrections, artifacts, processing
jobs and interpretation records, then inserts a metadata-only audit event. If
any step fails, all steps roll back. Originals and histories are absent from
subsequent detail/search/pages/exports whose snapshot starts after deletion.
An already-running export may reflect its earlier snapshot.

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
copy is restored. Confirmed saves clear only their matching submission.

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

New embeddings/relationships/derived tables must preserve composite owner FKs,
reference their sources with deletion cascades, and be included in the export and
deletion tests before enablement. External indexes require transactional cleanup
intents and verified consumers. Recheck tombstones/source existence before any
future asynchronous write. No embeddings or relationship engine is implemented.

## Backups and deployment gate

**The backup retention period is UNSET and must be selected by the operator
before real personal data is deployed.** Record the numerical period, coverage
of WAL/PITR/replicas/snapshots, encryption/access controls, deletion expiry,
restoration procedure and evidence of a recovery test. Obtain infrastructure
provider commitments rather than claiming a period in application code.

Deleting active data does not expire backups. Never expose a restored database
until deletions since the backup snapshot have been reapplied and verified,
including tombstones that prevent old submissions from returning. This project
does not implement an external deletion journal or automate backup reconciliation.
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
- `relationships`, `embeddings`: empty arrays with explicit false capability
  flags because neither feature exists. No invented relationships or evidence.

Owner IDs and internal submission keys are omitted. IDs are stable across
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

Live Access/Hyperdrive/edge verification; correct least-privilege grants for the
new tables; actual database TLS/encryption; operator-selected backup period and
restoration/deletion reconciliation; large-account export procedure; physical
mobile/accessibility testing. Before future uploads, add verified R2 cleanup.
No merge, deployment or production infrastructure change is authorized by this PR.
