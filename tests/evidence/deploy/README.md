# Deployment checkpoint: paused 2026-11-11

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
