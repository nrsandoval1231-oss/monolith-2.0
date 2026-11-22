# Operation-first audit — November 16, 2026

Fresh live configuration/schema/source inspection and independent PR #27 review
are recorded in [the operation-first continuation](continuation/README.md).
The observations below remain the historical original audit.

**Recommendation: CONDITIONAL GO — DISPOSABLE STAGING.** Synthetic/nonessential experiments only. The private personal-data pilot is not accepted. This receipt records execution, not deployment approval or a new product specification.

Audited main: `d635c294ac48f613d543521f2a7a58e6cc4a8b3a` (PR #26). Read canonical PRD, decisions, architecture, lifecycle, memory operation, readiness and existing deployment/recovery evidence. Inventoried all tracked paths and reviewed merged PRs #22–#26. No open PRs or issues were returned at audit time. GitHub Actions has zero runs; this repository deliberately uses local verification. The GitHub deployments endpoint returned HTTP 403 with the available integration, so deployment metadata could not be inspected there.

## Readiness matrix

“Local” means this session's disposable PostgreSQL/pgvector or browser checks. Prior receipts are historical and are not fresh live verification.

| System | Implemented | Live verified this session | Blocker | Action |
| --- | --- | --- | --- | --- |
| Authentication | Signed Access JWT, exact owner subject, production mode pinned | Nine anonymous GETs redirect to Access; Chromium displays Access sign-in | No owner session or valid foreign-subject session | Authenticate owner; exercise API subject denial without weakening production access |
| Database | PostgreSQL/pgvector, migrations 001–010, restricted-role tests | No | No Neon/runtime credentials or connector | Inspect current schema, effective grants, TLS and Hyperdrive cache settings |
| Text capture | Immutable originals, transactional jobs/audit, retries/drafts | No fresh authenticated verification | Owner session | Live save/reload/new-session/retry check |
| AI processing | Bounded remote adapter, owner jobs/leases/quotas | No | Existing provider configuration/terms/caps unavailable | Use existing approved configuration; run synthetic live acceptance |
| Memory recall | Hybrid retrieval, exact citations, review/context controls | No | Same live provider/session gap | Execute supplied 20-memory/24-question corpus; review every actual answer |
| GitHub integration | Read-only documentation App adapter, bounded incremental import | No | App secrets/installation/selected repositories/import approval unavailable | Verify existing App; migrations/grants; selected-repository lifecycle and recall |
| Explore | Bounded persisted projection, 3D and accessible list | No | Live owner session; physical devices unavailable | Verify live graph and list; no inferred decorative edges |
| Export/delete | Snapshot export, derivative cascades, tombstones | No fresh authenticated verification | Owner session | Live export completeness and deleted-source exclusion |
| Backup/recovery | Manual reconciliation procedure and disposable drill | No fresh Neon verification | Only historical partial drill; six-hour history/no snapshots; no independent deletion journal | Establish durable retention and preserve tombstones before scratch recovery; prove cascade and stale-key rejection |
| Deployment | Pages frontend + API Worker + optional CLI/scheduled processor | Origin and protected alternate URLs reachable | Exact deployed SHA/settings unavailable; production changes unapproved | Inspect Cloudflare versions and map to source before considering an approved release |

## What actually ran

See the adjacent command receipts (ANSI decoration and trailing whitespace removed; result text preserved). All local data was synthetic, on a newly created local PostgreSQL 17/pgvector instance. No provider, production DB or GitHub App credential was available. No credentials were rotated, resources purchased, production configuration changed, code merged or application deployed.

- `npm ci`; local migrations 001–010; `npm run verify`: typecheck, 221/221 tests across 33 files, web build and both Worker dry-run builds pass. No live Worker execution is implied.
- Production dependency audit: zero reported vulnerabilities.
- Standard desktop/mobile Chromium: 76/76 pass.
- Nine-source/seven-question retrieval fixture evaluation: macro recall@8, precision@8 and source attribution each 1.0 for this run. These are deterministic fixture results, not live quality.
- Disposable restore drill: 15/15 pass, including KNOWN GAP reproductions and manual reconciliation. This proves the procedure locally, not Neon recovery durability.
- Disabled-provider HTTP pilot acceptance passes, including PostgreSQL restart.
- Canonical desktop/mobile lifecycle and renderer checks: 4/4 pass. Isolated intelligence-browser rerun: 10/10 pass. Repaired standalone fixture HTTP intelligence acceptance passes, including database restart.
- Production-build CSP rerun: 1/1 pass with explicit CLI `--timeout=90000`, unchanged test assertions. The case took 43.6 seconds (57.7 seconds with setup); the initial 30-second attempt failed. No CSP violations or page errors were reported. This is local Pages emulation, not served authenticated live headers.

### Repair found during execution

The standalone `test:intelligence:acceptance` expected all three sources for a direction-only question. The existing retrieval evaluation correctly expects the two direction sources; the interface source is a distinct decision. The repaired harness checks the original narrow question against those two sources, then explicitly asks about the interface before requiring all three. All existing deletion, source, isolation, export and restart assertions remain. This changes the acceptance harness, not application recall behavior. Independent review is still required before merge; no independent approval is claimed.

### Harness limitations and failures

The first intelligence browser attempt overlapped the disabled-provider pilot's database restart: its mobile case failed (9 passed/1 failed). This was an orchestration error in this audit; the subsequent sequential rerun passed 10/10 without overlapping restarts. The initial CSP test timed out during its software-WebGL frame probe with no recorded CSP violation or page error. The isolated rerun passed with the documented larger CLI timeout; the original failure remains retained. Software rendering does not certify physical-device performance.

## Live observations and documentation drift

`https://monolith.sabrathena.com` responds. Seven custom-domain paths (root, session, captures, export, graph, intelligence status, GitHub status), default Pages session and recorded deployment-host session all returned HTTP 302 to Cloudflare Access with no-store. Response bodies were discarded; tokens/cookies and redirect query strings are not retained. Chromium reached the actual Access sign-in page. No authenticated application page or owner data was read. This proves interception of these requests, not a complete bypass/security assessment or owner identity verification.

The top deployment handoff says processing is disabled, while the November 13 record describes enabling it and a November 16 owner report says enabled. Current runtime state is **unknown**. The latest historical API version mentioned is `76d495cd-1465-4cf6-9186-0ac994b1c234`; that is a Cloudflare version UUID, **not a source commit SHA**. Pages `050931bd` is also historical. Do not equate either with audited main. PR #23's context fix and #22/#24's adapter fixes are merged locally but not freshly verified live.

The deployment handoff still lists credential cleanup as unverified even though its November 15 section records owner-reported rotation/revocation. Do not request another rotation on that contradictory record alone; verify configuration safely first. Never reproduce old credential values.

## Exact external blockers and owner actions

1. Connect the existing Cloudflare/Neon accounts and an authenticated owner browser session through a secure mechanism. Do not paste keys, passwords or cookies into chat. Read current Worker/Pages version metadata, bindings, migration ledger, effective role privileges and logging settings. Record the exact served commit; do not deploy just to discover it.
2. Supply the existing approved provider endpoint/models/dimensions/prices and privacy terms, plus application and provider limits through secret/configuration storage. Verify current remote mode on API and processor. There is no scheduled processor in the historical handoff; select the existing CLI runner or explicitly approve scheduling.
3. Execute `live-acceptance-corpus.json` using real processing on disposable synthetic data. All 20 memories and 24 predefined questions are prepared; **none has been evaluated against a live provider**. Score correctness, exact evidence, relevance, abstention, chronological changes and context leakage; retain actual token/cost/latency evidence. App usage reservations are not invoices.
4. Inspect existing GitHub App setup; configure only missing pieces. Use explicitly selected repositories and keep import gated until privacy/recovery acceptance. Test replacement, retirement, interruption, revoked access and cited project recall. This workspace's GitHub repository connection is not Monolith's App installation.
5. Establish durable recovery appropriate to valuable memories. The reported Neon Free six-hour history/no-snapshot setup is disposable staging. The manual tombstone list is the only post-snapshot deletion record; total DB loss without a recent list can resurrect deleted knowledge. No destructive drill against owner data is authorized. Complete scratch live recovery with processed derivatives and stale retries before pilot acceptance.
6. Run the authenticated deployed browser journey, sign-out/fresh-session checks, physical mobile/WebKit and current-version foreign-subject denial. Obtain independent review and explicit authorization before any merge, deployment or production configuration change.

## Cost and starting use

No live-provider requests were made in this audit; fixture usage cannot estimate production AI spend. A defensible monthly total is unavailable because current configured prices, provider limits, Cloudflare tier/usage and invoices could not be inspected. Neon Free is an owner-reported plan, not a newly verified bill. Calculate the estimate from actual extraction/query token counts at configured rates plus the observed service subscriptions/usage; include failed-request reservations separately from actual charges.

For disposable experiments, open the origin, use the existing owner Access login and save only synthetic/nonessential text. Confirm it survives reload before continuing, inspect exact original evidence and processing state, and export anything worth retaining. Do not rely on natural-language intelligence until remote processing is verified, and do not entrust important personal knowledge until the private-pilot gates pass. Image, voice and file capture remain unavailable.
