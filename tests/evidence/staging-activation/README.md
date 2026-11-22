# MONOLITH 2.0 — PRIVATE PILOT READINESS REPORT

Assessment updated: November 17, 2026 (America/Chicago).

**Current result: hosted AI is enabled on exact source
6ce4300ef58e7d72b240e17f8e4a0065d7a762ee.** The
[current readiness report](../hosted-ai-activation/README.md) supersedes all
deployment, cost and pending-credential statements below. It records real browser
and scheduled processing, a repaired recall defect, simulated expired-lease
recovery, 297 passing tests and USD 0.344259 total estimated AI cost. Private
pilot remains NO-GO; earlier sections below are retained historical assessments.

Latest authorized deployment: the guarded candidate
725d726b8858a33923068605f2bd5d2b28eee116 is now deployed **disabled** to
disposable staging. [Current hosted activation receipts](../hosted-ai-activation/README.md)
supersede the deployed-SHA statements below, which retain their earlier audit
scope. Credential replacement is pending before provider enablement; no new
provider calls, production changes or merge occurred.

November 17 live-provider follow-up: the owner authorized USD 20 total for the
synthetic 20-memory/24-question evaluation. Its [retained evidence and current
quality findings](../live-ai-evaluation/README.md) supersede the activation-time
statements below that provider calls, token costs and quality are unmeasured.
The final candidate, `cd53dd7491a65bc0484128455c917d9fdcc040ba`, passes
277 tests, typecheck/build and independent review of all 24 actual answers,
27 interpretations and 28 cited evidence occurrences. Estimated cumulative AI
cost is USD 0.316587 across all five attempts and a diagnostic, with no unknown
usage; the fresh owner-scoped cleanup receipt was independently reviewed. Earlier unsuccessful runs remain
retained. Hosted processing is still disabled and the deployed SHA below is
unchanged; the new AI candidate is not deployed. This is a scoped synthetic
text-pipeline pass, not private-pilot readiness. The linked follow-up report is
the current cost/quality assessment; the deployment-time sections below retain
their historical scope.

**NO-GO — PRIVATE PILOT. CONDITIONAL GO — DISPOSABLE STAGING ONLY.**
The authorized isolated release is deployed. Valuable personal knowledge is not
accepted until provider quality/privacy/budget, remaining acceptance and durable
recovery gates pass. This report distinguishes those blockers from
the implemented and executed work below.

## Release and isolation

- Staging URL: https://monolith.sabrathena.com
- Exact deployed source: `20d8ae545ced19cc5d3b93a49a923a722c6d469d`.
- API version: `b734cba2-4de8-4e56-bf49-0e624441a5b9`.
- Processor version: `d02f9c53-c619-4878-8829-f797848095c1`.
- Pages deployment: `c1d41c42-dd7f-4593-a7fe-8402a38f5771`.
- [Control-plane and source verification](deployment.json): all 28 API and 13
  processor first-party source-map files match the committed source; both runtime
  revision variables match; Pages records the same commit with dirty=false.
  Uploaded web asset hashes are retained separately. On November 17, the
  authenticated served `release.json` matched this SHA and all 60 retained asset
  manifest entries. This compares the served manifest, not a fresh download/hash
  of every served asset. API revision header was not separately captured.
- New `monolith_activation_staging` database was **created empty** in the existing
  staging-only Neon project; no owner data copied. It has migrations 001–010 and
  currently zero active captures/jobs; synthetic lifecycle metadata remains.
  The provider's default branch is named `production`; this is the pre-existing
  staging-only project, not a Monolith production deployment.
- Distinct new API/processor roles, passwords and Hyperdrives. Cache disabled,
  verify-full TLS and direct authorized TLS 1.3 verified. Forbidden original-text
  updates, schema creation and tombstone deletion checked. [Provisioning](provisioning.json).
- Old `monolith_staging` data, binding and historical deployment remain intact.
  The previous synthetic `M20261116A` record was not deleted or copied. The app
  now targets the new isolated database; do not interpret the old list disappearing
  from this new environment as data deletion.
- New processor is scheduled every five minutes with no HTTP route. API and
  processor both pin `MEMORY_MODE=disabled`; GitHub imports pin unapproved.
  The existing API provider secret remains unused; no key was copied into the
  new processor or browser. The activation deployment itself made no provider
  calls or production changes; see the separately authorized evaluation above.

## Features and verification

| Area | Actual result | Remaining boundary |
| --- | --- | --- |
| Text capture/lifecycle | Authenticated deployed save, reload/new-tab persistence, two interpretation versions, literal search, export and deletion observed Nov. 17 | Standalone mutation/retry HTTP harness and adverse outage checks remain unrun live |
| Durable originals | Original preserved across both interpretation versions; complete export includes original and both corrections; deleted source/corrections excluded afterward | Provider-era derivative deletion remains separately fixture/recovery tested |
| File/document uploads | Live control explicitly says unavailable | No upload pipeline/verified object cleanup exists; not marked passed |
| Images/photo capture | Live control explicitly says unavailable | No image pipeline or permission test claimed |
| Voice/transcription | Live control explicitly says unavailable | No recording/transcription provider or live quality claimed |
| Intelligence | Source attribution, leases/retries/quotas and fixture relationships exercised | Remote processing deliberately disabled; 20-memory/24-question live corpus NOT RUN |
| Recall | Grounded/abstention/context regression suite passes | No real-provider factual/citation/relevance/chronology acceptance |
| GitHub | Live Sources panel loads and reports GitHub unconfigured; routes/migrations deployed | No App credentials, approved test installation/repository or actual import; remain gated |
| Export/delete/retries | Actual before/after browser downloads verified; source, corrections, search, bookmark and Explore exclude deletion; other tab invalidated | Live stale-key POST, duplicate HTTP and ambiguous-network retry not exercised; cloudflared has no usable owner JWT |
| Security | Anonymous custom/default/deployment-host requests redirect to Access; worker default hosts/previews disabled | Full live Access policy inspection/foreign valid subject test unavailable |
| Scheduling | Actual cron invocation: platform ok, disabled, zero processed/failed, matching SHA | No remote queue completion claimed; [cron receipt](cron.json) |

Final integrated [verification](verify-final.txt): **240/240 tests across 36 files**,
typecheck, web build and both Worker dry-run builds passed. Focused independent
review ran 19 tests including an injected truncated-create response and verified
same-key cleanup. [Review](review.md). No GitHub Actions were added.

Earlier 239-test verification is retained as an earlier candidate. Historical
221-test and browser receipts remain under the parent launch audit; they are not
relabeled as browser acceptance of this release. Local [intelligence browser
fixture results](browser-intelligence.txt): **10/10 desktop/mobile cases pass**
on the current source with real local API, worker, PostgreSQL and deterministic
fixture adapter. They cannot establish deployed or real-provider acceptance.
Historical tracked evidence was restored to its exact Git bytes after the run;
no regenerated PNG binaries were committed.

## Authentication and browser status

The owner previously completed sign-in. On the former deployment, synthetic
capture, reload, new-tab persistence and two correction-history versions were
observed with the original unchanged. Its extraction stayed waiting with no
processor. Export encountered a browser-control timeout; no export pass was
claimed. Browser control recovered in this activation; the old record was read,
and a deletion confirmation was canceled to preserve the old environment.

The earlier session expired and redirected to Access. On November 17 the owner
manually signed in again, and the new staging home opened. The live session API
returned the configured owner subject; the intelligence status API returned
disabled/processingEnabled:false/semanticRecall:false. No JWT, cookie or owner
identifier was copied into these tracked receipts. The cloudflared cache still lacks a usable owner JWT;
the standalone HTTP mutation harness was not substituted with copied cookies.

The deployed browser journey now verifies synthetic capture/save, reload and
new-tab persistence, exact original, two correction versions, complete export,
literal search, Explore accessible list, zero inferred edges, and phone-width
390x844 no-horizontal-overflow. After authorized synthetic deletion, both open
tabs invalidated, the bookmark showed Capture not found, search had no results,
Explore showed zero captures, and a new complete export omitted source and both
corrections while retaining the tombstone. Final staging is clean and signed in.
Only this run's disposable capture was deleted. [Sanitized receipt](live-browser-20261117.json).

This is browser emulation, not physical-device or WebKit acceptance. The normal
manual reauthentication was observed; explicit logout/re-login was not run.
Cloudflare's [documented logout](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
revokes sessions across applications, so that broader sign-out was not performed
as a Monolith-only test. The owner's other sessions were preserved.

The observed `invalid state` page belongs to Cloudflare's outbound OAuth callback,
before Monolith is reached. No reproducible application-side OAuth/state defect
was established. Monolith's separate GitHub OAuth fences are regression-tested;
do not rewrite them to work around an unrelated Access callback. No protected
credential/MFA dialog was automated or Access policy weakened.

## Recovery

[Live logical backup and isolated Neon restore](recovery.json): **15 checks pass,
cleanup true**. Synthetic sources were processed through the deterministic
fixture adapter, with actual persisted memories/embeddings/relationships/jobs.
The backup preserved pre-backup tombstones; a later deletion reappeared after
restore as expected. Reconciliation removed sources and derivatives, preserved
tombstones, returned stale POST 410, and retained the surviving source/embedding.
Only the scratch database created by that invocation was dropped.

Failed attempts are retained: wrong fixture-adapter invocation, backup-tool CA
trust, ordinary PostgreSQL incompatibility with Neon's `pg_attver` metadata, and
an incorrect derivative-column assertion. These were tool/harness defects, not
successful restore evidence. TLS verification was retained; the final dump used
the current trusted CA bundle and restoration used compatible isolated Neon.

This proves a **logical backup/restore**, not a new Neon PITR drill or full service
rollback. A synthetic-only local backup and its tombstone list remain ignored;
their hash is in the receipt. Neon still provides six-hour history, no snapshots,
and no independent automated deletion journal. This is insufficient durable
recovery for important memories. No paid retention was selected. Restore/release
instructions are in [the existing runbook](../../../infra/cloudflare/README.md).

## Cost and performance

- No Monolith provider calls were issued by this activation. Both deployed
  runtimes are verified disabled, and zero database model-usage rows were observed.
  Provider-account request/billing totals were not independently measured.
  Quality/cost per capture, recall and GitHub import remain unmeasured.
- [Database snapshot](database-state.json): 9,224,192 bytes after synthetic cleanup,
  zero active captures/jobs and zero model-usage rows; ten migrations applied.
- [Neon plan inspection](neon-plan-inspection.json) reports Free. Six-hour history
  remains unchanged. Cloudflare subscription read returned 403, so total fixed
  subscription cost is unknown. [Plan read result](service-plan-inspection.json).
- A five-minute cron schedules about 8,640 invocations in a 30-day month. Disabled
  runs use neither DB connections nor provider calls. Invocation/CPU charges and
  free-tier headroom are not verified by a configured schedule alone.
- One observed disabled invocation reported platform outcome ok, 0 ms CPU,
  1 ms wall time, no exceptions, zero processed/failed attempts and the matching
  release SHA. This measures that one disabled run, not remote processing.
- **Illustrative AI projection only:** 150 captures/month, each 500 extraction
  input + 200 output tokens and 1,000 embedded tokens, plus 300 recalls with 100
  embedding tokens each, at configured $2/$10/$0.13 per million tokens, is about
  **$0.47/month AI** before prompt overhead, retries, caching and actual model usage.
  This is an assumption-based estimate, not measured capacity, a quote or a cap.
  Total monthly operating cost remains **UNKNOWN** until subscriptions and live
  usage are inspected. Existing application reservations are not invoices.
- Real processing/search/recall latency and GitHub cost remain unmeasured. No
  physical-device or software-frame timing is presented as live performance.

## Review and next authorization

Independent Astra review cleared exact candidate
`20d8ae545ced19cc5d3b93a49a923a722c6d469d` for disabled disposable staging after the
reported repairs and final 240-test verification. It did not approve the private
pilot. No PR merged. Relevant draft: [PR #27](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/27).

Next: finish remaining standalone HTTP retry/outage cases through an approved
owner session mechanism. The authorized bounded synthetic provider evaluation
is now complete; hosted activation still requires reviewed operating limits,
provider-account privacy/billing checks and compatible API/processor settings.
Approve only a selected GitHub test repository after recovery/privacy
gates. Retain blocked/unavailable cases. Paid retention and production remain
separate decisions. Start only with disposable synthetic text in this staging
environment; do not rely on its disabled intelligence for daily personal memory.
