# MONOLITH 2.0 — PRIVATE PILOT READINESS REPORT

Assessment: November 16, 2026 (America/Chicago).

**NO-GO — PRIVATE PILOT. CONDITIONAL GO — DISPOSABLE STAGING ONLY.**
The authorized isolated release is deployed. Valuable personal knowledge is not
accepted until authenticated release acceptance, provider quality/privacy/budget
and durable recovery gates pass. This report distinguishes those blockers from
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
  Uploaded web asset hashes are retained separately. Authenticated served header,
  web bytes and `release.json` still require renewed owner Access sign-in.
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
  new processor or browser. No provider calls, paid services or production changes.

## Features and verification

| Area | Actual result | Remaining boundary |
| --- | --- | --- |
| Text capture/lifecycle | DB/API regressions and fixture acceptance preserved; prior live capture/reload/new-tab/interpretation-history journey observed | Repeat authenticated journey against this new deployed SHA/database |
| Durable originals | Append-only source, corrections, tombstones and isolated roles tested | Deployed browser acceptance pending |
| File/document uploads | Unavailable | No upload pipeline/verified object cleanup exists; not marked passed |
| Images/photo capture | Unavailable | No image pipeline or permission test claimed |
| Voice/transcription | Unavailable | No recording/transcription provider or live quality claimed |
| Intelligence | Source attribution, leases/retries/quotas and fixture relationships exercised | Remote processing deliberately disabled; 20-memory/24-question live corpus NOT RUN |
| Recall | Grounded/abstention/context regression suite passes | No real-provider factual/citation/relevance/chronology acceptance |
| GitHub | Routes and migrations deployed, read-only adapter regression tests pass | No App credentials configured, approved test installation/repository or actual import; remain gated |
| Export/delete/retries | New HTTP harness has disabled-mode and same-key ambiguous-create cleanup guards | Current deployed owner HTTP/browser execution pending sign-in |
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

After the new deployment, refreshing the existing owner tab redirected to Access:
the previous session is no longer valid. A fresh manual sign-in is ready.
Authenticated desktop/mobile, complete export/delete, logout/re-authentication,
physical device and WebKit acceptance of this SHA remain **NOT RUN**.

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

Next: owner manually renews Access; run the guarded HTTP lifecycle and actual
desktop/mobile journey. Then separately authorize a bounded real-provider run
with provider-account privacy/spending controls and compatible API/processor
settings; approve only a selected GitHub test repository after recovery/privacy
gates. Retain blocked/unavailable cases. Paid retention and production remain
separate decisions. Start only with disposable synthetic text in this staging
environment; do not rely on its disabled intelligence for daily personal memory.
