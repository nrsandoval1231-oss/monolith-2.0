# Private staging deployed: 2026-11-11

**Latest: [staging go-live, 2026-12-17](staging-go-live-2026-12-17.md)** (processing is now on, run from the VPS).
After it: [`82cce82` found deployed, observed 2026-12-18](staging-redeploy-82cce82-observed-2026-12-18.md).
Then: [VPS release `f9f100d` staged and built, processor not restarted](vps-release-f9f100d-staged-2026-12-18.md).
Then: [`medium` evaluation re-run, 2026-12-19](medium-evaluation-rerun-2026-12-19.md): the recall fix holds live.

## Handoff state: 2026-11-16 (read this first)

Merged state of PR #26. Private staging is live behind Cloudflare Access (single owner). Memory
processing is disabled and no processor is scheduled. Staging holds one synthetic capture;
no real memories. Local gates on the branch before merge: typecheck, prettier check, build
(dry run) and 221/221 vitest passed on 2026-11-16 against a throwaway pgvector container.

Done 2026-11-16 (receipts below and in `restore-drill.txt`, `../staging-gates`): old admin
DB role removed, backup retention chosen (Neon Free, 6 h, no snapshots), partial live restore
drill, partial second-identity test (Access denial only), older personal-looking captures
deleted.

Open, in order (owner-only unless noted; the older list further down is historical):
1. Verify credential hygiene: confirm the `monolith_staging_app` password pasted in chat on
   2026-11-13 was rotated with the Hyperdrive config, and remove the dead OpenAI key from the
   owner's Claude cloud environment. Not verified in this repo work.
2. Provider terms, named owners, provider-side and app caps (amounts are the owner's call).
3. Repeat runbook section 7 gates live with a synthetic capture, then restore caps.
4. Physical-device and WebKit acceptance; live check that the API rejects a valid token for a
   foreign subject (needs a temporary Access policy change).
5. Neon encryption/access review; optionally drop four leftover NOLOGIN test roles in
   `monolith_staging`'s project. Local ignored scripts may still use the removed admin role.
6. Quality gap: "include the previous question" can retrieve an unrelated memory from the
   prior question's keywords alone.

Nothing may be merged or deployed without explicit owner approval (`AGENTS.md`).

## Staging gates, repo-side rehearsal: 2026-11-15

Local only: a throwaway `pgvector/pgvector:pg17` container, a fake provider (mocked
fetch driven by the fixture model), no network, no Neon/Cloudflare/provider contact,
nothing deployed. Receipts and commands: [staging-gates](../staging-gates/README.md).
Local suite on branch `feat/staging-gates-rehearsal`: 221/221 (216 baseline plus 5).

Runbook section 7 and 8 are in `infra/cloudflare/README.md` (sections 7 and 8); the
checks below map to the open items 3-5 further down.

- **Item 3, section 7 gates (proven locally, not live):** a daily token or cost cap
  below one call's reservation fails the job with `model_request_over_budget`, no
  provider call and no usage row; a cap that fits one call rejects the next call
  (`model_quota_exceeded`), defers the job without burning attempts and shows as
  `waiting`/`quotaFailed` in `/api/intelligence/status`; an expired-lease or
  exhausted job is visible as waiting or failed; after restoring caps processing
  completes; deleting the synthetic capture removes memories, embeddings,
  relationships, graph evidence and export rows while content-free model usage and
  the tombstone remain. Still to do live: repeat on staging with the synthetic capture.
- **Item 4, quality gap: fixed locally by PR #23 (merged); not re-observed on live staging.** Regression test added. Context
  keywords can no longer admit a memory when the current question has its own terms.
  `tests/recall-context.test.ts` already covered keyword-only and combined-embedding
  leakage; this branch adds an unrelated follow-up (prior question about topic X,
  current question about nothing stored) that must abstain with and without embeddings.
- **Item 5, section 8 restore drill (local scratch only):** `npm run test:restore-drill`
  (pg_dump/pg_restore run via `docker exec` in the throwaway container; scratch DB name
  must end `_test`) shows pre-snapshot tombstones survive restore (410), a capture
  deleted after the snapshot reappears with its derived data (known gap, no deletion
  journal), and the manual reconcile from an operator-kept tombstone list removes it
  and blocks stale retries, including for a capture created and deleted after the
  snapshot. Procedure is in `docs/DATA_LIFECYCLE.md`. Backup retention: the owner chose
  the Neon Free plan's 6-hour history window with no snapshots on 2026-11-16. A live
  restore drill on a Neon scratch branch was run the same day (partial coverage; see
  `restore-drill.txt`). A partial second-identity test was run the same day (Access denied a
  non-owner sign-in; the API-level subject check was not tested live). Physical device/WebKit
  acceptance is not done.

### Operator checklist (owner-only, nothing below was done by the repo work)

1. ~~Revoke `monolith_preflight_test_owner` access to `monolith_staging`.~~ Done
   2026-11-16 by removing the role; see "Old admin role removed" below.
2. ~~Decide what to do with the 3 older staging captures that look like personal notes
   (they have no jobs and were never sent to the provider; do not process them).~~ Done
   2026-11-16: the owner deleted all three through the app; see "Older staging captures deleted".
3. ~~Choose the backup retention period and enable Neon PITR; record both in
   `docs/DATA_LIFECYCLE.md`.~~ Chosen 2026-11-16: Neon Free plan, 6-hour history window,
   no snapshots, recorded in `docs/DATA_LIFECYCLE.md`. Free plan history is already on
   by default; nothing was changed in Neon. Still open: encryption/access review.
4. ~~Run the live restore drill on a scratch Neon branch following section 8 and
   `docs/DATA_LIFECYCLE.md`, keeping the operator tombstone list; save the result as
   `tests/evidence/deploy/restore-drill.txt`.~~ Run 2026-11-16 with partial coverage:
   branch from a past point in time worked, the known gap reproduced, the SQL reconcile
   fixed it. Not exercised live: derived-row cascade (nothing processed), stale retry,
   created-and-deleted-after case, object tasks, the app-level submission check. Owner
   still to delete the `DRILL keep` note from the app. See `restore-drill.txt`.
5. ~~Run the second-identity isolation test against staging.~~ Partly done 2026-11-16: see
   "Second-identity test" below. Not done: a signed-in foreign identity reaching the API.
6. Physical device and WebKit acceptance.
7. Confirm provider terms, named owners and the provider-side and application caps
   (amounts are the owner's decision; the app caps are reservations only).
8. Repeat the section 7 gates on staging with the synthetic capture, then restore caps.

## Second-identity test: 2026-11-16

Run by the owner and Claude against private staging. Content-free: no email addresses,
tokens or cookies recorded.

- No identity (no cookies): `/`, `/api/session`, `/api/captures`, `/api/export` on the
  custom domain, and `/api/session` on the default and a preview-style Pages host, each
  returned 302 to the Cloudflare Access login. No JSON or app content was returned.
- Non-owner identity: the owner tried to sign in to the custom domain from a private window
  with a second, non-owner email. Access did not let that identity in.
- Not tested live: a valid Access token for a different subject reaching the API (needs the
  Access policy widened temporarily, so it was not done). The subject check and owner
  isolation are covered by the local test suite only. The exact wording of the denial page
  was not captured, and the `workers.dev` address was not tested.

## Older staging captures deleted: 2026-11-16

The owner deleted the three older personal-looking captures (created 2026-11-11, no jobs,
never processed or sent to the provider) through the application delete path. Their text
was not read. Verified afterwards with metadata-only queries on `monolith_staging`: 1
capture remains (the 2026-11-13 synthetic acceptance capture), 11 tombstones, no capture
matches a tombstone key, no pending object-deletion tasks. The `DRILL keep` note was also
deleted by the owner (inferred from the 16:16 UTC tombstone and no 11-16 capture remaining). Copies may remain in Neon's 6-hour history
window and expire with it.

## Old admin role removed: 2026-11-16

Performed live on Neon project `monolith-preflight`, branch `production`, with the owner's
approval at each step; no credential values were shared or recorded. Role and database
names and statuses only.

- Before: `monolith_preflight_test_owner` was the project's only admin login. It owned the
  `monolith_staging`, `monolith_browser_test` and `monolith_preflight_test` databases and
  all 14 tables in each, belonged to `neon_superuser` (read/write all data, BYPASSRLS), and
  held admin-option-only memberships in the app, processor and four leftover test roles.
- A temporary rollback branch was created first and deleted afterwards. Neon's restore
  window is 6 hours.
- The owner created `monolith_admin` (login) in the Neon console. Ownership of the three
  databases and every object in them moved to `monolith_admin`, in SQL and in Neon's own
  database-owner record. The record matters: Neon had reset SQL-only owner changes on the
  two test databases until it was updated through the API.
- A temporary `NOLOGIN` role, `monolith_staging_owner`, was used during the move and
  removed. `monolith_preflight_test_owner` was then deleted; it had no owned objects and
  no remaining dependents.
- After: roles are `monolith_admin`, `monolith_staging_app`, `monolith_staging_processor`
  and four `NOLOGIN` leftover `lifecycle_test_*` / `intelligence_test_*` roles (left in
  place; they still hold privileges in `monolith_preflight_test`). Checked in PostgreSQL as
  `monolith_admin`: owns 14 of 14 staging tables; app role has SELECT/INSERT/DELETE on
  `captures` and CONNECT; processor has SELECT on `processing_jobs` and CONNECT.
- Live site: the owner reported `/api/session` (`mode: access`) and
  `/api/intelligence/status` (processing enabled, queue empty) responding. A
  `/api/captures` result was not reported; the owner approved the cleanup on the premise
  it was healthy. Not independently probed.
- Follow-ups: local migration and grants scripts must connect as `monolith_admin`
  (connection string from the owner's password manager, ignored local config only). The
  Neon connector's default login no longer works; name `monolith_admin` explicitly.

## Credential cleanup: 2026-11-15

Owner-performed, owner-reported; no credential values were shared or recorded.

- `monolith_staging_app` password reset in Neon and the new value saved on Hyperdrive
  `monolith-staging-api`. After the change a fresh load of the live site returned 200
  for `/api/session`, `/api/intelligence/status` and `/api/captures`.
- `monolith_preflight_test_owner` password reset in Neon; nothing uses the new value.
  That role could still connect to `monolith_staging`; it was removed on 2026-11-16 (below).
- Dead OpenAI key removed from the owner's Claude cloud environment and revoked at the
  provider.
- Provider-side spending budget set by the owner (amount not recorded here).

Still open from the list below: items 2-5 (repo-side rehearsal for 3-5 is recorded above; the live parts are still open).

## Live processing enabled on staging: 2026-11-13

Owner approved the deploy in session. Branch `claude/tender-pasteur-jdkpzk`, API Worker
`monolith-staging-api` version `76d495cd-1465-4cf6-9186-0ac994b1c234`. Evidence below is
owner-reported output from the live site and the CLI processor, one synthetic capture only.

- First attempt failed `model_http_error` (cause not established; the key later passed
  direct chat and embedding calls). A later run reported `{"processed":0}` because
  `DATABASE_URL` named `monolith_browser_test` and a non-processor role. Rerun as
  `monolith_staging_processor` on `monolith_staging`: six superseded generations closed
  without provider calls, generation 7 `completed`, attempts 1.
- Extracted memory: verbatim quote spanning codepoints 0-71 of the capture, kind
  `decision`, `hasRationale: true`, `reviewState: unreviewed`, version
  `extract-v4:gpt-6.1-sol:text-embedding-3-large:3072`.
- API recall before the deploy always reported "Semantic matching was unavailable":
  the provider request used `redirect: "error"`, which the Workers runtime rejects
  before sending. After deploying the `redirect: "manual"` fix, a paraphrased question
  returned the cited quote without that warning. The question shared one keyword with
  the source, so this shows the query embedding call succeeding, not semantic-only
  retrieval. The failure was not reproduced in a local Workers runtime.
- A no-evidence question abstained when prior-question context was off. With context on,
  the prior question's keywords retrieved the unrelated memory (open quality gap).
- Local suite on this branch: 169/169 (vitest, Postgres 16 + pgvector).

Historical list as of 2026-11-13 (superseded by "Handoff state" above):

1. Rotate exposed credentials: the `monolith_staging_app` password (pasted in chat
   2026-11-13; rotate in Neon and update the Hyperdrive config together, expect a
   short staging outage) and the `monolith_preflight_test_owner` password (pasted
   earlier; that role can also read `monolith_staging`, which it should not).
   Remove the dead OpenAI key saved on the owner's Claude cloud environment.
   Confirm a provider-side spending cap; the app ceilings are reservations only.
2. Three older staging captures look like real personal notes. They have no jobs
   and were not sent to the provider. Do not process them; ask the owner whether
   to delete them.
3. Runbook section 7 gates: daily-cap rejection when set artificially low, stuck
   job visible in status, then restore caps and delete the synthetic capture.
4. Quality gap: with "include the previous question" on, the prior question's
   keywords alone can retrieve an unrelated memory.
5. Still gated before real memories: backup retention and restore drill
   (section 8), second-identity test, physical-device acceptance.

The deploy config `private/api-staging.jsonc` now exists on both operator machines.

## Merge validation: 2026-11-11

Owner explicitly authorized validation and merge. Fresh full database/API testing
passes **160/160 tests across 20 files**, using explicit 60-second remote-DB test
and hook timeouts. Browser **72/72**, Pages CSP **1/1**, typecheck, build, format
and production audit (zero vulnerabilities) pass. Read-only live checks confirm
the signed owner, deployed JavaScript hash, exact CSP, protected alternate hosts
and disabled processing, without reading or changing memory content.

Application/test code is unchanged from the reviewed deployment commit. Follow-up
changes redact local paths and clarify evidence/hash scope. Current receipts:
[merge-validation.json](merge-validation.json), [full suite](merge-full-tests.txt),
[live check](merge-live-readonly.json), and [merge review](merge-review.md).

## Resumed deployment: 2026-11-11

Owner requested deployment and selected `monolith.sabrathena.com`; baseline commit was
`21507f781b5676a7642184c28e38c56ad5f0d594`. Work is on branch
`deploy/monolith-private-staging-20261111`, with bounded repairs verified and deployed. The older paused checkpoint
below remains historical evidence. The deployment is private synthetic staging,
with processing disabled. Private staging is now deployed and synthetic live
acceptance passes at **https://monolith.sabrathena.com**.

### Current remote state

- Created dedicated `monolith_staging` database in the existing synthetic Neon
  project. Migrated through 007. Restricted `monolith_staging_app` LOGIN verified
  through a separate certificate-authorized TLS connection; original/correction/
  audit UPDATE attempts return 42501. Synthetic bootstrap lifecycle passed and
  its unique owner/data were removed.
- Hyperdrive `monolith-staging-api`, ID `d80c4a9125414ca1ada73d46e9c2c1d4`:
  query caching disabled, verify-full with the verified public ISRG Root X1 CA,
  connection limit 5. Receipt: `staging-bootstrap-tls-client.txt`.
- Reviewed bootstrap script hash:
  `6C62A7564A9B4E92F330E1C411A0F91FF503612441A1511D05F168158924EA19`.
  Initial attempt stopped before migrations because Neon backend pg_stat_ssl
  reports false behind the TLS proxy; the reviewed repair checks actual client
  TLS sockets. Credentials remained process-local and Hyperdrive-managed.
- Created Pages project `monolith-private-staging`, deployed production web
  bundle to deployment `050931bd`. Owner-only Access application
  `62ad6ba5-8854-4c5f-8d1d-fa95e8a318bc` protects selected custom hostname,
  default Pages hostname and wildcard previews. Unauthenticated default Pages
  request observed 302 to the Access team. Policy has exactly the owner email;
  app session 30 minutes. No bypass policy was added.
- API Worker `monolith-staging-api`, version
  `6d02131b-01b5-4bb9-8457-e99bb409f400`, routes `/api/*` on the selected hostname.
  `workers_dev` and preview URLs are disabled. Custom Pages domain/DNS is active.
  Actual owner token signature/issuer/audience/email/subject verified before
  configuring the allowlisted subject. The ignored local config holds no database
  credential or model key. Owner UUID is not retained in tracked evidence.
  Cloudflared maintains its normal OS-local sign-in cache; acceptance scripts
  read the token only into memory and do not put tokens in the repository.
- Live authenticated HTTP acceptance passes all recorded checks: exact shipped
  CSP, HSTS/no-store/nosniff, Access redirects on custom/default/deployment hosts,
  direct Worker hostname 404, wrong/missing Origin 403, persistence/idempotency,
  corrections/history/original preservation, complete owner-free-ID exports,
  deletion exclusion from detail/search/graph/export, tombstone and old-key 410.
  Synthetic cleanup passes. Receipt: `live-http-acceptance.json`.
- Live Chrome UI: synthetic capture, reload persistence, source inspection,
  correction/version history and deletion observed. Narrow 390x844 Chrome viewport
  shows mobile navigation/composer without horizontal overflow; viewport restored.
  This is browser emulation, not physical-device or WebKit testing. Screenshots
  remain ignored under `.tmp/`; hashes are retained in the browser receipt.
- No processor, provider key, cron, upload storage or real memories. This is
  **private synthetic staging**, not approval for the real-data 100-capture pilot.
  Neon project history currently retains six hours; production retention choice
  and scratch restore/deletion-reconciliation proof remain open before real data.

Final local candidate: typecheck/build/format pass; standard browser 72/72 and
Pages CSP 1/1 pass (`*-20261111-113557-740.txt`); strengthened runtime tests
31/31 pass (`targeted-runtime-final.txt`). Independent final review reports no
material finding. Earlier failures below are historical, not final status.
Raw CLI `.txt` receipts retain their Windows line endings and table spacing;
the staged whitespace check covers source and structured artifacts separately.

## Historical interrupted attempt (before the successful resume)

- Fresh typecheck, build (Worker dry runs), formatting, and production audit pass;
  production audit reports zero vulnerabilities. See `*-resume.txt` receipts.
- Isolated export suite passes 7/7 with 60-second test/hook limits; the prior
  repeatable-read assertion passes unchanged. Full remote tests finished at
  157 passed / 3 failed (160 tests, 20 files); see `tests-verbose-resume.txt`.
  Follow-up processing tests pass 29/29 after replacing a fixed half-second wait
  with bounded condition polling. Restricted-role tests exposed PostgreSQL 17
  SET-role membership and pg-pool reconnection identity issues; repairs and final
  verification are ongoing. The initial resumed run
  was stopped without an aggregate result after ten minutes of silent output;
  this does not establish a deadlock.
- Browser standard suite initially reports 52 passed/18 failed. Configurable
  isolated ports exposed hardcoded Origin headers in browser fixtures; helper
  now adjusts those only in a disposable source copy. Other failures require
  investigation; no acceptance assertions weakened. Origin-corrected rerun was
  64 passed / 6 failed. Local Pages CSP suite passes
  1/1 against the production bundle. Historical screenshots remain untouched.
- Fresh fixture retrieval evaluation passes its documented thresholds, owner
  isolation and deletion exclusion (`retrieval-resume.txt`). It ran in a disposable
  source copy to preserve the historical tracked evaluation receipt.
- Existing Neon authentication recovered through its named CLI profile; only
  the dedicated synthetic test databases are used. Docker remains unavailable.
- Cloudflare dashboard is signed in; CLI Access API still returns 403. An
  unsaved Access application/policy draft is being prepared. No policy saved.
- Independent Astra source review found no authentication bypass; live gates
  include whole-hostname/alias Access, actual restricted LOGIN privileges and
  SQLSTATE 42501 for denied original updates, cache-disabled API Hyperdrive,
  signed owner subject, routing/headers and synthetic live lifecycle acceptance.
  Disabled processing requires no processor deployment or second Hyperdrive.

Next: finish database/browser gates and review any repairs, then create protected
staging, verify runtime grants, deploy and perform live synthetic acceptance.
Backup retention/restore reconciliation remains a gate before real memories.

**Not deployed. The runbook preflight gate has not passed.** Work stopped at the owner's request to save progress in GitHub. This directory is a checkpoint, not a production-readiness claim.

Inspected source: `main` at `21507f781b5676a7642184c28e38c56ad5f0d594`. Read `AGENTS.md`, product/architecture/decision and lifecycle documents, and the complete deployment runbook in `infra/cloudflare/README.md`. No application behavior, tracked historical evidence, deployment configuration, dependencies, or production data changed. This checkpoint and its sanitized receipts are the only proposed repository changes.

## Verified results

- `npm ci`, `npm run typecheck`, and standalone `npm run build`: passed. Build includes web output and API/processor Worker **dry runs**, not deployments.
- Four pure test files: **12/12 passed** (`pure-tests.txt`).
- `npm run format:check`: passed after correcting checkout line endings to LF; tracked source remained unchanged (`format-check-lf.txt`). Original failed output is retained.
- `npm audit --omit=dev`: **zero production vulnerabilities**. Full development audit reports three vulnerabilities (one moderate, two critical) through Vitest/mocker/tinypool; no forced upgrade applied.
- New isolated Neon Free project `monolith-preflight`: PostgreSQL 17.11 and pgvector 0.8.0. Dedicated synthetic databases `monolith_preflight_test` and `monolith_browser_test`. Browser database migrations applied successfully. Verified client TLS was encrypted, certificate-authorized TLS 1.3 (`neon-client-tls.txt`, `neon-browser-migrations.txt`).

## Failed or incomplete gates

- Local Docker database startup failed: Docker Desktop backend encounters an existing socket file-access error. No reset, socket removal, security change, or existing container/data modification attempted. Existing default local PostgreSQL rejected sample credentials; it was not repurposed.
- Original `npm run verify` failed before database-backed tests could operate. Its passing pure tests do **not** establish integration success (`verify-initial.txt`).
- A second exact `npm run verify`, explicitly scoped to the isolated Neon `_test` database, ran real database-backed tests. Multiple tests passed, but many exceeded Vitest's default 5-second timeout, and at least one subsequent assertion also failed. Remote round-trip latency and timed-out asynchronous work are possible contributors, **not a proven diagnosis**. The owner paused work before completion; the run was canceled and its processes were confirmed stopped. No aggregate pass/skip count or clean integration result is claimed (`verify-neon.txt`). The restricted-role gate is still unverified.
- Retrieval evaluation failed against an explicitly isolated, unavailable loopback database. No new retrieval metrics were produced; remote retry not run (`retrieval.txt`).
- Browser and CSP suites **not run**. Initial harness attempts stopped before starting servers because the default API port was occupied by pre-existing services. Those services were untouched. The optional helper now selects port 18787 and reports collisions clearly; only script syntax was checked. It still needs execution and review.
- Backup retention, point-in-time restore/deletion reconciliation, live Access identity, hostname routing, bypass protection, live headers and all live acceptance checks remain unverified. No real-data pilot is authorized by this checkpoint.

## Remote state left in place

- Neon: only the isolated Free synthetic project described above was created. Its default branch is named `production` by Neon, but it is **not** a Monolith production deployment. No existing projects were changed, and no paid plan or commitment was selected. Credentials were supplied only to invoking processes and are not saved here. Resume through the owner's authenticated Neon account; do not commit connection strings.
- Cloudflare: read-only inventory found no Monolith Pages project, Worker deployment, Hyperdrive configuration or Access application. Existing unrelated resources were untouched. The Access organization read returned HTTP 403 for the existing CLI authorization. A cloud-browser login page was prepared, but no sign-in or configuration change was performed by the deployment operator.
- There is no live Monolith URL. A private staging hostname/provider setup remains to be finalized. No DNS, Access policy, Worker, Pages deployment, Hyperdrive binding, model integration, cron, R2 or queue was created.

## Resume plan, only when requested

1. Recheck source HEAD and working tree; preserve this checkpoint and prior evidence. Reauthenticate through supported account flows without placing credentials in files or chat.
2. Complete runbook step 0 using a dedicated synthetic database. Either repair Docker through a separately authorized, non-destructive approach, or finish the approved isolated Neon alternative. Re-run failures with explicit, documented test/hook timeouts suitable for remote latency (for example `npm test -- --testTimeout=60000 --hookTimeout=60000`), keeping assertions and application deadlines unchanged. Preserve the exact-command failure and investigate any remaining assertion failure; do not label adjusted timings an exact `npm run verify` pass.
3. Run retrieval, browser and CSP checks against isolated scratch databases. The PowerShell helper requires both process-scoped URLs to point to `monolith_browser_test` and runs from an ignored source copy so historical screenshots are not overwritten. It is preparation, not proof of success. Rerun format, typecheck, build and production audit as needed; retain exit codes and sanitized results.
4. Only after all preflight gates pass, finalize private staging, explicit backup/PITR retention and runtime least-privilege grants. Verify denied original-text updates, whole-hostname Access with one immutable subject, short sessions, caching-disabled Hyperdrive, and blocked/protected alternate hostnames before exposure. Resolve any provider cost or permission approval first.
5. Follow the runbook deploy order and synthetic live acceptance. Leave memory processing disabled, no model calls or processor schedule. Complete the documented scratch restore and deletion-reconciliation drill before any real memories. Production remains a separate gated step.

## Evidence handling

Receipts are sanitized for local absolute paths and credentials. Logs contain only test/fixture information. `verify-neon.txt` is deliberately partial and unsuccessful. Local tooling: Windows, Node 24.21.0, npm 11.19.0, global Wrangler 4.130.0 for account inspection and workspace Wrangler 4.158.0 for recorded dry-run builds. No GitHub CI result is claimed: the inspected source commit had no check runs or commit statuses.
