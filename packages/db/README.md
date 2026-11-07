# Database

PostgreSQL 17 + pgvector. Apply ordered SQL migrations with `npm run db:migrate`.
The runner holds an advisory lock and commits migration records and schema
changes transactionally; rerunning is safe. pgvector is installed but unused.

`CaptureRepository` accepts server-verified owner IDs. Every query is scoped by
owner, and `(owner_id,idempotency_key)` is unique. Insert/replay, conflict checks
and metadata-only audit events are transactional. Immutable-source triggers
prevent editing original text, source, identity or timestamps. Composite foreign
keys keep derived records under the source's owner. Runtime DB credentials must
be private to the API; browsers never connect to PostgreSQL. This slice does not
claim row-level security for arbitrary direct SQL clients.

`users`, `captures`, `audit_events` are active. `artifacts`, `processing_jobs`,
`memories` are initial storage contracts only. No queue, model or upload handler
populates them. Interpretation rows carry source hash, span, evidence kind,
model/prompt versions, confidence and review state, separately from originals.
Relations/embeddings are deferred until grounded processing is implemented.

Capture sort timestamps use millisecond precision to match serialized cursor
precision, preventing pagination gaps. User capture timestamps are preserved
separately from server save time. Local Docker storage is for development only;
production TLS, encryption at rest, backup retention and recovery are operator
responsibilities and have not been provisioned or validated here.

Migration 003 adds active `corrections`, `capture_tombstones` and cleanup-intent
contracts in `object_deletion_tasks`. Audit metadata now survives source deletion.
Corrections are immutable append-only rows; their history cascades on deletion.
Tombstones retain no content/hash and reserve deleted submission keys. A shared
advisory transaction lock serializes capture retries and deletion. Row locks and
optimistic version checks serialize correction/deletion races.

`LifecycleRepository` owns deletion/corrections; `ExportRepository` uses one
repeatable-read read-only transaction, bounded cursor reads and a bounded complete
JSON response. No export file or public URL is stored server-side. Future object
cleanup tasks are not a running deletion service. See
[retention, recovery and export contracts](../../docs/DATA_LIFECYCLE.md).

Migrations 004/005 add durable processing leases, global source request ordering,
structured candidate metadata, pgvector embeddings, suggested relationships,
append-only human reviews and content-free model-usage reservations. The processor
rechecks current owner/source/correction/lease/generation before publishing.
History is retired, not overwritten; all content derivatives cascade on deletion.
Usage reservations survive source deletion, contain no source text and remain
owner-scoped. Model budgets are reserved before provider calls outside transactions.

Hybrid recall validates source hashes/spans independently of rank. Full-text,
vector/model/dimension, entity, temporal and bounded confidence signals are used;
no retrieved model interpretation is silently a verified user fact. No recall
cache exists. Export includes the new owned tables under its original limits.
Worker rollout, grants, pricing and live-provider limits are documented in
`docs/MEMORY_INTELLIGENCE.md` and `infra/cloudflare/README.md`.
