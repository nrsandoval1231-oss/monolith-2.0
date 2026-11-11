# Independent final review — private synthetic staging

Date: 2026-11-11. Verdict: **no remaining material application or evidence blocker found for the reviewed private, single-owner, synthetic staging deployment with processing disabled.** This is not real-data pilot or production-readiness approval.

## Scope and method

The independent reviewer read the applicable AGENTS instructions, PRD, decisions, architecture, Cloudflare runbook and data-lifecycle policy; inspected the integrated source diff, authentication/entry/configuration boundaries, restricted-role tests, bootstrap and live-acceptance scripts; and inspected the retained verification receipts. The reviewer did not provision infrastructure or execute the live acceptance requests. Those results are supported by the retained operator/test receipts, not by builder summaries. The reviewer separately viewed the retained local screenshots and verified their hashes against the browser receipt.

Source base: `21507f781b5676a7642184c28e38c56ad5f0d594`, with the bounded working-tree changes below. The final application change is only the three-line initial-session effect guard. No API authentication or owner-isolation behavior was changed.

| Reviewed file | SHA-256 |
| --- | --- |
| `apps/web/src/main.tsx` | `0ADD57AF8BDA32846E25AA1507C521D4286DFC232E8F1DE677DCF08BAA37BBF7` |
| `tests/browser/route-state.spec.ts` | `3AB7964305585B34F8E5BDEACD8382AF1950CD64F8CDD28206970D167F9A9747` |
| `tests/least-privilege.test.ts` | `3A3D5791DA29F77E11660AF8E139FB7C995D88324685D4DBCCC02BCD7C62DE90` |
| `tests/intelligence-grants.test.ts` | `807D9891995FFCBD690AED8B2059EDE7EE521C54525C87F92A6E4208B64949E6` |
| `tests/processing.test.ts` | `D88A4375757BF8BA6B467009D40655DF89C6FC4A4F913BE8937B224E39DB67A5` |

The successful browser staging copy byte-matched the application and three repaired runtime test files. Its route-state regression differed only by one trailing blank line removed during formatting; test behavior was unchanged.

## Findings addressed

- The initial-session guard prevents React StrictMode's repeated mount effect from starting a second sign-in sequence that can reset an open composer. It preserves manual sign-in retry. The regression delays the second session and intelligence-status responses and checks the dialog and request counts.
- Restricted-role tests previously applied SET ROLE to only one pooled connection. Inspection of installed pg-pool confirmed that query errors remove the connection, allowing a replacement to reconnect as the administrative login. The repaired tests apply the restricted role through startup options on every connection, assert current_user before and after denied writes, and require SQLSTATE 42501 rather than accepting an immutable-trigger exception.
- The concurrency test now waits for the actual two-running-jobs condition and releases blocked work in finally. Its acceptance assertion is unchanged.
- Bootstrap review required actual restricted LOGIN checks, effective privilege inspection, denied original/correction/audit writes, cache-disabled Hyperdrive readback, verified synthetic-owner cleanup and explicit recovery handling. The reviewed final script checks the actual certificate-authorized TLS socket for both administrative and runtime connections, retaining verify-full; it does not mistake a proxy's backend pg_stat_ssl value for client transport security. Reviewed bootstrap SHA-256: `6C62A7564A9B4E92F330E1C411A0F91FF503612441A1511D05F168158924EA19`.
- The first live harness could catch its own failed workers.dev HTTP assertion. That assertion is now outside the network catch. Its unconditional token-persistence claim was replaced with a measured check that serialized receipts omit the token. Cloudflared's normal OS-local token cache is explicitly outside that narrower claim.

## Verification inspected

- `targeted-runtime-final.txt`: 31/31 tests across three files, exit 0, against the final strengthened runtime tests.
- `test-browser-20261111-113557-740.txt`: 72/72 standard desktop/mobile browser tests, exit 0.
- `test-browser-csp-20261111-113557-740.txt`: 1/1 production-bundle Pages CSP test, exit 0; both results also appear in the matching browser-summary receipt.
- Final typecheck/build/format receipts were inspected. Build output distinguishes Worker dry runs from deployment. The reviewer ran `git diff --check` successfully. These results do not turn earlier failed or interrupted full-suite runs into passes.
- `staging-bootstrap-tls-client.txt`, `api-deploy.txt` and `pages-deploy.txt` retain successful provisioning/deployment results. The ignored deployment configuration pins production Access, the exact custom origin, a single allowlisted subject, MEMORY_MODE=disabled, no workers.dev/preview URLs, the API route, Hyperdrive and native rate limiter. No subject identifier or credential is copied into this review.
- Final `live-http-acceptance.json` reports pass, no failed checks and successful cleanup. Its SHA-256 is `6DBF9DC8A41102D7964F41C8307697BA2B96CBB86037C79718DC02170CE8A2A9`; reviewed corrected harness SHA-256 is `739341229F88CE5A62FF04F65120A679C88661AEBA5695FA38819A9206281943`.
- That fresh live receipt records actual workers.dev **404**, not a network exception; custom/default/immutable Pages root and API requests redirect to Access; signed-owner access succeeds; wrong/missing Origin return 403; processing and semantic recall are disabled. Capture, retry idempotency, immediate read/search, correction history, immutable original preservation, complete export, deletion exclusion from detail/search/graph/export, tombstone presence and old-key rejection at 410 pass.
- `live-browser-acceptance.json` records the operator's Chrome capture/reload/source/correction/history/delete journey and 390x844 viewport checks. The independently viewed screenshots and their hashes match that receipt. This is desktop Chrome with a narrow viewport, not physical-device or WebKit testing.

## Remaining boundaries

The reviewer did not independently inventory the live Cloudflare account or exercise a second valid signed identity. Exact-subject rejection is supported by source/configuration inspection and local signed-token tests; live negative acceptance here covers unauthenticated access and invalid origins. The harness's network-error fallback is not treated as proof of a disabled endpoint; this review relies on its recorded HTTP 404.

Backup retention selection, PITR coverage and a scratch restore/deletion-tombstone reconciliation drill remain gates before real personal data. Provider processing, upload/object cleanup, physical-device acceptance and the 100-capture quality pilot remain unverified or disabled. Active synthetic-source cleanup does not claim erasure of metadata tombstones, backup history or downloaded exports. This review covers the candidate and receipts identified above, not later changed deployments or an unperformed merge.
