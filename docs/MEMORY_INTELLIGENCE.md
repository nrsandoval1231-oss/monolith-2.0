# Memory intelligence: operation and trust

This is the implemented PR #4 boundary, not a claim of live-model quality or a
production deployment. Existing PostgreSQL, pgvector, fetch, Zod, Hono and React
cover it; no queue/vector service, model SDK, graph database or analytics was added.
Canonical intent remains in the PRD. The evaluation document records actual
fixture measurements separately from this operational contract.

## Run and verify

Run the normal local setup, `npm ci`, then `npm run db:migrate`. Apply migrations
with workers stopped; restart the API/worker on matching code and model versions.
Processing defaults to **disabled**, preserving ordinary capture/search/lifecycle.

```sh
# Explicit synthetic corpus; not a general local AI model.
MEMORY_MODE=fixture npm run dev:intelligence
# Or separate processes with matching env/owner/version:
MEMORY_MODE=fixture npm run dev
MEMORY_MODE=fixture npm run worker
# Drain at most two owner jobs once:
MEMORY_MODE=fixture npm run worker:once
```

`--once` prints `{"processed":N,"failed":[...]}`. `processed` counts claimed
attempts, not successes; `failed` carries the content-free error code of each
failed attempt.

The API remains on localhost:5173/8787 by default. Worker owner defaults to the
explicit DEV_USER_ID only in development; production requires PROCESSOR_OWNER_ID.
Fixture mode supports only the nine exact synthetic strings in
`packages/memory/src/fixtures.ts`; other sources fail safely with an inspectable
processing status rather than inventing extraction. The interface labels fixture
mode. Fixtures never contact a provider and their zero external cost is not a
live token/cost measurement. Do not use them as a real-data pilot.

```sh
npm run verify
npm run test:retrieval
npm run test:browser                 # all prior capture/lifecycle regressions
npm run test:browser:intelligence    # isolated fixture servers, real API/worker/DB
npm run test:intelligence:acceptance # real HTTP APIs, persisted data, restart proof
npm run format:check
npm audit --omit=dev
```

The API acceptance command uses the protected `_test` database and two actual
HTTP Hono instances with distinct server-verified development identities. It
captures the three exact Monolith statements, drains the durable worker, recalls
with citations, deletes the direction source while a reprocess is pending, checks
derivative exclusion and foreign-owner denial, restarts PostgreSQL, and compares
surviving evidence. No UI response or database result is mocked. The configurable
model itself is the authorized deterministic fixture adapter. Browser intelligence
checks use ports 5273/8887 and the dedicated `intelligence-fixture` identity; the
ordinary application/browser suite remains separate. Restart commands briefly
restart the local Docker database, never a production instance.

## Pipeline and durable work

Opted-in capture creation inserts a job in the same transaction as the original.
A correction queues a new source revision, under the API's current processor
version when the API has processing configured (otherwise the latest requested
version). Existing captures can be explicitly processed from source detail. Jobs
are owner-scoped PostgreSQL rows, claimed with SKIP LOCKED and a short advisory
transaction lock. Global owner concurrency is at most two across worker instances;
a local batch processes at most two sequentially. No database transaction stays
open during provider calls.

Jobs carry source revision, global per-source request generation, version,
attempt count, availability time, lease token and 90-second lease expiry. There
are at most three automatic attempts with a five-second retry delay. Daily quota
exhaustion (`model_quota_exceeded`) instead defers the job to the next database-day
boundary (`date_trunc('day', now())` in the database session time zone) without
consuming an attempt; a single request that can never fit the daily budget fails
with `model_request_over_budget`. Expired leases are recovered on subsequent ticks.
The worker CLI exits 1 after logging `memory_worker_processing_disabled` when
processing is disabled or unconfigured (a Cloudflare scheduled run only logs it),
so `dev:intelligence` needs `MEMORY_MODE=fixture` or a real provider. Providers have an explicitly configured
HTTP timeout at most 30 seconds; processing also bounds adapter waits at 35 seconds.
Model failure never removes an original. New requests have owner-scoped retry
keys; exact retries return their original job. Explicit reprocessing creates a
new generation while preserving previous interpretations/reviews.

Processor versions are opaque identifiers and are never compared lexically.
A worker claims its current version by default. Before upgrading, explicitly set
`PROCESSING_COMPATIBLE_VERSIONS='["the-exact-previous-version"]'` on the upgraded
worker/API configuration after approving those predecessor inputs for the new
adapter. The JSON array is limited to 32 nonempty version strings. Compatible
pending/retry jobs are atomically adopted under the worker's actual version,
without replacing their ID, generation, source revision or retry key. This also
drains corrections queued with the predecessor version before any new reprocessing
request. Old workers cannot claim new-version requests unless an operator wrongly
explicitly lists those versions as compatible. Unlisted versions remain untouched;
inspect the queue and approve predecessors rather than assuming string ordering.
Stale source revisions, superseded generations and invalidated leases finish
terminally with their real attempt count. Generation/source checks run before
model calls and again under the publication transaction, so a race cannot revive
stale evidence; invalidated jobs do not repeatedly consume quota.

Before publishing, completion locks the original, rechecks latest correction,
lease token/expiry and newest generation **across processing versions**. A stale
or deleted source cannot publish. A new model version cannot be overwritten by
an older blocked worker. Successful publication retires old candidates and stores
new UUIDs, exact source spans/hash, extraction time, processing/model version,
confidence, attribution, type, subject/property classification and embeddings.
Interpretation history is retained while its source exists.

## Provenance and evolving knowledge

Provider data is untrusted. Candidate count is at most eight; kinds, dimensions,
finite vectors, confidence, Unicode code-point ranges and supporting references
are validated. Generated memory content comes from an exact source slice, not
unverifiable provider prose. Original/correction text and SHA-256 remain the
attribution anchor. Unsupported entity names and subjects are stripped. Questions,
short-lived conversation, speculation and direct AI instructions are filtered;
quoted/reporting context cannot silently become an owner assertion.

Every new candidate is **unreviewed**, including high-confidence ones, except
when reprocessing re-extracts a claim the owner already decided (below). Confidence
is an uncalibrated ranking signal, not proof. Human accept/reject/current/superseded
overrides are separate append-only, versioned, idempotent reviews. Original
captures and user-authored correction history remain immutable. A latest user
correction immediately invalidates older source revisions for current recall,
even while its new processing job waits or fails.

Reprocessing replaces a capture's current memories with new rows. When publishing,
the owner's latest content decision (accepted/rejected) and latest temporal
decision (active/superseded) on an earlier memory of the same capture are copied
onto a new memory as `origin: "carried"` reviews (content at version 1, temporal
next); direct owner reviews are `origin: "owner"`. A claim matches only on the
same source kind (capture or correction) and the exact quote after Unicode NFKC
and whitespace normalisation; similar or reworded text stays unreviewed. A
rejection carries across source revisions because it only suppresses. An
acceptance or temporal decision carries only from a memory of the same source
revision, so a correction never inherits confirmation of text it replaced, and
only when the new memory has the same interpretation (kind, attribution,
subject, predicate and value, compared after the same whitespace normalisation;
an acceptance also needs the same extracted temporal state), so an identical
quote read differently is left for review. A temporal decision still carries
when only the extracted temporal state differs. A rejection is the exception: it
carries on source kind and quote alone, even if a later extraction reads the
quote differently, because it only suppresses; the owner overrides it by
accepting the new memory. Carried acceptances may need to be re-confirmed after
an extractor or model change that rewords subject or predicate. If the latest
decision of a kind is not eligible, an older one is not substituted.
Identical quotes in one capture are one claim and share its latest decision. A
carried memory's next review must use its `reviewVersion`. Only a current memory
can be reviewed; a replaced one returns a review conflict, except that an exact
retry of an already-committed review is replayed even if its memory has since
been replaced. The interface labels carried decisions as carried from an earlier
review, not as new reviews.

Relationships are lightweight PostgreSQL suggestions with two owner-preserving
source endpoints. Shared entities require supporting quote text; conflict
suggestions require nonempty supported subjects and model-classified properties.
Differing evidence and temporal phrases can suggest conflict or supersession,
never a confirmed user correction. Neither historical original is erased or
silently made false. User temporal overrides and historical labels are exposed
in recall/detail; there is no permanent AI-driven current-state mutation that
could outlive deleted evidence. Reconciliation is bounded to 1,000 matching
interpretations per capture and may miss links in a large history.

## Recall and limits

Recall combines owner-scoped PostgreSQL full-text search, matching-model/dimension
cosine similarity, explicit entity matching, optional temporal recency and bounded
confidence weighting. At most 200 ranked candidates are provenance-checked and
at most 20 returned (the API uses eight). This is a small-history implementation;
large/multilingual histories and approximate vector indexes need measured work.
No answer or retrieval cache exists. Empty owners abstain before embedding calls.

Answers are concise source quotations with numbered citations, historical context,
conflict/attribution warnings and missing-evidence statements. There is no free-form
model synthesis. In the acceptance example the product direction and interface
change are recorded, but the reason for the change is **not**: Monolith says so.
A source without an explicit project remains uncertain rather than gaining an
invented project association. Exact source attribution and retrieval relevance
are measured separately in `docs/RETRIEVAL_EVALUATION.md`.

## Remote adapter and usage safeguards

Remote processing is disabled until the operator sets MEMORY_MODE=remote, an
approved HTTPS MODEL_BASE_URL, secret MODEL_API_KEY, extraction/embedding model
IDs, matching dimensions, timeout, daily token/cost ceilings and all three explicit
prices. See `.env.example`; no production model or pricing is assumed. The adapter
uses JSON `/chat/completions` extraction and `/embeddings` requests; compatibility
with a particular provider/model must be live-tested before use.

Only the captured source/latest correction is sent for extraction, and source
quotes/questions for embedding. There is no connected-app ingestion, publication,
cross-owner prompt context, model training or analytics. Operators must approve
provider retention/no-training terms for personal data; the app cannot guarantee
an external provider's practices. Fixture/disabled modes send nothing externally.
Raw credentials, prompts, responses and provider/driver errors are not logged.

Remote calls reserve a conservative max(20,000, request UTF-8 bytes + 4,096)
tokens before each extract/embed request, under an owner advisory lock. Reserved
cost uses the maximum configured price, in integer micro-USD. Daily sums are
persistent and failures retain reservations; deleting a capture cannot reset
quota. Database day boundaries follow PostgreSQL timezone (configure UTC).
Explicit actual provider usage/cost is recorded separately. Missing usage stays
unknown/failed rather than falsely reporting zero. Reserved usage is deliberately
larger than actual usage and is not a billing receipt. Incorrect operator prices
cannot constrain a provider's real bill; use provider-side spend limits too.

Extraction responses are capped at 256 KiB; embedding responses are bounded by
65,536 + batch count × configured dimensions × 32 bytes (at most 1,114,112 bytes
for eight 4,096-dimensional vectors). Embedding batches contain 1–8 inputs.
Extraction output is capped at 2,048 tokens, and reported
usage at 20,000 tokens. Vector count, dimensions, values and unique response
indices are verified. Daily tokens accept 10,000–10,000,000; a ceiling below the
minimum reservation cannot admit a call. Daily micro-USD accepts 1–100,000,000.
Prices and dimensions are explicit validated config. API admission still applies
the existing authenticated write/recall limiter; these are not global service quotas.

## Lifecycle/export and production boundary

Deleting a source cascades processing jobs, current/history candidates, vectors,
reviews and both relationship endpoints. A leased worker rechecks existence and
cannot resurrect it. Content-free usage/reservation rows remain for account-level
quota integrity; they retain no source, prompt, response, source hash or capture ID.
They are exported and account-owner scoped. Backup expiration is still unresolved
and is not claimed by active-data deletion. Read `docs/DATA_LIFECYCLE.md`.

JSON export v1 includes relationships and embedding metadata (stable ID, memory
reference, model, dimensions and creation time), never full numeric vectors, plus
model-review history and content-free usage rows, within the same consistent
snapshot. Internal lease/request tokens are excluded. Schema changes are additive;
capability flags describe supported format/features, not verified live-model
quality. The 8 MiB/100,000-record limits are unchanged, including all derived rows.
Large accounts still need an operator-assisted secure export path.

Cloudflare API and scheduled worker dry-run builds are provided. Bind Hyperdrive
with query caching disabled, configure an explicit owner and scheduler frequency,
provider secrets/prices, worker limits, least-privilege runtime grants and monitoring
before deployment. No cron, binding, resource, secret, merge or deployment is
provisioned here. Backup retention/recovery reconciliation and live infrastructure
verification remain blockers. Before wider rollout, evaluate a consenting live-model
pilot for provenance, retrieval relevance, false memories, latency and actual cost;
fixture metrics cannot substitute for that work.

### Review repair contracts

Current and historical evidence include `reviewVersion`, the latest per-memory
review version independent of the bounded 30-entry capture review history. Review
requests use that value. A 409 invalidates the pending review input and refreshes
the source while keeping the conflict visible; network and 429 failures retain the
same input and idempotency key because a previous request may have committed.

If query embedding fails, recall continues with keyword/entity signals and an
explicit semantic-unavailable uncertainty. Application `model_quota_exceeded`
continues to return 429; API admission rate limits are unchanged. No missing
semantic evidence is fabricated and no degraded quality is claimed equivalent.
When the query embedding succeeds but some returned memories have no embedding
for the API's current embedding model and dimensions (for example a worker used a
different `EMBEDDING_MODEL`, or the embedding is missing), those memories match on
keywords and entities only and recall adds one uncertainty saying so; the note
never names memories or quotes text.
Integer model settings accept only decimal digit strings and safe in-range values;
empty, whitespace, signs, hexadecimal, exponent and fractional forms fail closed.

Standard export uses metadata-only embeddings (`capabilities.embeddings:
"metadata"`); full vectors are regenerable and excluded. Source/provenance and
relationships remain included, with unchanged 8 MiB / 100,000-record limits.

## Review carry ordering and upgrade boundary

PR #6's carried-review contract is preserved. A capture-local positive `memory_reviews.review_order` now records the serialized review-write order under the existing owner-scoped capture lock. Both direct owner reviews and carried rows allocate `MAX(review_order)+1` while holding that lock; publication selects the latest content/temporal decisions by this order, not transaction-start timestamps. Idempotent replay returns the existing event without allocating another order. This prevents an earlier-started transaction that commits last from having its rejection replaced by an older acceptance during reprocessing.

Migration `007_capture_review_order.sql` adds only ordering metadata. It transactionally backfills legacy rows using the previous deterministic timestamp/version/memory-ID policy plus a UUID tie-break, then reinstates the immutable review trigger and positive NOT NULL constraint. Historical commit order was not stored and cannot be reconstructed; the backfill does not claim to repair an unknowable past race. Original review fields and capture content are unchanged. Standard owner export includes the new capture-local ordering metadata; public review DTOs keep their existing per-memory version and carried/owner origin fields.

**Coordinated upgrade required:** stop prior API and processor binaries before applying migrations 006/007 to a selected private runtime, then start matching current API/processor code and run synthetic lifecycle/carry checks before admission. There is intentionally no review-order default: older writers must fail closed rather than silently insert unordered events. Existing full-table SELECT/INSERT grants already cover the added column; no new sequence, service or broader privilege is introduced. No production migration or deployment is authorized by local validation.
