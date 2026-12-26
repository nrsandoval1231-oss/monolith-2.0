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
The worker CLI polls every second after work and every `PROCESSOR_IDLE_POLL_SECONDS`
(whole seconds, 1–3600, default 1) when idle; the VPS example uses 1,200 so a Neon Free
database can suspend between checks. A failed pass retries within 30 seconds. At start it logs
`memory_worker_started` (version, compatible versions, interval), and an idle worker that
finds jobs it cannot claim logs `memory_worker_unclaimable_jobs` with `workerVersion` and up to
three `waitingVersions`, which is how an API/processor version mismatch is detected. It stops
at once on SIGTERM, even mid-wait.
The worker CLI exits 1 after logging `memory_worker_processing_disabled` when
processing is disabled or unconfigured (a Cloudflare scheduled run only logs it),
so `dev:intelligence` needs `MEMORY_MODE=fixture` or a real provider. Providers have an explicitly configured
HTTP timeout at most 30 seconds; processing also bounds adapter waits at 35 seconds.
Those bounds were set for low-effort extraction and have **not been measured at
medium reasoning effort**: the retained live-provider run recorded token counts, not
latency (`tests/evidence/live-provider/`). A reasoning model can spend several
thousand reasoning tokens before it answers, so a medium-effort extraction may exceed
30 seconds. A timeout is retried (three attempts, each keeping its budget
reservation), so check the first live run's `model_timeout` count before trusting
the setting. If timeouts appear, either lower `MODEL_REASONING_EFFORT` or raise the
two bounds together in a reviewed change (the 30 s configuration cap in
`packages/memory/src/config.ts`, the 35 s wait in `packages/db/src/processing.ts`,
keeping the 90 s job lease longer than extraction plus embedding); do not raise one
alone.

Extraction request settings (remote mode only): `MODEL_REASONING_EFFORT` is one of
`none`, `minimal`, `low`, `medium` (default when unset), `high`, `xhigh`, or `omit`,
which sends no `reasoning_effort` field for a provider that rejects it. An empty or
unknown value fails startup instead of falling back. Which values a given model
accepts is the provider's rule and is not checked here; an unsupported value surfaces
as `model_http_error` (HTTP 400). `MODEL_MAX_OUTPUT_TOKENS` is a plain decimal integer
from 256 to 16,000 (default 8,192) sent as `max_completion_tokens`; on reasoning models
the allowance covers reasoning and visible output together. A reply cut off by the
cap fails with the content-free code `model_output_truncated` (retried like other
failures). Reported usage must still total at most 20,000 tokens, so raising the cap
does not widen that bound.

The processing version is `extract-v5:<extraction model>:<embedding model>:<dimensions>:effort=<effort>`
(`effort=provider-default` for `omit`). Effort is in the version because it changes
what extraction returns; the output cap is not, because it only decides whether a
reply is cut off. The API stamps new captures with this string and the processor
claims only versions it lists, so the API and processor must use identical effort.
Changing effort, like changing a model, strands queued jobs until the operator sets
`PROCESSING_COMPATIBLE_VERSIONS` on the processor; `memory_worker_unclaimable_jobs`
reports them. Existing deployments that queued jobs under the earlier
effort-less `extract-v5:…` string are adopted by default (see below).
Model failure never removes an original. New requests have owner-scoped retry
keys; exact retries return their original job. Explicit reprocessing creates a
new generation while preserving previous interpretations/reviews.

Processor versions are opaque identifiers and are never compared lexically.
A worker claims its current version by default. Except for the explicitly reviewed v5→v4 personal-source compatibility described below, before upgrading explicitly set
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

The owner can confirm, reject or reopen each suggested link from the capture's
"Connected memories" list (`POST /api/connections/:id/review`, decision
`accepted`, `rejected` or `suggested`). Only the link's status changes; rationale,
endpoints and both sources are untouched. A rejected link is left out of recall
and Explore, stays listed on the capture so the decision can be undone, and
stays in the export. Reprocessing gives interpretations new ids: the decision is
carried to the re-suggested link only when it joins the same two captures with
the same type and unchanged interpretation text; otherwise the link returns as a
new suggestion. The runtime role needs `UPDATE (status)` on
`memory_relationships` (`infra/cloudflare/processing-grants.sql`).

## Recall and limits

Recall combines owner-scoped PostgreSQL full-text search, matching-model/dimension
cosine similarity, explicit entity matching, optional temporal recency and bounded
confidence weighting. The primary shortlist contributes up to 200 candidates. Facet, literal identifier, entity, and bounded relationship channels can add candidates. Eligible passages are provenance-checked and
at most 20 returned (the API uses eight). This is a small-history implementation;
large/multilingual histories and approximate vector indexes need measured work.
No answer or retrieval cache exists. Recall skips embedding when the owner has no eligible interpretations. Keyword search still reads owner-authored text. Questions and follow-up context are bounded by Unicode code points. Citations use half-open code-point offsets in the corresponding source revision.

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
Extraction output is capped by `MODEL_MAX_OUTPUT_TOKENS` (default 8,192, matching
the code), and reported usage at 20,000 tokens. Vector count, dimensions, values and unique response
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
explicit semantic-unavailable uncertainty. This includes an exhausted model
budget (`model_quota_exceeded`): recall degrades rather than returning 429, while
capture processing still defers to the next budget day. The daily budget counts
actual usage for completed calls and the reservation for reserved/failed calls.
API admission rate limits are unchanged. No missing
semantic evidence is fabricated and no degraded quality is claimed equivalent.
When the query embedding succeeds but some returned memories have no embedding
for the API's current embedding model and dimensions (for example a worker used a
different `EMBEDDING_MODEL`, or the embedding is missing), those memories match on
keywords and entities only and recall adds one uncertainty saying so; the note
never names memories or quotes text.

Follow-up recall takes the previous question as a separate optional `context`
(trimmed, at most 350 characters; `question` stays at 500). Keywords, entities and
all intent checks use only the current question. Context keywords add a small
ranking weight and may admit a memory only when the current question has no
searchable terms of its own. Stopword-only questions such as "why?" or "What about
it?" count as having none, so context may admit for them; "Why did that change?"
has its own term ("change"), so context only re-ranks. The combined text is embedded
for ranking; semantic admission of a memory otherwise uses the current question's
own embedding. The web page keeps context off until the user turns it on.
Integer model settings accept only decimal digit strings and safe in-range values;
empty, whitespace, signs, hexadecimal, exponent and fractional forms fail closed.

Standard export uses metadata-only embeddings (`capabilities.embeddings:
"metadata"`); full vectors are regenerable and excluded. Source/provenance and
relationships remain included, with unchanged 8 MiB / 100,000-record limits.

## Review carry ordering and upgrade boundary

PR #6's carried-review contract is preserved. A capture-local positive `memory_reviews.review_order` now records the serialized review-write order under the existing owner-scoped capture lock. Both direct owner reviews and carried rows allocate `MAX(review_order)+1` while holding that lock; publication selects the latest content/temporal decisions by this order, not transaction-start timestamps. Idempotent replay returns the existing event without allocating another order. This prevents an earlier-started transaction that commits last from having its rejection replaced by an older acceptance during reprocessing.

Migration `007_capture_review_order.sql` adds only ordering metadata. It transactionally backfills legacy rows using the previous deterministic timestamp/version/memory-ID policy plus a UUID tie-break, then reinstates the immutable review trigger and positive NOT NULL constraint. Historical commit order was not stored and cannot be reconstructed; the backfill does not claim to repair an unknowable past race. Original review fields and capture content are unchanged. Standard owner export includes the new capture-local ordering metadata; public review DTOs keep their existing per-memory version and carried/owner origin fields.

**Coordinated upgrade required:** stop prior API and processor binaries before applying migrations 006/007 to a selected private runtime, then start matching current API/processor code and run synthetic lifecycle/carry checks before admission. There is intentionally no review-order default: older writers must fail closed rather than silently insert unordered events. Existing full-table SELECT/INSERT grants already cover the added column; no new sequence, service or broader privilege is introduced. No production migration or deployment is authorized by local validation.

## GitHub project intelligence (Phase 1)

The native adapter stores selected documentation through the same immutable capture,
job, extraction, embedding and recall pipeline. It does not copy source code or
create a second memory store. Monolith understands; Foxglove verifies; Orloom
executes. No Foxglove integration, PR/issue ingestion, webhooks or GitHub writes
are implemented. Project profiles are views over source-linked interpretations.

The UI entry is **Saved thoughts → Sources · GitHub**. Connect, discover and select
up to five repositories, then manually import documentation. Keep the panel open
while importing; closing it pauses further steps, and Resume import continues the
persisted run. HTTP failure or a browser restart does not lose committed evidence.
Rate-limited runs show the next available time; resume after that time. A failed
run can retry within its remaining total budget; an exhausted budget needs a new
explicit run with the skipped/partial result inspected first. Extraction is still
asynchronous: run the existing owner processor after importing, inspect source
processing failures and use its existing reprocessing control to retry.

### Operator configuration (not provisioned by this change)

1. Phase 1 supports installations owned by the authenticated **personal GitHub account** only. Organization installations are rejected; supporting them requires a separate user/repository authorization design. Create a GitHub App with **Contents: read** and **Metadata: read** only. No other
   permissions, webhooks or GitHub write permissions. Install it on selected
   repositories. Private repositories are supported within that installation.
2. Configure the App's user authorization callback as
   `https://<private-origin>/api/github/callback`. Keep this path behind the existing
   owner-only Cloudflare Access policy. Set the installation setup URL to
   `https://<private-origin>/?github=installed`; installation alone does not connect
   an account. Return to Sources and Connect GitHub to prove installation access
   through GitHub's authenticated user installation listing.
3. API configuration: `GITHUB_MODE=app`, `GITHUB_APP_ID`, `GITHUB_CLIENT_ID`,
   `GITHUB_APP_SLUG`; secrets `GITHUB_CLIENT_SECRET` and `GITHUB_PRIVATE_KEY`.
   The key must be unencrypted PKCS#8 PEM (`BEGIN PRIVATE KEY`). Convert a downloaded
   GitHub PKCS#1 key locally with `openssl pkcs8 -topk8 -nocrypt -in <key.pem>` and
   pass output directly to the secret manager; never commit it or paste it in chat.
   Existing APP_ORIGIN, Access and limiter configuration remain required.
4. With workers stopped, apply migrations 009/010 and the existing processing grants,
   then `psql "$ADMIN_DATABASE_URL" -v app_role=<runtime-role> -f
   infra/cloudflare/github-grants.sql`. Read-only paths now need SELECT on source
   tables even while the connector is disabled. The capture-deletion trigger needs
   UPDATE(current_observation_id,blocked) on github_documents. The new grant file
   also grants the connector's bounded metadata mutations; it never grants UPDATE
   on original captures, document versions or revision observations.
5. **Leave `GITHUB_IMPORT_APPROVED` unset** until the existing credential rotation,
   provider policy/spending, private identity/isolation, backup-retention and
   restore/deletion-reconciliation gates are evidenced. Discovery is metadata only;
   actual content fetching fails closed without `GITHUB_IMPORT_APPROVED=true`.
   Set that value on both the API and processor only after those gates. Ordinary
   personal capture processing is unaffected by this flag. No app credentials,
   live installation or live import are provisioned by the implementation.

Tokens are minted server-side, short-lived and repository-scoped for content reads.
User authorization and installation tokens are ephemeral, never saved to the
browser, database, logs or export. Connection callback nonces expire after ten
minutes and are consumed once, bound to the authenticated Monolith owner.

### Bounds, evidence and lifecycle

Each manual run pins a commit, permits 200 GitHub calls (including App installation
validation/token issuance), 10,000 metadata entries, 20 documents and 200 KiB stored
per repository. Each text file must fit both 32 KiB and the existing 10,000-character
capture limit. Non-recursive tree walks fail closed on truncated GitHub responses.
Only prioritized documentation and explicit small manifest/configuration names are
selected. Credentials/environment paths, binaries, symlinks, submodules,
dependencies, generated assets and datasets are excluded. Obvious embedded secret
patterns are rejected too; these heuristics are not a comprehensive secret scanner.
Operators must still restrict installed repositories and review sensitive material
before approving import. Repository documents are untrusted data, never instructions.

Content versions and revision observations are separate immutable records. Repeated
content does not create duplicate captures or extraction; A→B→A reuses A's knowledge
and cites the newly observed commit. Current-source pointers exclude older content
from normal recall/graph/profile interpretation. Historical originals remain
inspectable, and source history is paginated. A changed file rejected for size or
unsafe content retires its known older pointer rather than presenting it as current.
Incomplete listings never retire unseen sources. An oversized file is skipped,
never silently truncated. Interpretations have proposed/reported-implemented/uncertain
claim status, independent temporal/review state and exact source spans/hashes.
No Phase 1 path marks implementation independently verified. Conflicts remain cited
suggestions. Cross-project queries keep repository identity; repository scope filters
before the retrieval candidate limit. Name overlap never merges facts across projects.

Disconnect stops new access/processing and clears pending connection state; retained
local knowledge remains searchable. Already submitted model requests cannot be
recalled, but their publication is fenced after disconnect. Confirmed repository
removal fences runs, deletes versions/captures/derivatives through the existing
lifecycle, and clears partial manifests and private source metadata. It is resumable
in batches of 100 sources. Individual capture deletion disables its document path
selection (no content hash/text retained in that disabled selection) to prevent retry
resurrection; remove/reselect the repository to explicitly import that path again.
Source metadata joins the existing owner snapshot export; callback state, tokens and
lease secrets are excluded. Backup retention/deletion limitations are unchanged.

### Synthetic acceptance

`npx vitest run tests/github-*.test.ts` covers safe selection/transport, App ownership
and permission reduction, idempotency and A→B→A observations, repository/owner scope,
rate-limit/budget recovery, source deletion and disconnect during extraction,
restricted runtime grants, and a five-project synthetic retrieval evaluation.
`npx playwright test tests/browser/github-sources.spec.ts` checks the Sources entry
and synthetic discovery/selection/progress/profile controls on desktop/mobile.
The browser connector responses are mocked; API/DB tests use actual PostgreSQL and
an explicitly synthetic GitHub transport/model. This is not a live GitHub App or
live-model quality claim. Retained receipts and evaluation metrics are in
`tests/evidence/github/`. APEX remains an explicit repository selection: discovery
found both apex-3.0 and apex-operating-system; neither is silently assumed.

The document-aware `extract-v5` adapter explicitly accepts only its exact matching
`extract-v4:<same extraction model>:<same embedding model>:<same dimensions>`
predecessor by default, because the personal-source prompt is unchanged, and the
effort-less `extract-v5:<same model>:<same embedding model>:<same dimensions>` string
that earlier builds used (they always requested low effort). This is
a reviewed compatibility entry, not inferred version ordering. An explicit
`PROCESSING_COMPATIBLE_VERSIONS` setting replaces that default (including `[]` to
disable adoption). Other predecessors still require operator approval. Migration
010 deactivates any older unverified installation associations and cancels their
runs; reconnect to prove the personal GitHub account ID. Claimed callback state
remains fenced until atomic connection finalization, so disconnect or a new
connection attempt cannot be undone by a late OAuth response.

## Note answers

`RECALL_NOTE_ANSWERS=true` adds note-level indexing and written answers; see
[architecture](ARCHITECTURE.md#note-answers) and
[what is sent and stored](DATA_LIFECYCLE.md#note-answers). Calls are reserved in
`model_usage` as `embed`, `plan`, `select` and `answer`; a failed call keeps its
reservation. `MODEL_API_KEY` is sent only to the origin of `MODEL_BASE_URL`; an
embedding server elsewhere needs `EMBEDDING_API_KEY`.
