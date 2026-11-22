# Independent disabled-deployment review

Reviewed on 2026-11-17. Verdict: **consistent evidence for the reviewed candidate deployed to disposable staging with AI disabled**. No material contradiction was found in the new receipts, hosted activation README, BUILD_PLAN update or historical deployment cross-reference. This does not certify enabled AI or hosted acceptance.

The critic independently checked that commit `725d726b8858a33923068605f2bd5d2b28eee116` contains all six exact source/test blobs recorded in [pre-enable-review.md](pre-enable-review.md). Their working-tree hashes remain unchanged. No additional test run was necessary for this receipt-only review; the earlier 296-test integrated verification applies to these unchanged code blobs.

## Observed receipt consistency

- [deployment-disabled.json](deployment-disabled.json) identifies the same source SHA for both Workers and clean canonical staging Pages. It reports 28 API and 13 processor first-party source-map entries matching that commit, with no mismatches. Both modes are disabled, both cumulative caps are 20000000 microUSD, pinned models/prices match, and both use the isolated database with caching disabled and verify-full TLS. GitHub imports and default/preview Worker hosts remain disabled.
- [browser-pre-enable.json](browser-pre-enable.json) reports authenticated Home reload and a matching served release manifest with 64 assets. The artifact inventory also contains 64 assets. It explicitly does not claim individual hashing of every served asset. The mobile measurement is 375 pixels client/scroll width despite a requested 390-pixel viewport; this supports the stated no-horizontal-overflow observation, not exact-device or physical-device certification.
- [disabled-cron.json](disabled-cron.json) reports a real scheduled disabled outcome at 21:15 UTC from the processor version and SHA in the deployment receipt. It explicitly disclaims enabled provider processing.
- [disabled-postdeploy-state.json](disabled-postdeploy-state.json), checked at 21:13 UTC, retains 295 operations and USD 0.316587 across all database owners/dates, zero unresolved operations, no backlog and no active captures/memories. Global tombstones remain 119. It precedes the 21:15 disabled cron observation; it is not a post-cron ledger query.

These are root-collected receipts independently inspected for consistency, not direct critic queries of Cloudflare or staging Postgres. The critic did not inspect credentials, invoke providers, mutate the database, deploy code or reproduce the browser session. Source-map matching supports source provenance; the browser receipt's manifest check does not independently attest every served byte.

## Remaining gates and limits

Credential revocation/replacement remains the hard activation gate after the reported exposure. The API's existing secret binding and the processor's absent model secret are consistent with disabled operation; neither establishes that a replacement credential was installed. Never use the exposed key for activation.

The existing authenticated in-app browser session can support UI acceptance. A fresh CLI login is needed only for the HTTP harness if a valid CLI token is absent; it is not an additional owner authorization requirement for already-authorized browser/scheduled checks. Do not copy browser cookies or bypass normal authentication.

After owner-confirmed rotation, install the replacement through the secret mechanism, reverify both guarded runtimes while preserving the reviewed release SHA and cumulative ledger, then perform and retain enabled scheduled processing, real UI and HTTP lifecycle checks, and the bounded simulated expired-lease exercise. Those results remain pending. No production change or merge is represented by these receipts.

## Receipt identity

SHA-256 values at review:

| Receipt | SHA-256 |
| --- | --- |
| deployment-disabled.json | 087a9b768e8a9d992c68cba85fdc7283b6d3e91d559d1bdad89282384c3b098f |
| browser-pre-enable.json | e5a377c821e68842c8c16dc99d986897dbfc60177d6f67fd45907f7f01df4974 |
| disabled-cron.json | 9609592d0c68c0958723ecaa35f7fd7f42a936dcfeb319a5a2dcc42dcd0c8c53 |
| disabled-postdeploy-state.json | 4dedefa361558a59d1f8421181e512de2cdf361775083df7bc7cbb3747b119b6 |
