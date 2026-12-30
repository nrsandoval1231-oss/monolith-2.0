# Monolith engineering state

> Retained Sprint 003 integration checkpoint. [Root STATE](../STATE.md) governs current handoff and [root MISSION](../MISSION.md) records active authority. Branch and sprint labels below describe the recorded engineering work.

- **Integration base:** `f51896087fc30ba2f2f3d2dec7e0b14c7b146c72`, with PR #71 merged.
- **Active sprint:** [003 Memory Engine 2.0](SPRINT.md). Model configuration, reproduction, retrieval, connections, synthesis, surfaces and existing-note reprocessing are independently reviewable. Verification uses synthetic notes and disposable infrastructure.
- **Personal deployment:** [Windows operation](PERSONAL_DEPLOYMENT.md) and [disaster recovery](DISASTER_RECOVERY.md) remain the operator references. A live model change or notebook reprocessing requires separate owner authorization.

## Note search (proposed, D026)

Remember's matching notes use the note search in [Architecture](ARCHITECTURE.md).
Before any deployment: apply migrations 020 and 021, then run the runtime grants
again (`infra/cloudflare/processing-grants.sql`, or the personal provisioning
script) for the API and processor roles. Configuring a model makes the worker
embed every eligible note, which counts against the model budget. The gates are
measured with `tests/recall-benchmark/search-run.mts`; no gate is recorded as
passed here. A 24/24 result quoted for the 100-note diagnostic belongs to the
unmerged #78; main and this branch score 19/24.

## Note answers (proposed, D026)

Written answers from notes exist behind `RECALL_NOTE_ANSWERS`, off by default
and not enabled anywhere. They are measured with
`tests/recall-benchmark/completion-run.mjs` and `score-answers.mjs`. On the two
used synthetic sets, with the local 8B model, 249 of 280 answerable questions
were right and 6 of 30 unanswerable ones were declined (the bar is 95% for each),
and 520 of 520 citations opened. The accuracy gates are not met, and enabling
note answers needs the owner's go-ahead.

## Sprint 003 verification

- **PR #77** integrates #74, #73, #70, #72, #76 and #75 with follow-up corrections. Runtime `cf09bb193958c8c12154a8fd29a1bf9628500e17` reproduced 25/26 exact source sets on the corrected benchmark. Both main and this runtime produced 19/24 exact sets on the broader 100-note diagnostic. See [verification and missed questions](../tests/evidence/memory-engine-2/integration-review/README.md).
- Local `npm run verify` passed typecheck, 516 tests in 72 files and all three builds. Browser emulation passed 14 focused checks and the encrypted restore drill passed 40 checks before the final role guard.
- The [corrected synthetic benchmark](../tests/evidence/memory-engine-2/corrected-baseline/README.md) supersedes the initial receipt. It records source coverage, exact citations, each remaining miss and unexpected result, and unsupported answer components.
- Final remediation on the corrected fixture retrieved 31/34 expected sources and produced 31/31 exact citations. The only strict source-case miss asks about unnamed projects and requires clarification. The previous comparison remains in the evidence folder. Broad quality acceptance remains open.
- Integrated runtime `08609e8bf1335534078c0097dd58de72836fd16f` passed typecheck, all builds, 490/490 tests, 8/8 desktop and mobile browser checks, and 40/40 encrypted restore and deletion reconciliation checks. The final independent scope review passed 27/27 tests on the same revision.
- The [controlled reprocessing runbook](MEMORY_REPROCESSING.md) covers a read-only inventory, separately approved runs, pre-publication cancellation and isolated recovery. No reprocessing, deployment or provider calls ran against the live installation.

## Previous deployment verification

- **Data boundary:** the live personal installation and its databases, credentials, Tailscale routes, scheduled tasks, backups, and settings are outside this worktree and remain untouched. Repository examples contain no live personal notes, database contents, recovery identity, secret values, or private device identifiers.
- **PR #69 remediation:** PostgreSQL releases the backup lock when its holding session dies. The Windows supervisor rechecks admission while locked and accepts a prior fresh verified artifact pair during publication. The migration command explicitly adopts the old volume at its original mount root, preserves the owner and credential layout needed for rollback, and guards against creating a replacement for a detected installation.
- **Verification:** the Windows PowerShell supervisor regression passed artifact arrival, partial publication, tampering and process transition checks. Disposable PostgreSQL denied a concurrent backup and released the lock after the holder was killed. The populated legacy-layout rehearsal proved the same database identity, note and revision through upgrade and rollback, and exercised fresh restore-target provisioning. Typecheck and all three builds passed. Native Windows `npm run verify` passed 419 of 433 tests. The historical POSIX VPS backup and restore-drill suites accounted for all 14 failures. Earlier preservation verification exercised owner/device/origin checks and a populated encrypted restore with deletion reconciliation. No provider calls, evaluation, or deployment ran.
- **Remaining manual prerequisites for fresh reconstruction:** owner-controlled Windows/Tailscale setup, exact iPhone peer name entered locally, recovery identity and independent backup destination, local encryption verification or explicit owner acceptance of unencrypted storage, and a dedicated provider project/key if remote AI is desired. Refer to the runbooks for the admission gates and secure setup steps.
- **Next:** investigate Q06, Q11, Q12, Q20 and Q23 and retest against unseen questions before drawing conclusions about general recall. Any live model activation or reprocessing remains an owner decision.
