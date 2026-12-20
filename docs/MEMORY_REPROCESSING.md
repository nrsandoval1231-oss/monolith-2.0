# Controlled memory reprocessing

The reprocessing command prepares existing web notes for a reviewed processing
version. It uses the same owner, lease, source revision and budget checks as
ordinary processing. An inventory is read-only and reports counts and estimated
costs. It does not import or send note text to a provider.

## Start with an inventory

Run on disposable infrastructure during development. For a future owner-approved
personal operation, verify the exact model and published rates, dedicated project
spending controls, API/worker agreement, current encrypted backup, and the
latest deletion ledger. Restore both recovery artifacts to an isolated target
before relying on them for rollback. Let pending requests finish with the prior
worker before switching versions. Pause the scheduler while planning and confirm
which version will process any jobs before resuming it.

Supply the protected loopback database URL and the reviewed model settings to a
local shell. The tool derives the processing version from that configuration.
Avoid placing the admin URL or project key on the command line. The read-only
inventory does not need a provider key.

```powershell
node --import tsx infra/personal/reprocess-memory.ts dry-run --owner <owner-id>
```

The estimate uses current revision size, extraction output cap and configured
rates. Provider usage, retry count and actual embedding reuse can differ. The
inventory counts compatible existing vectors. The worker reuses a vector only for
the same exact quote in that capture with the same embedding model and
dimensions. A price estimate cannot relax the persistent UTC budget.

## Prepare, run or cancel after separate approval

Use the approved migrated schema and an operator role. The commands below are
intended for a separately authorized operation.

```powershell
node --import tsx infra/personal/reprocess-memory.ts prepare --owner <owner-id> --approve
node --import tsx infra/personal/reprocess-memory.ts resume --owner <owner-id> --run <run-id> --approve
node --import tsx infra/personal/reprocess-memory.ts rollback --owner <owner-id> --run <run-id> --approve
```

Preparation records revisions and creates no processing job. Resume queues up to
20 notes and reports pending, running, stale, failed and completed counts. Repeat
resume to reconcile the recorded job outcomes or queue the next batch. A note
edited after preparation is stale and remains outside the run. Deleted items
cascade out of the inventory. The normal worker applies its own retry limits. A
finished ineligible job does not become a new paid request on each resume.

Before a run publishes, rollback cancels its unfinished jobs and clears their
leases under the same owner lock as the worker. A provider request already sent
may still be billed. Its result cannot publish after cancellation. If any job in
the run has published, rollback refuses to overwrite newer derived records or
owner decisions. Pause the new scheduler, retain the complete original volume,
and recover in a separate database from the verified encrypted archive and
latest deletion ledger. Review current owner edits and reconcile deletions
before any recovery cutover. Follow the [disaster recovery runbook](DISASTER_RECOVERY.md).
