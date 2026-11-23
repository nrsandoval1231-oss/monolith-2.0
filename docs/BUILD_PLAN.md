# Bounded implementation sequence

Approved VPS preparation (2026-11-22): owner separately approved the SSH-only
check, which passed, then approved VPS preparation. Inspection found existing
Docker/Git, four containers (two running: n8n and Traefik), and inactive UFW.
Preserve those services and current firewall/SSH settings; do not apply the
runbook's empty-host firewall assumptions. Created password-locked monolith user,
Docker group membership, restricted SSH directory and isolated /opt/monolith
directories. Installed only the existing public key; monolith login/Docker access
passed. Staged canonical source e113c198eb97b59a99ec6746410c89c3853c5003 with
SHA256 verification. Both images built on the VPS; tools report PostgreSQL 17.12.
Final inspection: n8n and Traefik still running, zero Monolith services, zero
secret env files. No Monolith processing/provider call is authorized by preparation.
No Neon roles/migrations, Cloudflare deployment, live backup or model run occurred.
Sanitized VPS receipts are in the existing local-verification folder. Next:
independent evidence review, update the handoff/PR, and stop before secrets/live
data-plane operations. Host firewall/SSH hardening needs a shared-host plan that
preserves existing services and admin access; it was deliberately not applied.
Independent review's daemon-access evidence finding was repaired by actual
docker info as monolith; scoped re-review accepted limited preparation, with
payload provenance qualified. PR #43 merged externally through e113c19; this
record is on ops/vps-preparation based on main1f717727310ec8d8098438b0f52c1713960ab413.
Owner was asked to choose shared-host use versus another VPS; keep Monolith stopped
pending that decision and all subsequent specific live-action approvals.

Live-step preparation (owner: keep going, 2026-11-22): local verification is
complete. Update the existing D018 handoff, correct the VPS runbook's stale
extract-v5 example and misleading "dry check" label (`--once` processes a live
batch of up to two jobs), and prepare a specific SSH-only approval request.
Local inspection found an SSH client and one default key, no project SSH config,
and no private API deployment config. Offline `ssh -G` accepted strict existing-key
options with IdentitiesOnly=yes and one effective identity; no server was contacted.
Independent review's SSH-identity and migration-order findings were repaired and
scoped re-review found no remaining material issue. Source/preflight/review text
receipts are retained in the existing local-verification folder. Update PR #43,
then ask approval for SSH only.
No deployment, VPS setup, fingerprint acceptance or provider spend is authorized.

Local Linux validation (owner approved, 2026-11-22): test the unchanged backup
program in Ubuntu WSL on this PC, separate from the retained native Windows
failures. Start from `49bafb6177f5524f068a8691d8708889dbe5fb69`; use actual
PostgreSQL 17 clients and age, an isolated Linux source/dependency copy, and only
the disposable local PostgreSQL 17 `_test` database. Do not replace Windows
node_modules or relax assertions. No live database/provider/VPS/deployment.
Installed only client 17 and age (no upgrades/removals; the existing client 18 stays
default). Process PATH selects PostgreSQL 17.12. Results: restore 33/33, full suite
50/50 files and 346/346 tests (zero failures/skips), typecheck, all 3 application
builds, and format pass. Eight source/package hashes match the Windows checkout.
Receipts and redacted commands are in `tests/evidence/local-verification/linux/`.
Independent Astra evidence review found no material issue and confirmed all 1,224
archived files match the tested tree. The owned Linux scratch database and source
copy were removed successfully; other local databases and installed tools remain.
Next: update open PR #43 and stop. Native Windows backup failures and all live
owner gates remain open. No new program code was needed for Linux execution.

Local continuation (owner: keep going, 2026-11-22): branch
`fix/windows-local-verification`, based on merged main
`50fb76be8bf4238dec71f379884153734aabae4a`. PR #42 was merged externally during
the continuation and contains only the initial `69f12d9` checkpoint. The follow-up
contains the worker test repair and continuation receipts; no builder merge.
Install the explicitly required host PostgreSQL 17 and age tools, rerun native
checks, and repair the Windows worker-handler test without relaxing Linux real
SIGTERM acceptance. Three bounded Luna tasks cover worker test repair, read-only
native restore diagnosis, and read-only dependency assessment. No provider/live
database/VPS/deployment authority is added. Age 1.3.2 and PostgreSQL 17.12 tools are
installed on Windows user PATH (official binary ZIP after two canceled installer
launches). Worker handler test now passes 8/8; removing the idle wake call makes
the test fail, restored code passes. POSIX retains real SIGTERM delivery. Native
full verify: typecheck passed; 48 files passed/2 failed, 333 tests passed/13 failed,
zero skipped (346 total). Previously skipped backup tests now run: 2 pass/12 fail
at Windows-to-Bash path boundaries. Native restore completes3 checks before
external mkdir fails. Preserve exact privacy assertions; no native restore pass.
Application builds 3/3 and format pass. Independent continuation review found no
material source issue; historical doc labels and mutation procedure were clarified.
Owner was asked whether to add separate local Linux verification or undertake full
native Windows support. Existing dev-tool audit fixes require a
separate dependency topic. Retain continuation receipts in the existing
`tests/evidence/local-verification/continuation/` folder. Independent review found
no material source defect; publish one bounded follow-up PR. Alpha remains NO-GO.

Local Windows verification checkpoint (2026-11-22): branch `verify/local-windows-alpha`,
base `e39bac39c9d16cd809a631c1628a384272eda907`. Scope is local PostgreSQL 17,
the existing verification commands, and both VPS image builds/runtime packaging;
one PR, no merge/deployment/provider calls. Acceptance requires retained text
receipts in `tests/evidence/local-verification/` with exact counts and unavailable
checks identified. Docker runs; the default port belongs to an existing PostgreSQL
process, so the local compose port is now configurable and this run uses 55437.
Migration passed on PostgreSQL 17.11. Host tools `psql`, `pg_dump`, `pg_restore`,
`age`, `age-keygen` are missing on PATH; the native restore drill remains blocked
without substituting container tools. Full verify: 330 passed, 2 failed, 14 skipped
(47 passed files, 3 failed files). Missing host backup tools and Windows SIGTERM
semantics remain open. Both images built; all three application builds and format
passed. Fixture read-only startup and Linux shutdown (3/3) passed. Independent
review found no material issue in this bounded, partial verification candidate.
Next: open one PR and stop. Owner chose to leave SSH unverified and revisit the
still-scheduled Windows backup task only after VPS backups pass. Alpha remains
NO-GO until the nine owner actions have live evidence.

Final hosted checkpoint: exact 6ce4300ef58e7d72b240e17f8e4a0065d7a762ee deployed
and source-certified across both enabled staging Workers and clean Pages.
297 tests/typecheck/build and independent role-repair review passed; exact live
lead query now cites its source. Browser capture/correction/reprocess/export,
refresh/new-tab persistence and desktop/mobile layout checked. Disabled processor
preserved a queued source; a guarded expired-lease simulation was reclaimed by
the actual cron, completed at attempt 2, then idle cron did no work. This was
simulated interruption, not a real crash. Four synthetic sources deleted via UI;
cross-tab/stale bookmark/recall/export/Explore exclusions observed. Final global
ledger USD 0.344259 / 312 operations / zero unresolved; zero captures/memories/jobs,
123 retained tombstones and usage intact. Remaining: intermittent source-open
timeouts, session/device/HTTP cases, media, approved GitHub integration, durable
recovery/privacy/total operating cost. Final evidence review and publication of
evidence-only checkpoint pending. Separate final Astra review now accepts the
bounded synthetic evidence with no new code/budget/attribution blocker and keeps
private pilot NO-GO. No production change or merge.

Live activation checkpoint: owner confirmed replacement credential/revocation;
replacement installed through stdin on both isolated Workers. Source 725d726
enabled with the shared USD 20 cumulative cap. Real browser captures, scheduled
extraction, source inspection, corrected decision recall and complete export
worked. Lead query failed despite an explicit current source; narrow quotation
repair independently reviewed and verified with 297/297 tests, typecheck/build.
Next deploy repaired candidate, retry exact browser question, complete controlled
disabled-processor/expired-lease recovery and retain final cost/evidence. A
schedule-pause attempt did not stop an already scheduled event; exact cron was
restored. Do not label that attempt an outage pass. HTTP harness still lacks a
normal cached Access token; existing owner browser session works. No production
change or merge. Earlier checkpoints below are historical.

## Authorized hosted staging activation — 2026-11-17

Owner explicitly authorizes deployment of the reviewed candidate to disposable
staging, enabling AI under the same USD 20 total, and live browser/background
acceptance. No production change or merge. Starting HEAD is
02b92dc71830cd7c76f04360e78a391e1ce30bc5; reviewed AI code is cd53dd7;
current deployed disabled release is 20d8ae5. Prior evaluation cost USD 0.316587
must count against the same cap, leaving USD 19.683413 before new calls.

Three bounded Luna scopes: hosted global cumulative-budget enforcement, release
verification/preparation, and guarded remote HTTP acceptance. Root owns secrets,
deployment and real browser interaction; separate Astra owns independent review.
Existing modules and model_usage can enforce the cumulative cap without a new
service or migration: all owners/dates, global transaction lock before owner lock,
validated completed costs plus full unresolved reservations, atomic reservation
before each provider call. Both binaries must have this guard before remote mode.
Inspect global usage and all-owner backlog by counts only, preserve every usage
row, and disable mode before any rollback to older unguarded code. Keep GitHub
import unapproved. UI/backend tests use explicit synthetic records only.

Next: verify baseline/isolation, implement and independently review the bounded
guard/acceptance changes, commit a clean candidate, deploy all staging artifacts
with matching SHA, verify guarded configs, then enable and observe real cron and
desktop/mobile browser journeys. Preserve prior receipts and new failures under
tests/evidence/hosted-ai-activation. Authentication remains owner-manual if needed.

Activation checkpoint: global staging preflight confirms 295 completed usage
rows / USD 0.316587, no unresolved calls and no capture/job backlog. Both runtime
roles have required column-limited usage updates. Optional global cap and guarded
HTTP harness pass 296 tests across 43 files and typecheck. New source is awaiting
final independent integration review/build before disabled deployment.

A release-preparation agent accidentally emitted the saved provider credential
in tool output. Root interrupted it, informed the owner and requested local
replacement plus revocation; no value is retained in repository evidence. No
provider call was made in this activation. Credential rotation is a required
pre-enable gate. The normal API-client Access login expired without completion;
do not reuse that flow. The existing in-app browser session is available.

Guarded candidate 725d726b8858a33923068605f2bd5d2b28eee116 is now deployed
**disabled** to the two existing staging Workers and canonical staging Pages.
All first-party source maps and clean Pages metadata match; Hyperdrive query
caching stays disabled. Actual new-release disabled cron was observed at 21:15
UTC. Browser Home reload and served release manifest match; mobile layout has
no horizontal overflow. Global usage remains USD 0.316587 / 295 completed
operations, zero unresolved calls and no backlog. No production change or merge.
Current receipts: tests/evidence/hosted-ai-activation/README.md. Further provider
activation and live AI acceptance remain blocked on the requested replacement
credential; no exposed credential was used by this activation. After owner
confirmation, install the replacement through secret stdin, keep RELEASE_SHA
pinned to 725d726 when toggling remote mode, and verify both guarded runtimes
before tests. Do not reuse a timed-out cloudflared login. Preserve all usage rows.

## Authorized synthetic live-AI evaluation — 2026-11-17

Owner explicitly approved the prepared 20-memory/24-question evaluation and
raised the total spending authorization to **USD 20**. This supersedes the earlier
USD 1 cap; it does not authorize production, unrelated data or unlimited calls.
Starting branch `fix/launch-acceptance-question`, HEAD
`48379f1b20c229333f9f1d528048f50a4fb69555`; deployed runtime remains `20d8ae5`.
The secure connector flow was not used to create a key. Owner instead supplied
the existing key in ignored `private/activation-processor.env`; its accidental
`.txt` extension was corrected without printing its contents. Authenticated model
metadata GETs returned 200 for both configured models. No extraction/embedding
calls have run yet. Existing public prices and API privacy terms were rechecked;
account-specific retention/opt-ins and invoice totals remain unverified. Only
the explicitly approved synthetic corpus may be sent.

Three bounded Luna builders own a cumulative budget helper, offline citation
audit and live corpus runner in separate test-harness files. Existing fixture
evaluation is intentionally not reused as live evidence: it seeds a deterministic
model and requires a `_test` database. The new runner reuses the actual existing
model/processing/recall/lifecycle modules against isolated disposable staging.
Its stable synthetic owner and all-date reservation ledger preserve the USD 20
cap across reruns; no user/usage deletion can reset it. Astra reviews spend safety
before any paid call, then independently reviews all actual synthetic answers.
Hosted API/processor remain disabled. First reviewed live attempt completed 19/20
sources, then stopped on M11 after three provenance rejections; all 20 captures
were deleted and all 24 unrun questions explicitly retained. Cost from validated
usage was USD 0.064873, gross reservations USD 7.80, no unknown calls. A single
bounded diagnostic confirmed the model selected correction provenance although
the input correction container was null (additional USD 0.003058). The correction
word in the original note must not select a different source container. Repair
clarifies the extraction prompt, versions it as v6 and preserves strict validation.
The full isolated test suite passed 264/264 before this prompt repair. Default
local DB authentication failed; the successful suite used a separate disposable
test DB, not staging. Next: review exact prompt and reconciled budget code, rerun
the corpus within the unchanged USD 20 total cap, independently assess all actual
answers, and retain costs and quality separately from attribution checks.

Second attempt: all 20 sources processed on their first attempts (including M11),
all 24 recall requests completed, and all 20 synthetic captures were deleted.
This is execution success, **not quality acceptance**: unrelated entity matches
flood answers and unsupported phone/URL/general-knowledge queries fail to abstain.
Independent baseline review is retained in the live-evaluation evidence folder.
Fresh read-only ledger: USD 0.133604 configured-price total across both attempts
and diagnostic, zero unknown calls, zero synthetic active captures/jobs/memories/
embeddings, 40 tombstones. Budget reconciles only validated completed token costs;
unknown/failed reservations remain fully charged against the same USD 20 cap.
Internal daily reservation ceilings (USD 100 / 3M tokens) are separate from that
hard cumulative spend gate. Final pre-quality-repair checks: 267/267 tests,
typecheck and all builds passed. No hosted deployment or production change.

Active repairs: one Luna owns tightly coupled recall relevance/abstention;
one owns extraction of third-party product requirements without obeying source
instructions; one owns independent varied-data recall regressions. Astra owns
the actual-answer quality review. Next: integrate repairs, run the isolated full
suite, obtain exact-candidate review, execute another bounded live attempt, and
review all actual answers before updating pilot readiness. Do not equate the
runner's execution status with quality acceptance.

Quality-repair checkpoint: the varied fixture matrix now covers 35 questions
over 23 synthetic sources, including supported contact/schedule controls and
unrelated-subject cases. Three unsuccessful repair iterations triggered Astra
escalation; Astra authored the final bounded relevance fixes. A separate Astra
critic then found and reproduced late historical notes suppressing current
facts, plus unknown subjects borrowing other projects' answers. Both were fixed
with four additional real-repository regression cases. Final frozen recall blob
`bdb1e014af00e6f9a3a3c66bb651de1c17da5f90`, temporal tests
`51010483e85da8b441c3c368f478d1840d0c008d`; separate critic scoped re-review
cleared them conditional on the new full suite. Typecheck/build pass; 273-test
isolated full suite is running. Harness blob
`78bc5a738b7420344c511126db8b9181ba505858` separately cleared with 25 focused
checks. Internal token reservation headroom is now 6M, because prior validated
operations already consumed 2.06M reserved tokens; the USD 20 actual-plus-unknown
cap and all ledger rows are unchanged. No paid calls since attempt 2. Next:
commit the verified code candidate, execute attempt 3 through the same ignored
operator wrapper, obtain independent review of every actual answer/extraction,
refresh the live ledger and final report, and retain the source SHA explicitly.

Live continuation: code candidate `45b91f6e35b69da574631df4c4a52cdf092828b4`
passed 273 tests, typecheck/build and separate review. Attempt 3 processed all
20 sources and answered all 24 requests; independent review found 23 substantive
passes and one false abstention on semantic retrieval versus vector search.
General concept aliases and an actual-provider-metadata regression were added
in `d3b712231f3dd7b989cc357bca8a23d494b7d267`; 274 tests/full checks passed.
Attempt 4 again executed all cases, but real extraction variability exposed a
person-versus-relationship role classification gate and split-budget confirmation
logic. Independent review records 22 substantive passes, Q01 failure and Q14
partial, with all source quotations valid and no invented fact. These are not
quality passes. Two exact replay regressions guide a final bounded repair/run.
The ledger after attempt 4 reports USD 0.250989 configured-rate total across
231 completed operations, zero unknowns, zero active synthetic records and 80
tombstones. Hosted runtimes were rechecked disabled at `20d8ae5`; no deployment,
merge or production change. Next: repair only those two reproduced defects,
run final checks/review, perform attempt 5 within the same USD 20 authorization,
then publish the actual outcome without relabeling failures or looping indefinitely.

Final evaluation complete: candidate `cd53dd7491a65bc0484128455c917d9fdcc040ba`
passes 277/277 tests across 41 files, typecheck and builds. A separate Astra critic
independently reviewed all 24 final live answers, all 27 interpretations and all
28 cited evidence occurrences: scoped synthetic quality PASS, no remaining
material finding in that sample. Final actual-source regressions cover role
classification variability and split-budget confirmation, without lowering
similarity thresholds or source validation. All earlier failures remain retained.
Fresh ledger: USD 0.316587 configured-rate total across 295 operations, zero
unknown usage, USD 19.683413 available under the USD 20 cap. Zero
evaluation-owned captures/jobs/memories/embeddings remain; 100 tombstones and the complete usage
ledger are preserved. Both hosted runtimes remain disabled at `20d8ae5`; final
candidate is not deployed. NO-GO private pilot remains due to hosted AI/browser,
media, GitHub, durable recovery, account controls and wider acceptance gaps.
Current report: `tests/evidence/live-ai-evaluation/README.md`; exact final review
and raw results are linked there. No further paid calls, merge or production
changes are scheduled. Next: retain the final evidence in the draft PR and use
the report's concrete operating/data/recovery gates for the next authorization.

## Authorized disposable staging activation — 2026-11-16

Owner now explicitly authorizes implementation and deployment to disposable
staging using existing resources, but no merge, production change, paid service
or provider call. Preserve legacy staging data. File/image/voice capture remains
unavailable under the existing architecture; test and report this boundary.

- [x] Three bounded Luna builders: API release header, scheduled entry reliability,
      and guarded live acceptance tooling. Shared checkout uses disjoint ownership.
- [x] New empty `monolith_activation_staging` in the existing staging-only Neon
      project, migrations 001–010, distinct API/processor LOGIN roles and Hyperdrives.
      Verify-full TLS, cache-off and forbidden original/tombstone grants checked.
- [x] Live synthetic logical backup and isolated Neon scratch restoration: 15
      checks including processed fixture derivatives, deletion reconciliation and stale
      POST 410. Failed tooling attempts retained; no owner data copied or restored.
- [x] Independent Astra review found cleanup/assertion defects; repairs and scoped
      re-review passed. Real provider, PITR and private-pilot readiness remain excluded.
- [x] Final integrated verification: 240/240 tests, typecheck/builds; exact source
      `20d8ae545ced19cc5d3b93a49a923a722c6d469d` committed and deployed disabled.
      API/processor source maps and Pages clean metadata match; isolation verified.
- [x] Actual five-minute cron: platform ok, disabled, zero processed/failed and
      matching release SHA. No provider/DB work claimed.
- [x] Local desktop/mobile fixture intelligence browser suite: 10/10 pass.
- [x] November 17 authenticated owner, served release manifest and disabled-mode
      browser capture/export/deletion journey; phone-width layout observed.
- [ ] Full served-asset/header capture, standalone HTTP retries/outages,
      real-provider/GitHub, physical-device and WebKit acceptance.

The expired owner session was manually renewed on November 17. Remaining
boundaries: paid provider calls and account controls, a selected GitHub test
App/repository, durable recovery and
physical-device/WebKit acceptance remain unverified. Current report:
`tests/evidence/staging-activation/README.md`. NO-GO for valuable personal data;
conditional disposable staging only. No PR merged.

November 17 continuation: owner manually reauthenticated. Deployed session owner,
disabled-mode API, served release manifest, capture/reload/new-tab, two correction
versions, complete export, literal search, accessible Explore and 390x844 layout
were observed. Own disposable record deleted; cross-tab invalidation, missing
bookmark/search/graph and complete post-delete export/tombstone verified. No
provider call or runtime change. Dedicated HTTP stale-key/retry/outage cases,
broader Cloudflare logout, real provider/GitHub and physical/WebKit gates remain
open. Receipt: `tests/evidence/staging-activation/live-browser-20261117.json`.

Source commit/deployment receipts and readiness report will be retained under
`tests/evidence/staging-activation/`. The former `monolith_staging` database and
its historical deployment resources remain recoverable and are not copied into
the new database. The two new runtime configurations pin processing disabled and
GitHub imports unapproved until the owner's separate authorization/controls pass.

## Operation-first continuation — 2026-11-16

Objective: accept the existing private pilot through live security, persistence,
recovery, provider and GitHub/browser gates; preserve architecture and owner data.
Branch `fix/launch-acceptance-question`, starting HEAD
`8f114da2e33fe94f687e7204153d1e050febd828`; fetched main remains
`d635c294ac48f613d543521f2a7a58e6cc4a8b3a`. PR #27 remains draft/unmerged.

- [x] Read-only Cloudflare deployment/settings/source and Neon metadata inspection;
      retain sanitized receipts in `tests/evidence/launch-audit/continuation/`.
- [x] Independent Astra review of PR #27: no material findings in the bounded
      test/evidence change; runtime/live acceptance excluded from that review.
- [x] Fresh 221-test/typecheck/build verification and sequential standalone fixture
      acceptance, including DB restart. Retain failed dynamic-port attempt and rerun.
- [ ] Complete owner Access sign-in and authenticated deployed acceptance. First
      owner attempt returned `invalid state`; fresh login flow reopened.
- [ ] Establish durable recovery and provider account privacy/spending controls;
      real-provider corpus and imports remain unrun.
- [ ] Obtain explicit release authorization before applying migrations, grants,
      deployment or production-mode changes; no such changes authorized by this task.

Findings: live API mode is remote (`extract-v4`), latest version
`76d495cd-1465-4cf6-9186-0ac994b1c234`; no processor Worker or cron. Neon live
schema stops at 008; GitHub migrations 009–010 and adapter routes are absent live.
Downloaded source-map first-party code matches four historical commits, including
`9dc268f54265608d76fb5a54f0f7c509e9e60ba5`; this does not identify a unique release
SHA. Pages deployment `050931bd` records a dirty working tree, so its metadata SHA
cannot certify exact served source. Six-hour history, no snapshots/schedule and
manual deletion reconciliation still limit the system to disposable staging.

Next: finish owner sign-in, inspect only synthetic live journeys, preserve failures,
then request the precise missing release/configuration authorization if required.

## Validate and merge — 2026-11-11

Owner explicitly authorized validation and merge. Code candidate
`2bbbb7ced989165bdb7e612617052512432fecd3` is one commit ahead of fetched
`origin/main` at `21507f781b5676a7642184c28e38c56ad5f0d594`, with no base drift.
Working branch: `deploy/monolith-private-staging-20261111`.

- [x] Fresh typecheck, build, format and production audit (zero vulnerabilities).
- [x] Fresh isolated browser suite: 72/72; Pages CSP: 1/1.
- [x] Read-only live check: signed owner, exact CSP, deployed bundle hash, API
      access, processing disabled and protected alternate hostnames; no memories read.
- [x] Independent source/security/artifact audit; qualify retained RED evidence,
      redact remaining local paths and distinguish checkout-byte/Git-blob hashes.
- [x] Full database/API suite: 160/160 across 20 files, with explicit remote-DB
      test/hook timeouts of 60 seconds; no application deadlines changed.
- [x] Final independent review and fresh sanitized receipts retained. The owner
      authorized merge; GitHub records the authoritative PR/merge result. No GitHub
      Actions or new deployment is part of this integration.

## Private staging deployment — 2026-11-11

Objective: inspect the repository, repair deployment blockers and deploy private
single-owner staging at the owner's selected `monolith.sabrathena.com` hostname.
Baseline `21507f781b5676a7642184c28e38c56ad5f0d594`; branch
`deploy/monolith-private-staging-20261111`.

- [x] Preserve the interrupted deployment receipts; use dedicated synthetic Neon
      databases without changing the unavailable Docker installation or other apps.
- [x] Prevent duplicate StrictMode session initialization from resetting an open
      composer. Retain the passing regression and reviewed source hashes; the dedicated
      unguarded reproduction was local, not a committed RED test receipt.
- [x] Repair temporary-role membership and pooled-connection identity in the
      PostgreSQL tests; check actual permission denials and preserve the concurrent
      processing assertion with bounded condition polling.
- [x] Verify typecheck/build/format, zero production audit vulnerabilities,
      retrieval fixtures, 72 browser cases, one Pages CSP case and 31 focused runtime
      cases. The earlier full run was 157 passed/3 failed; those three failures were
      repaired and covered by the focused final run, not relabeled a full-suite pass.
- [x] Independently review security, source preservation and lifecycle; create
      owner-only Access over the custom/default/wildcard Pages hosts, restricted
      runtime LOGIN, TLS-verified/cache-disabled Hyperdrive, Pages and API routing.
- [x] Verify live headers, owner access, origin/bypass denial and synthetic
      capture/reload/retry/correction/export/delete/tombstone behavior. Remove test
      captures; retain sanitized receipts, source/asset hashes and review.

Deployed Pages `050931bd`; API `6d02131b-01b5-4bb9-8457-e99bb409f400`.
Processing remains disabled; no provider key, processor cron or uploads enabled.
No merge or GitHub Actions run. Details: [deployment checkpoint and evidence](../tests/evidence/deploy/README.md).

Next action before real memories: choose production backup retention, verify a
scratch restore with deletion-tombstone reconciliation, then obtain the separate
real-data/provider pilot decisions. Physical-device/WebKit acceptance and live
second-signed-identity testing remain unperformed. Current acceptance is private
synthetic staging, not the 100-capture quality pilot.

0. Scaffold package manifests, TypeScript configs, local development, environment examples, database migration framework and basic smoke checks.
1. Implement identity, tenant-scoped capture and original storage; test idempotency.
2. Add processing queue, versioned extraction and source spans; test retries.
3. Add hybrid retrieval and grounded question-answering; test abstention and citation validity.
4. Add correction, deletion, export and memory relationships; test lifecycle and isolation.
5. Add audio/image interpretation and pilot instrumentation.
   Each slice: scoped PR, commands and receipts, tests, review findings, no automatic merge or deployment.

## Current slice: reliable text capture (2026-11-07)

Spec: PRD sections 4, 7 and 9, narrowed by the Phase 1 builder directive.
PR #1 verified merged at 4c7c2df before implementation.

- [x] Foundation and persistence: npm workspaces, strict TypeScript, React/Vite,
      Hono Worker, PostgreSQL/pgvector migration runner and transactional owner-scoped
      capture repository. Prove original preservation, durable reconnect, concurrent
      idempotency and conflicting key rejection against real PostgreSQL.
- [x] Authenticated API: Cloudflare Access JWT validation (issuer, audience,
      expiry, allowlisted subject); explicit local-only development identity.
      Test missing/forged identity, ownership, validation, origin checks, outages,
      and list/detail/keyword retrieval. No model answers.
- [x] Capture UI: near-empty obsidian home, See/Speak/Write, question field,
      text composer, saved list and source detail. Preserve unsaved text and retry
      key after failures, scope drafts by identity, accessible mobile/desktop.
      Browser tests must cover failed save, retry, reload and a fresh session.
- [x] Integrated verification: typecheck, deterministic DB/API tests, production
      build, desktop/mobile browser tests and retained synthetic-data screenshots.
      Independent final review of security, attribution and lifecycle; fix material
      findings, then open implementation PR without merging or deploying.

Implementation choices: Access provides private single-user sign-in without
introducing a new auth service; development identity is never production auth.
Originals remain immutable. Processing/provenance contracts are scaffolding;
See/Speak explain unavailability. Keyword search is labeled basic retrieval.
Dependencies provide the requested stack, SQL driver, JWT verification, runtime
validation, and repeatable tests; existing modules contain documentation only.
No extra service beyond the canonical database, and no GitHub Actions.

Verification completed: 16 database/API tests, 14 desktop/mobile browser checks,
strict typecheck, formatting, production bundles (Worker dry-run), production
package audit, and live local database restart/reconnect. Receipts and independent
review findings/disposition live in `tests/evidence/`. Both material review
findings were fixed with observed failing then passing browser regressions.
No production service was provisioned; no merge or deploy was performed.

## PR #3: ownership, lifecycle and trust

Base verified: PR #2 merged at f5cebd0. Canonical PRD remains authoritative.
No new runtime dependency/service is needed: existing PostgreSQL transactions,
Hono, React and test harness cover this milestone. This section records the
implementation choices rather than introducing a parallel product specification.

- [x] Add migration 003: content-free deletion tombstones and retained audit
      metadata; append-only user corrections; transactional future-object cleanup
      intents. Existing derivative foreign keys cascade on capture deletion.
- [x] Implement owner-scoped lifecycle repository/API. Serialize creation and
      deletion by submission key; 410 on attempts to reuse deleted keys. DELETE is
      200 with a receipt for an owned original or tombstone; 404 for unknown/foreign
      IDs. Corrections append with optimistic version checks and retry keys; never
      mutate originals. History is paginated and inspectable.
- [x] Implement JSON schema v1 export using one repeatable-read transaction,
      cursor batches and explicit byte/row/time limits. Fail before sending a file
      if limits/storage fail; never present a partial export as complete. Include
      all active originals, correction versions and available derived metadata.
- [x] Integrate restrained detail controls, confirmation, correction history,
      export and local-draft cleanup. Keep text from failed corrections in memory;
      on deletion invalidate saved views and matching pending draft keys in open tabs.
- [x] Document active data, browser storage, future objects/derivatives, audit,
      exported files and operator-owned backup expiration. Do not invent a retention
      period or imply that backup/R2 cleanup exists.
- [x] Run migrations twice, regression and new tests, desktop/mobile browsers,
      typecheck/build, formatting and dependency/security checks. Retain receipts and
      independent review; fix material findings, open PR, never merge or deploy.

Review focus: delete/create and delete/correction races; partial export or mixed
snapshots; cross-owner metadata leaks; browser copies resurrecting deleted keys;
truthful active-data versus backup/object deletion status. All receive targeted
regression tests. Production backup retention remains an explicit operator gate.

PR #3 verification: 33 real-DB/API tests, 28 desktop/mobile browser checks,
migrations/rerun, typecheck, web/Worker dry-run builds, formatting, dependency
security audit and PostgreSQL restart/reconnect. Independent review found two
material UI lifecycle gaps; both have observed RED→GREEN regressions. Retained
receipts: `tests/evidence/lifecycle/`. Runtime grants were additionally verified
with a temporary restricted role. No production deployment or merge performed.

## PR #4: memory intelligence

Baseline: merged PR #3 fa142f3a verified. Clean npm ci, 33 DB/API tests, builds,
30 browser tests and local PostgreSQL restart passed. Existing formatting failure:
`tests/browser/lifecycle.spec.ts`. No model credentials are present; deterministic
fixture mode is explicitly permitted by the user. Live behavior remains unverified.
No added service or external dependency is needed; existing pg/pgvector, Zod,
fetch, Hono and React cover the work. Local workspace dependencies may be linked.

Coordinator owns API/UI/export/config integration and docs. Two bounded builders
own processing and retrieval respectively; a fresh final reviewer owns no code.
Shared TypeScript interface: packages/contracts/src/intelligence.ts.

### SQL interface contract (builders coordinate before diverging)

Migration 004 extends existing memories with `memory_type`, `source_kind`,
`correction_id`, `subject`, `predicate`, `value`, `entities text[]`,
`temporal_state` (current/historical/uncertain), `attribution`, `processing_version`,
`source_revision`, `job_id`, `is_current`, `candidate_key`, generated `search_vector`.
Existing `text` is normalized exact supporting quote (not unsupported model prose);
span_start/end, source_sha256, confidence, model, prompt_version, review_state and
created_at retain provenance. Add unique(owner_id,id) and relevant owner/source keys.

`memory_embeddings`: id, owner_id, memory_id, embedding vector, model, dimensions,
created_at; composite owner/memory FK cascades. `memory_relationships`: id, owner_id,
from_memory_id, to_memory_id, type, rationale, confidence, status, created_at;
both composite owner/memory FKs cascade; unique(owner_id,from_memory_id,to_memory_id,type).
`memory_reviews`: id, owner_id, memory_id, version, decision, idempotency_key,
created_at; append-only history, composite owner FK cascade, unique(memory_id,version)
and unique(owner_id,idempotency_key). No AI output is a user review.

Extend processing_jobs with source_revision, generation, lease_token,
lease_expires_at, available_at, created_at, finished_at, request_key; new unique
(capture_id,processor_version,source_revision,generation), unique(owner_id,id),
unique(owner_id,request_key). Existing statuses remain pending/running/failed/completed.
Owner-scoped persistent model usage/reservations enforce bounded attempts/tokens/
cost; store no source text or responses. All new derived data cascades on source
or correction deletion. Capture originals and existing user corrections stay immutable.

### Implementation tasks

- [x] A: migration, configurable disabled/fixture/remote model adapter, source-span
      validation, atomic enqueue on opted-in captures and corrections, leased bounded
      PostgreSQL job runner, retry/reprocess, durable usage budgets and safe errors.
      Expose ProcessingRepository(pool,model): enqueue(owner,captureId,requestKey?),
      runBatch(owner,limit?), status(owner,captureId). Expose createOwnerModel(pool,env)
      in packages/db/src/model.ts, returning OwnerModel or null when disabled.
- [x] B: reconcile(client,owner,captureId) transaction helper in db/src/reconcile.ts;
      RecallRepository(pool,model): recall(owner,question,limit?), detail(owner,captureId),
      review(owner,memoryId,input). Return shared contracts. Exact owner/source/revision
      eligibility, hybrid vector/FTS/entity scoring, suggested relationships/conflicts,
      inspectable user overrides, chronological evidence and extractive cited answers.
      Build deterministic evaluation covering all user-specified classes with explicit
      fixture-only thresholds; no invented live model scores.
- [x] Coordinator: authenticated recall/detail/reprocess/review APIs, minimal recall
      sheet and evidence inspection reusing source dialogs, new data in bounded export,
      owner-scoped worker CLI and scheduled Cloudflare boundary, env examples, policy,
      production operations and grants. No UI redesign or unrelated features.
- [x] Integrated deterministic DB/API/evaluation tests, full prior regressions,
      desktop/mobile recall evidence screenshots, real-API acceptance/delete/isolation/
      restart proof, clean install/build/format/security/migrations, retained receipts,
      independent final review and material fixes, then PR #4. Never merge or deploy.

Recall is evidence-led, not unconstrained generation: model classifications are
unreviewed interpretations, source quotes are validated, missing rationales must
be stated. Reprocessing retires old generations rather than overwriting history.
Current recall must match latest correction revision and current processing run.
No cache of recall results. Deleting a source removes embeddings and both endpoints'
relationships; pending/leased work must recheck source and lease before commit.
Default processing is disabled; fixture mode is development-only and visibly
labeled. Remote model use requires explicit configuration, credential, models,
dimensions and pricing/budget/timeout bounds. Backup and export limits remain.

Verification completed: 64 automated tests, 30 prior browser checks and 4 new
desktop/mobile intelligence checks. All five migrations applied to a fresh test
database. Real-HTTP acceptance includes deletion, owner isolation and PostgreSQL
restart. Independent review raised two P2 findings; both have observed failing
then passing regressions. Receipts: `tests/evidence/intelligence/README.md`.
Live provider behavior remains unverified; no merge or deployment performed.
