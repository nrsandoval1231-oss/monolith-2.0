# Independent merge review — 2026-11-11

**Verdict: no remaining material findings or blockers to the requested bounded merge.** This review covers the tested code candidate and the documentation/evidence-only follow-up inspected below. It does not claim that a merge has already occurred or approve real personal data, provider processing or another deployment.

## Reviewed candidate

- Code candidate: `2bbbb7ced989165bdb7e612617052512432fecd3`.
- Base at review: `21507f781b5676a7642184c28e38c56ad5f0d594` (`origin/main`).
- Branch: `deploy/monolith-private-staging-20261111`.
- The reviewer inspected all 63 changed-file paths/content classes in the candidate, including source/test diffs, operational-document updates, retained CLI evidence and artifact manifests. The final privacy scan covered 73 distinct changed/new files after the follow-up receipts were added.
- The only application behavior change is the three-line initial-session guard. Authentication, API authorization, source attribution and database lifecycle implementation are unchanged. Manual sign-in retry remains available.
- The working-tree follow-up contains documentation clarity, local-path redactions, explicit checkout-byte versus Git-blob hashes and fresh validation receipts. No application or test source changed during validation. A read-only comparison against HEAD confirmed this.

Final inspected application/test SHA-256 values:

| File | SHA-256 |
| --- | --- |
| `apps/web/src/main.tsx` | `0ADD57AF8BDA32846E25AA1507C521D4286DFC232E8F1DE677DCF08BAA37BBF7` |
| `tests/browser/route-state.spec.ts` | `3AB7964305585B34F8E5BDEACD8382AF1950CD64F8CDD28206970D167F9A9747` |
| `tests/intelligence-grants.test.ts` | `807D9891995FFCBD690AED8B2059EDE7EE521C54525C87F92A6E4208B64949E6` |
| `tests/least-privilege.test.ts` | `3A3D5791DA29F77E11660AF8E139FB7C995D88324685D4DBCCC02BCD7C62DE90` |
| `tests/processing.test.ts` | `D88A4375757BF8BA6B467009D40655DF89C6FC4A4F913BE8937B224E39DB67A5` |

## Fresh verification independently inspected

- `merge-full-tests.txt`: **160/160 tests across 20 files**, exit 0, duration 1042.30 seconds. Recorded command: `npm test -- --testTimeout=60000 --hookTimeout=60000 --reporter=verbose`. The run used the dedicated synthetic database; the explicit test/hook limits do not alter application deadlines. The reviewer read the actual completed output, not only the validation summary.
- `test-browser-20261111-135910-122.txt`: **72/72**, exit 0; matching CSP receipt: **1/1**, exit 0. The browser-summary receipt agrees.
- `merge-typecheck.txt`, `merge-build.txt`, `merge-format.txt` and `merge-audit.txt` support passing typecheck, build, formatting and zero production dependency vulnerabilities. Worker build output is a dry run, not a new deployment. `merge-validation.json` records the commands/results and unchanged-source boundary.
- Source and structured-artifact whitespace checks passed. Raw CLI `.txt` files preserve Windows line endings and table spacing as documented; this is not an assertion that every historical raw-output line passes Git's default whitespace checker.
- All seven `gitBlobSha256` entries in the updated deployment manifest match actual committed blobs. The `_headers` checkout uses CRLF while Git stores LF; normalized policy text is identical, and the manifest now records both byte scopes correctly.
- `merge-live-readonly.json` passes. The reviewer also inspected its ignored checker: it performs GET requests only, verifies the signed owner against the configured issuer/audience/subject, checks exact shipped CSP, compares the live entry JavaScript bytes with the recorded deployment hash, checks owner API access/disabled mode, and requires Access redirects on the custom/default/immutable Pages hosts and an actual workers.dev HTTP **404**. No capture content was read or changed by this fresh checker.

Full-suite receipt SHA-256: `BA46BAD5E17BB064C57BA556869D8EBC7A2FD4FD3E4AEA765DD9243C9288D1CE`.
Read-only live receipt SHA-256: `EE961684C560F3A1B66D1FD40208477579DDDF0D77E7041FBD49231ED548C417`.

The reviewer did not run a competing database suite, mutate infrastructure, publish, commit, push or merge. Verification conclusions above come from inspected deterministic receipts, current source/hash comparisons and the previously inspected live-lifecycle evidence, not builder assertions.

## Findings resolved and artifact privacy

- The initial-session guard and delayed-response browser regression address the StrictMode composer reset without changing authentication semantics.
- Restricted-role tests set the role at every connection startup, verify current_user after query errors/reconnections and require SQLSTATE 42501. The earlier one-time SET ROLE false-positive risk is removed. Bounded polling preserves the processing concurrency assertion and guarantees gate release in finally.
- Eight retained CLI receipts had local profile paths; the follow-up redacts those prefixes without altering test outcomes. The build plan now accurately says that the unguarded reproduction was local rather than claiming a committed dedicated RED receipt.
- Scans of all 73 changed/new files found no JWTs, credential-bearing PostgreSQL URLs, private keys, provider-key patterns, email addresses, remaining local profile paths or the actual owner subject. The candidate adds no binary screenshots/private capture artifacts. An initial credential-pattern hit was the existing literal synthetic value `test-not-a-secret`, not a credential.
- The prior live harness assertion/token-receipt findings remain resolved; the earlier final review distinguishes observed HTTP 404 from a network-error fallback and cloudflared's normal OS-local cache from repository token exclusion.

## Limits preserved after merge

The deployment remains private single-owner synthetic staging with processing disabled. The earlier authenticated synthetic lifecycle receipt proves capture/retry/correction/export/delete/tombstone behavior for that scope; this merge does not enable a processor, model provider or uploads. Live testing with a second valid signed identity, physical-device/WebKit acceptance, production backup/PITR retention and a scratch restore with deletion reconciliation remain unperformed gates before the relevant expansion or real-data pilot. The documented development-only dependency audit findings are not represented as a clean all-dependency audit.

This review identifies the code commit and inspected follow-up contents; it cannot name a future commit containing this review. The lead should freeze the reviewed documentation/evidence, enforce the expected-head merge guard and verify the resulting GitHub/local main state. Any subsequent application change requires affected validation and review again.
