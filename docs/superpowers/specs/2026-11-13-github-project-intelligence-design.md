# GitHub project intelligence: audit and Phase 1 design

Status: design approved by owner on 2026-11-13; implementation and evidence tracked in the linked plan and tests/evidence/github.
Audited main: `9dc268f54265608d76fb5a54f0f7c509e9e60ba5`.
Subordinate to PRD/DECISIONS; requested connected-source pilot is the scope,
not a change to the capture-first product. D014 records this proposal.

## Intent and boundaries

Monolith understands. Foxglove verifies. Orloom executes.
Store understanding. Retrieve details. Preserve evidence.

Import only selected high-value documentation and small dependency/configuration
manifests. Preserve source text and exact immutable references. Do not mirror
repositories, ingest arbitrary source code, execute repository instructions,
write to GitHub, build Foxglove integration, introduce another memory engine,
or add a sidebar. A document saying something is implemented establishes only
that the document claims implementation; it is never independent verification.

Phase 1 means manual repository discovery/selection, bounded documentation import,
existing extraction/embedding/recall, versioned citations, minimal Sources UI,
retry/removal/disconnect and synthetic acceptance. Merged PRs/issues are Phase 2.
Live deployment and sensitive-content ingestion remain separately gated.

## Architecture audit

These are source inspections, not new passing tests or live-state measurements.

| Area | Current evidence | Adapter consequence |
| --- | --- | --- |
| Product | PRD, D001–D013, ARCHITECTURE.md: React/Vite, Hono, PostgreSQL/pgvector, Cloudflare | Keep existing deployment/package boundaries; no extra service or dependencies planned. |
| Capture | `packages/db/src/captures.ts`, migration 001: immutable originals, 10,000-character text cap, transactional owner/idempotency lock, audit and enqueue | Extend creation through one shared transaction helper; never insert adapter captures in an unrelated transaction or forge web submissions. |
| Attribution | Capture DTO, graph fallback and repository mapping hardcode `source: web` | Add GitHub source kind/provenance to contracts and all relevant read paths, including unprocessed search and graph. |
| Processing | `processing.ts`, `jobs.ts`, migrations 004–008: owner jobs, two concurrent leases, three attempts, generation and correction fencing | Reuse this queue for LLM processing. Import fetch progress needs separate bounded checkpoint state, not another LLM queue. |
| Extraction | `memory/model.ts`, `validation.ts`: untrusted-source prompt, at most eight candidates, exact-span/hash checks, anchored quotes and instruction filtering | Preserve validation. Extend source context for repository identity and source claims; personal-memory prompt alone is insufficient for plans/specifications. |
| Embeddings/cost | `db/model.ts`, `memory/config.ts`: explicit remote opt-in, daily reservations, configured prices/timeouts/dimensions, no provider calls when disabled | Reuse reservations for extraction, source embeddings and query embeddings; do not bypass quota wrappers. |
| Recall | `recall.ts`: owner filtering, source hash revalidation, 200-candidate hybrid ranking, extractive cited answers, abstention/rationale handling | Add repository scope before candidate LIMIT/ranking. Source citations need repo/path/commit, not only capture UUIDs. |
| History/conflicts | `reconcile.ts`: generation retirement and suggested conflicts; current eligibility follows corrections, not repository document versions | Add one shared document-current eligibility condition to recall/graph/reconciliation; keep historical detail accessible. Do not automatically resolve conflicting documents. |
| Claim state | `contracts/intelligence.ts`: attribution, temporal and review states; no implementation-status dimension | Add orthogonal proposed/reported-implemented/uncertain state for imported claims. Human acceptance is not implementation verification. No verified state producer in Phase 1. |
| Authentication | `api/auth.ts`, `api/app.ts`, `api/index.ts`: RS256 Access JWT issuer/audience/subject, pinned production auth, exact Origin on mutations, native limiter, no-store | All GitHub endpoints use these gates. Installation IDs submitted by clients are not proof of ownership. |
| Lifecycle | `lifecycle.ts`, migration 003: tombstones, cascade delete, source locks; `export.ts`: owner snapshot, 8 MiB/100,000 rows | Add connector metadata to bounded export and explicit repository removal; no hidden retention path outside the capture lifecycle. |
| UI | `apps/web/src/main.tsx`, SourceMemoryPanel: capture, Remember, Explore, original/source inspection | Add a compact Sources entry/panel, not another top-level workspace or sidebar. |
| Staging | `infra/cloudflare/README.md`, `tests/evidence/deploy/README.md` | Existing private Cloudflare staging is documented. Latest 2026-11-13 receipt reports live synthetic extraction/recall; older summaries still say processing disabled. Do not treat those older summaries as current live state. |

Latest staging receipt records credential rotation, provider spending cap, backup
retention/restore drill, second-identity and physical-device gates still open.
It also records a prior-question retrieval quality gap. No staging credentials,
database access or deployment configuration are configured in this execution
environment; none of those live gates has been independently rechecked here.
Do not process pre-existing staging captures or rotate credentials as part of this adapter.

Read-only live probe at 2026-11-13 19:07 UTC: an unauthenticated HEAD request to
`https://monolith.sabrathena.com/api/session` returned HTTP 302 to Cloudflare
Access, with private/no-store caching. This checks only anonymous admission at
that URL, not authenticated isolation, deployed code, processing or retention.
Cookie values and signed redirect metadata are intentionally not retained.

## Discovery

Connected GitHub metadata discovery resolved:

| Requested | Exact repository | Stable GitHub ID |
| --- | --- | --- |
| monolith-2.0 | nrsandoval1231-oss/monolith-2.0 | 1449558383 |
| orloom-2.0 | nrsandoval1231-oss/orloom-2.0 | 1428755352 |
| Foxglove | nrsandoval1231-oss/foxglove | 1435028652 |
| gl3 | nrsandoval1231-oss/gl3 | 1385759067 |
| APEX candidate | nrsandoval1231-oss/apex-3.0 | 1446969759 |
| APEX candidate | nrsandoval1231-oss/apex-operating-system | 1315442700 |

APEX is ambiguous; owner selection is pending. Discovery read metadata only for
these other repositories. No project content was imported into Monolith.
The local Monolith checkout is for the requested source audit/development only.

## Approach and reuse

The user's requirements select a repository-scoped GitHub App and the existing
memory pipeline. A PAT/OAuth token with broad private-repository scope conflicts
with least privilege. A mirrored code index or independent project-memory store
conflicts with the stated principle. Neither is proposed as a fallback.

Use existing Hono routes, PostgreSQL transactions/leases, fetch, jose, Web Crypto,
Zod and React. Add source-specific modules inside existing packages/apps; no new
queue, graph/vector database, blob store or model SDK. This subordinate design is
needed to retain audit findings and review gates; existing architecture documents
remain authoritative for implemented behavior.

## Authentication and access

GitHub App permissions: repository Metadata read and Contents read only; selected
repositories installation; no organization/account permissions, PR/issue access,
write permission, webhooks or automatic sync in Phase 1. Private repositories use
short-lived installation tokens minted server-side with an explicit selected
repository ID and reduced read permissions. App key remains a Worker secret;
never persist tokens or send them to the browser/export/logs.

Connect starts behind Access and Origin/limiter checks. Use short-lived, one-use
state bound to the authenticated Monolith owner and intended GitHub App. Verify
the installer identity and installation association via GitHub's authenticated
user authorization flow before recording the connection; App JWT access alone
cannot prove that a submitted installation belongs to this owner. Bind callback
to the same owner and fixed configured HTTPS redirect URI, reject replay and
unrequested installation IDs. Keep user authorization tokens ephemeral and omit
them from logs. Do not weaken Access for callbacks; operator configuration must
allow the authenticated owner to return to the fixed callback path.

Revalidate installation permission/access and repository membership at selection,
sync and any on-demand source fetch. Reject broadened/write installation
permissions, removed/suspended installations and foreign owner/repository IDs.
Disconnect invalidates state/running fetch leases and prevents new provider calls
for connected jobs; retained local evidence is explicitly shown as retained until
the user chooses removal. No GitHub uninstall/write request is sent.
Already submitted provider requests cannot be recalled or erased by disconnect.
Check connection/repository generation before each extract/embed admission and
again transactionally before publishing; discard responses admitted before
revocation. Avoid a broad claim that disconnect cancels external processing.

## Small data model additions

Owner-composite foreign keys throughout; administrative migration, narrow runtime
grants and immutable-evidence constraints must be tested before rollout.

- Connection: installation/account identity, verified owner association, active
  state and revocation generation. No GitHub credentials at rest.
- Repository: stable GitHub ID, full name, description/default branch/URL,
  selection state and sync generation. Rename updates metadata, not identity.
- Sync run: pinned commit, durable bounded manifest/cursor, lease/attempt/status,
  counts, remaining byte/request budget, next-attempt time and safe error codes.
- Document version: repository/path/type/commit/blob SHA, exact UTF-8 SHA-256,
  import timestamp, canonical commit URL, linked immutable capture and status.
  Store only selected source text in captures, never entire codebases.
- Revision observation: append-only association of an observed repository commit,
  path/blob SHA and import timestamp with a deduplicated content version. On
  A→B→A, new observations cite the latest observed commit while sharing A's
  original capture and extracted memories. Original import provenance is unchanged.
- Current document pointer: owner/repository/path to version; append versions,
  never overwrite original evidence. Point to the revision observation as well as
  its content version, so citations remain correct when content is reused. Reuse
  identical content/capture on unchanged imports without duplicating extraction.

Unique owner/repository/path/content identities plus run retry keys enforce
concurrency-safe idempotency. Returning A→B→A reuses A evidence and its eligible
memories without a second extraction; observation history still records each
commit. A removal/disconnect generation fences late fetches and publications.
Deletion uses existing capture tombstones and forbids an old run from recreating
deleted knowledge. A deliberate fresh import after removal requires explicit new
selection/generation. Source-version metadata cascades when its capture is deleted.
For imported sources, serialize importer/removal/publication with a shared lock
order: connection, repository, capture/submission and then job/derivatives. Adapt
the imported branch of existing claim/publication paths consistently; do not take
a connector lock after holding its capture lock. Ordinary capture paths retain
their existing order. Concurrency tests must exercise removal against claim,
publication, document-pointer replacement and explicit capture deletion.

Project profiles are bounded read projections grouping current source-linked
memories by purpose, capabilities, architecture, dependencies, decisions/rationale,
constraints, risks and explicit relationships. They are not independently generated
summaries or duplicated facts. Empty categories state missing information.

## Selection and bounded manual sync

Implementation defaults proposed by the builder, not previously agreed numeric
product thresholds:

- Five selected repositories; one active sync per repository and owner-level
  bounded concurrent work. Resolve default-branch HEAD once and pin all reads.
- Prioritize README/overview, PRD/specifications, architecture/design, ADRs,
  roadmap/plans, then an allowlist of dependency manifests/safe configuration.
- Reject credential/environment/key/token patterns, vendor/dependencies,
  generated/build outputs, binaries, symlinks/submodules, datasets and arbitrary
  source files. An extension allowlist alone does not make config safe.
- Maximum 32 KiB fetched text and 10,000 characters stored per file (existing
  capture ceiling). Oversized files are skipped visibly, never silently truncated.
  Maximum 20 selected documents and 200 KiB stored per repository per run.
- GitHub page size at most 100; at most 200 API calls and 10,000 metadata entries
  per run. Stream-limit response bytes and enforce timeouts before JSON parsing.
  Never use raw recursive-tree truncation as a complete manifest.
- Process small resumable batches; persist budgets across retries, rather than
  resetting limits per HTTP request. Retry transient 5xx/network failures at most
  three times with backoff; defer 429/secondary limits and primary exhaustion using
  Retry-After/reset. No blocking waits inside API requests.

Only a complete authoritative manifest may retire deleted/moved documents. Failed,
truncated or budget-incomplete listings preserve previous current pointers and
report partial status. Per-file failures stay inspectable and retryable. A changed
file's previous version becomes history once a new version is durably stored;
processing failure must not relabel old evidence as current. Preserve both.
Use fixed api.github.com destinations, constructed/encoded paths, redirect refusal
and bounded responses. Never fetch credential-bearing URLs supplied by documents.

## Intelligence and evidence

Supply repository metadata as trusted adapter context, separate from untrusted
document text; never prepend synthetic context into quoted evidence. Reuse exact
source span/hash validation and existing model-budget wrapper. Keep candidate
count and embedding dimensions bounded. Documents may yield plans, decisions and
constraints; do not discard useful proposals merely for not being verified facts.

Imported extraction attribution defaults to third-party/uncertain, never personal
owner fact. Store claim status separately from temporal status/review acceptance:
proposed, reported implemented or uncertain. Phase 1 never independently verifies
implementation. Prompt changes get a new processor version with explicit upgrade
compatibility, preserving ordinary personal-capture behavior and fixture mode.

Every recall result carries repository identity, source path, commit URL/revision,
document version and exact quote/hash. Filter current document membership and
explicit repository scope before ranking/limiting in recall, graph and relationship
queries. Cross-project recall may return several projects but must label each;
same-named subjects across repositories cannot create conflict/identity merges.
Cross-project relationships require explicit source evidence, not name overlap.
Historical browsing is explicit; unsupported implementation/verification questions
abstain. Conflicting current documents retain both sources with a conflict warning.

## UI and lifecycle

One Sources entry in the existing secondary controls opens connection, paginated
repository selection and manual import. Show per-repository progress, skipped
file reasons, safe failure codes/retry and linked versions/originals. Source detail
and recall show commit-specific citations and claim-state labels.

Separate disconnect (stop access, retain local knowledge) from confirmed removal
(delete all selected repository versions/captures/derivatives through existing
lifecycle semantics). Removal is resumable and fences running work before deletion.
Clear partial sync manifests/checkpoints, repository paths/blob hashes, revision
observations and current pointers as part of removal, including runs that failed
before any capture existed. Retain only content-free removal/generation metadata
needed to fence late callbacks/retries. Disconnect clears pending callback state
and cancels fetch/checkpoint work; retained evidence remains explicitly visible.
New connector/source metadata participates in bounded snapshot export; no tokens,
keys, state nonces or internal lease credentials. Existing backup limitations and
no-resurrection rules still apply. Do not store repository content in browser drafts.

## Reviewable delivery and acceptance

1. Audit/design checkpoint, then foundation: selection policy, read-only client,
   schema/provenance/lifecycle changes and synthetic integration tests.
2. Owner-bound App connect/discovery and manual bounded resumable import, with
   restricted-role authorization/revocation/retry tests.
3. Existing intelligence and minimal Sources UI end to end; source citations,
   scoped recall/current-history handling and profile projection.

Each slice is a separate reviewable PR; no merge/deploy in this authorization.
Use the existing Vitest, PostgreSQL/pgvector and Playwright infrastructure with
retained sanitized receipts; no new CI service. Independent review must cover
security, source attribution and data lifecycle. Tests must actually run against
a disposable `_test` database to establish transactional properties.

Synthetic fixtures must cover five distinct projects and test identification,
architecture, rationale, cross-project questions, exact version citations,
conflicts, stale/deleted documents, unsupported-question abstention, prompt
injection, unchanged/A→B→A imports, duplicate/concurrent retry, partial listings,
crash/lease recovery, rate limits, budget persistence, foreign installation/repo,
revocation and deletion races, export and restricted runtime privileges.
Retain retrieval precision/recall, source coverage, import failure rate and model
token/cost measurements. Deterministic fixture cost is zero external spend, not
evidence of live pricing/quality. Initial correctness gates: no unauthorized reads,
no invalid citations, no duplicate captures/memories on unchanged import and no
superseded source in current recall. Quality thresholds require a measured baseline.

Before sensitive import: independently verify recorded credential rotations,
provider policy/spend cap, private staging access/isolation, retention and restore
deletion reconciliation. Before deploy: full existing verification, synthetic
adapter acceptance, independent review and explicit owner approval. Live quality,
cost and the five-repository Definition of Done remain unproven until that pilot.

## Independent design review receipt

Reviewer: `review_github_design`, separate agent, 2026-11-13. Reviewed the design
against relevant source, including processing, reconciliation and lifecycle.
Three requested corrections incorporated: separate revision observations from
deduplicated content, clear failed/partial sync metadata on removal, and explicitly
fence disconnect/provider/publication races with consistent lock ordering.
Reviewer conclusion: with those corrections the design is suitable for approval;
no further product decision beyond APEX selection was identified. This is design
review only, not implementation, security certification or passing test evidence.

Checkpoint validation: `git diff --check` passed. No product code, migrations,
dependencies, staging configuration or production content changed. Application
tests have not been run for this documentation-only checkpoint.
