# Handoff to the local builder — 2026-11-22, after local verification

For Codex working in the owner's Windows checkout. Read `AGENTS.md`, `docs/PRD.md`,
`docs/DECISIONS.md`, and `docs/ARCHITECTURE.md` first. This is the operational
continuity record under D011/D018, not a new product specification. Preserve the
OpenAI-only builder/reviewer assignments and the owner's approval boundaries.

## Current state

- Goal: owner-only, Write-only alpha and the PRD's 100-capture pilot. **Local Linux
  engineering verification passes; real-personal-data alpha remains NO-GO** until
  the nine owner actions in `MONOLITH_PRIVATE_PILOT_READINESS.md` have live evidence.
- Remote `main` was inspected at `1f717727310ec8d8098438b0f52c1713960ab413`, which
  merges PR #43 through e113c19. That merge occurred outside this builder session.
  The separate `ops/vps-preparation` branch records the approved host preparation.
  Recheck the exact PR/main SHA before release approval; no app activation occurred.
- The Linux test source was canonical commit
  `49bafb6177f5524f068a8691d8708889dbe5fb69`. Application/backup/package sources were
  unchanged by the later evidence commits. Merging does not deploy anything.
- The owner separately approved SSH and VPS preparation. SSH and limited host/image
  setup are complete below. No builder merge, application activation, live database
  operation or provider inference has occurred.

## Retained local proof

Current index: `tests/evidence/local-verification/README.md`.

| Environment/check | Actual result |
| --- | --- |
| Ubuntu 26.04 WSL on this PC, local Docker PostgreSQL 17.11 | 50/50 files, 346/346 tests; zero failures/skips; typecheck, all 3 builds and format pass |
| Linux restore drill, actual client 17.12 and age/keygen 1.2.1 | 33/33 checks, including encrypted dump, POSIX permissions, restricted role and deletion reconciliation |
| Docker packaging | Processor/tools 2/2 images built, PGDG install succeeded; read-only startup and Linux graceful shutdown verified separately |
| Native Windows | Client 17.12 and age/keygen 1.3.2 installed; worker-focused 8/8; full 333 passed/13 failed, zero skipped; 48 files passed/2 failed |
| Native Windows restore | Three checks pass, then the POSIX folder/path assumptions abort the drill; Windows ACL support is not delivered |

The Windows test invokes the CLI's real shutdown handler through test-only IPC;
POSIX keeps actual SIGTERM delivery. Mutation evidence detects removal of the
idle-wake call. No privacy assertions were weakened. The independent Astra review
accepted local Linux evidence and compared all 1,224 archived files with the tested
tree: none changed/missing. The isolated Linux source and `_test` database were
removed after review; the required tools remain installed. Windows node_modules,
other databases and existing services were preserved. No new PNGs were retained.

Existing dependency audit: two critical and one moderate affected dev-tooling
packages. They are also present in VPS image layers because root tooling is
installed there. No dependency upgrade was mixed into this work; treat remediation
as a separate bounded topic. Local proof does not certify the live providers/VPS.

## Approved SSH and limited VPS preparation

SSH with the existing key passed without accepting any fingerprint. After separate
owner approval for VPS preparation, inspection found Docker/Git already installed,
four existing containers, and n8n/Traefik running. The earlier empty-host assumption
was wrong. UFW is inactive and root/password SSH remain enabled; no firewall or SSH
configuration was changed. Do not apply the empty-host hardening recipe blindly.

Created a password-locked monolith account with Docker-group access, installed only
the existing public key, and protected its SSH directory/key file. Monolith SSH
login and a later actual Docker daemon query passed. Docker-group access carries
host-level privilege; this is not an independent security boundary from other containers.

Staged source e113c198eb97b59a99ec6746410c89c3853c5003 under the matching directory
in /opt/monolith/releases, verified its archive SHA, and built both images on the VPS.
The read-only/network-disabled tools check reports PostgreSQL 17.12 and age 1.1.1.
Final inspection: n8n and Traefik still running, zero Monolith services running,
zero secret env files in the staged release. No Neon role/migration, Cloudflare
change, live backup or model call occurred. Receipts: vps-*.txt in the existing
local-verification folder. Payload provenance limitations are explicitly recorded.

**Next decision:** the owner was asked whether Monolith should share this VPS with
n8n/Traefik, or remain stopped while another host is chosen. Do not infer sharing
acceptance from the earlier empty-host plan. Keep all Monolith services stopped
until that choice and subsequent live-action approvals are recorded. Shared-host
hardening must preserve existing services and admin access. Do not create new SSH
keys or change Hostinger firewall settings under an assumption.

No private staging API deployment config was found. Reconstructing it is a separate
approved action. Secrets must be entered by the owner directly into the relevant
terminal/application, never chat; no server password or key is needed in a tracked file.

## After access, keep the live actions separately approved

The nine-action table in `MONOLITH_PRIVATE_PILOT_READINESS.md` remains the authority;
no row has been closed by the local tests. Proceed with the owner, one stage at a time:

1. Prepare the VPS under an approved setup scope, following `infra/vps/README.md`.
   Setup does not authorize starting the processor or making model calls. Defer
   the runbook's processor-role helper until the backup and migration approvals
   below: that helper applies migrations, not just grants.
2. Approve backup-role/key creation, the first live encrypted dump and isolated live
   restore. Keep the age private key off the VPS. Reapply current deletions before
   promoting a restore; require `SAFE TO USE` and deletion checks. Take the approved
   backup before any live migration; do not infer migration approval from backup approval.
3. Approve the exact integrated staging release and runner cutover separately.
   Processor-role preparation is a separately approved Neon action after the
   pre-migration backup. `enable-processing.ts` also migrates; obtain migration
   approval before invoking it. Create roles with SQL and verify they are not
   members of `neon_superuser`.
   Obtain provider-term/spending-control decisions before enabling remote calls.
   Stop the Cloudflare processor cron before starting the VPS runner; match API
   `processingVersion` with the worker startup `version`. The current prefix is
   `extract-v7`, including model, embedding model, dimensions and effort.
4. Obtain approval for the first live processing run before running the CLI against
   Neon or starting its service. `--once` processes up to two queued jobs, **not a dry
   run**. Check queue counts/version agreement before admitting the one synthetic
   test capture; unexpected existing work requires an owner decision. Service start
   in step 3 is conditional on this approval, not part of host preparation.

The physical-device sign-off, medium-effort evaluation, real-capture start date and
stop contact are still owner gates. Have the owner type secrets directly into the
relevant terminal/application; never ask for passwords, keys or env contents in chat.

## Decisions and reported live context

D012 is single owner. D013 requires retained text evidence. D014 GitHub intelligence
stays disabled/gated. D016 selects Cloudflare app/API, Neon database, a Hostinger
processor/backup VPS, extraction `gpt-6.2-astra` (temporary) at medium effort and
`text-embedding-3-small` at 1536 dimensions. VPS backups keep 30 days; deleted memories
can remain there until expiry. D017 records the owner's Neon Free plus $5 add-on
choice and 15-second processor idle polling. Provider hard stops and account terms
still require owner verification; application reservations are not billing controls.

Owner screenshots reported Ubuntu 24.04 on Hostinger, Neon PostgreSQL 17, and 6-hour
Neon history. Earlier staging receipts describe an older Cloudflare release with
remote mode and a 5-minute cron. Those are dated reports, not a current authenticated
inspection. The current live revision, settings, roles, queue and costs are unknown.

D015's Windows backup is superseded for alpha by D016. The task
`MonolithStagingBackup` was found scheduled. The owner chose to discuss removal only
**after VPS backups pass**; leave it unchanged. Local Linux success is not that proof.

## Known traps

- Real Neon dumps can contain `pg_attver` options. The restore tool strips/counts
  only those known lines; other load failures must roll back.
- Reconcile requires the restore marker and refuses after 24 hours. Keep deletion
  records current, then drop the marker before promoting a reconciled restore.
- Planned backup configuration keeps only an age public key on the VPS; no backup
  key is configured yet. A backup-folder writer can forge a new encrypted dump.
  Unhealthy backups or long failures need operator attention.
- Model/embedding/dimension/effort changes alter processing version. Do not silently
  adopt older queued versions; use an explicitly approved compatibility list.
- Medium-effort latency is unmeasured live. The 30 s provider timeout, 35 s processing
  bound and 90 s lease change together. Existing low-effort quality/cost is not a
  medium-effort acceptance result.
- Do not run Prettier over docs/*.md; its code-only check excludes these documents.
