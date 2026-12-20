# Monolith engineering state

- **Verified main:** `d96eeb5db5986170bbe26e8f537314e5d99194d1`, with PR #69 merged.
- **Active sprint:** [003 Memory Engine 2.0](SPRINT.md). Model configuration, reproduction, retrieval, connections, synthesis, surfaces and existing-note reprocessing are independently reviewable. Verification uses synthetic notes and disposable infrastructure.
- **Personal deployment:** [Windows operation](PERSONAL_DEPLOYMENT.md) and [disaster recovery](DISASTER_RECOVERY.md) remain the operator references. A live model change or notebook reprocessing requires separate owner authorization.

## Sprint 003 verification

- The [paired synthetic benchmark](../tests/evidence/memory-engine-2/README.md) records source coverage, citation checks, abstention, latency and open quality targets. Full Linux verification on the tested runtime passed 456/456 and the encrypted restore and deletion drill passed 40/40.
- The [controlled reprocessing runbook](MEMORY_REPROCESSING.md) covers a read-only inventory, separately approved runs, pre-publication cancellation and isolated recovery. No reprocessing, deployment or provider calls ran against the live installation.

## Previous deployment verification

- **Data boundary:** the live personal installation and its databases, credentials, Tailscale routes, scheduled tasks, backups, and settings are outside this worktree and remain untouched. Repository examples contain no live personal notes, database contents, recovery identity, secret values, or private device identifiers.
- **PR #69 remediation:** PostgreSQL releases the backup lock when its holding session dies. The Windows supervisor rechecks admission while locked and accepts a prior fresh verified artifact pair during publication. The migration command explicitly adopts the old volume at its original mount root, preserves the owner and credential layout needed for rollback, and guards against creating a replacement for a detected installation.
- **Verification:** the Windows PowerShell supervisor regression passed artifact arrival, partial publication, tampering and process transition checks. Disposable PostgreSQL denied a concurrent backup and released the lock after the holder was killed. The populated legacy-layout rehearsal proved the same database identity, note and revision through upgrade and rollback, and exercised fresh restore-target provisioning. Typecheck and all three builds passed. Native Windows `npm run verify` passed 419 of 433 tests. The historical POSIX VPS backup and restore-drill suites accounted for all 14 failures. Earlier preservation verification exercised owner/device/origin checks and a populated encrypted restore with deletion reconciliation. No provider calls, evaluation, or deployment ran.
- **Remaining manual prerequisites for fresh reconstruction:** owner-controlled Windows/Tailscale setup, exact iPhone peer name entered locally, recovery identity and independent backup destination, local encryption verification or explicit owner acceptance of unencrypted storage, and a dedicated provider project/key if remote AI is desired. Refer to the runbooks for the admission gates and secure setup steps.
- **Next:** verify and independently review the Sprint 003 changes and benchmark evidence before any activation decision.
