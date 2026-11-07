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
A correction queues a new source revision for the latest requested processing
version. Existing captures can be explicitly processed from source detail. Jobs
are owner-scoped PostgreSQL rows, claimed with SKIP LOCKED and a short advisory
transaction lock. Global owner concurrency is at most two across worker instances;
a local batch processes at most two sequentially. No database transaction stays
open during provider calls.

Jobs carry source revision, global per-source request generation, version,
attempt count, availability time, lease token and 90-second lease expiry. There
are at most three automatic attempts with a five-second retry delay. Expired
leases are recovered on subsequent ticks. Providers have an explicitly configured
HTTP timeout at most 30 seconds; processing also bounds adapter waits at 35 seconds.
Model failure never removes an original. New requests have owner-scoped retry
keys; exact retries return their original job. Explicit reprocessing creates a
new generation while preserving previous interpretations/reviews.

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

Every new candidate is **unreviewed**, including high-confidence ones. Confidence
is an uncalibrated ranking signal, not proof. Human accept/reject/current/superseded
overrides are separate append-only, versioned, idempotent reviews. Original
captures and user-authored correction history remain immutable. A latest user
correction immediately invalidates older source revisions for current recall,
even while its new processing job waits or fails.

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

Responses are capped at 256 KiB, extraction output at 2,048 tokens, and reported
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

JSON export v1 gains relationships, numeric embedding vectors/model metadata,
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
