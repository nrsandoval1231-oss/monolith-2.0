# Hosted AI staging deployment — activation gate pending

Owner authorized deployment and AI activation on disposable staging under the
same USD 20 total, with no production change or merge. Prior live evaluation
cost USD 0.316587 remains counted in the shared database ledger.

The reviewed text-intelligence candidate is extended only with a hosted global
cumulative cap and a guarded live HTTP acceptance runner. Final deterministic
checks: 296/296 tests across 43 files, typecheck and builds pass. The separate
pre-enable review records the exact source blobs and remaining activation gates.

## Deployed and verified

Exact deployed source: **725d726b8858a33923068605f2bd5d2b28eee116**.
[Staging](https://monolith.sabrathena.com) is now served by that clean candidate.

- [Deployment verification](deployment-disabled.json): all 28 API and 13 processor
  first-party source-map entries match the commit; both release variables and
  canonical staging Pages metadata match it; Pages reports dirty=false.
- Both runtimes remain **disabled**. Both have the USD 20 cumulative cap, pinned
  models/prices and cache-disabled verify-full Hyperdrives on the isolated DB.
  No default/preview Worker host was opened; GitHub imports remain unapproved.
- API version: 670bdc4c-7a4f-45ff-8ddd-59ee72618071. Processor version:
  d8678f2f-30c5-49d4-9db2-cbb5ba2980f8. Staging Pages deployment:
  001d5cfa-33aa-4a42-bed9-1dc99455ffb6.
- [Built artifacts](artifacts.json): 64 public asset hashes and a protected release
  manifest. [Browser pre-enable check](browser-pre-enable.json) observed the new
  served manifest, signed-in Home reload, desktop and mobile no-overflow layout.
  This compares the manifest SHA/count, not fresh hashes of every served asset.
- [Actual new-release cron](disabled-cron.json) emitted a disabled outcome on the
  five-minute schedule with the matching SHA. It does not prove enabled processing.
- [Post-deployment global state](disabled-postdeploy-state.json): usage still
  **USD 0.316587**, 295 completed operations, zero unresolved calls, no capture/job
  backlog. No new provider calls or production changes; no merge.

[Preflight](preflight.json) observes all-owner usage, an empty capture/job backlog
and required column-limited ledger permissions. The read is scoped to the
isolated monolith_activation_staging database; no sources or credentials are logged.

**Provider activation is blocked pending owner-confirmed credential replacement
and revocation after an operator redaction failure.** No credential value is
retained in this evidence folder. The normal API-client sign-in also expired
without completion; do not reuse that flow. The existing in-app browser session
is available. Guarded code has been deployed disabled while these gates remain.

The next owner action is to save a replacement staging key in the existing ignored
private/activation-processor.env and confirm the exposed key was revoked. Do not
send a key in chat. Root will then install it through secret stdin on both staging
Workers, reverify the guarded runtime and enable remote mode on the same source.
After that: real browser capture/recall/source inspection/persistence, normal
scheduled processing, correction/reprocess/deletion acceptance and a bounded,
explicitly simulated expired-lease recovery check. A fresh normal API-client
login will be opened only when needed, not reused from the expired flow.

No hosted browser, enabled cron or outage/recovery result is claimed yet.
Earlier evaluation/deployment receipts remain unchanged in their own folders.
