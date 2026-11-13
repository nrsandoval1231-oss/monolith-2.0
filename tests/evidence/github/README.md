# GitHub adapter acceptance — 2026-11-13

Scope: native read-only documentation adapter; approved design in
`docs/superpowers/specs/2026-11-13-github-project-intelligence-design.md`.
No live GitHub App, real repository content import, merge or deployment performed.

## Final results

- `verify-final.txt`: `npm run verify`, typecheck, **193/193 Vitest tests**, web build and API/processor Worker **dry runs**.
- `tests-final.txt`: fresh full **193/193** after strengthening the five-project evaluation to use the real HTTP API for discovery/selection/import/recall.
- `pilot-http-green.txt`: actual Hono routes → synthetic GitHub transport → PostgreSQL captures/jobs → deterministic extraction/embedding → cited cross-project HTTP recall. Five synthetic repositories selected and imported. OAuth is separately exercised with an ephemeral synthetic user token and generated test RSA key.
- `browser-regression.txt`: **76/76** desktop/mobile Chromium checks, including **4/4** Sources cases. Connector responses in browser cases are mocked; persistence and authorization use the API/DB suites.
- `format-final.txt`, `typecheck-final.txt`: pass. No new runtime dependencies or services.
- `evaluation.json`: measured synthetic source precision/recall/coverage/citation checks, failure counts and zero external fixture cost. These are not live model quality, pricing or GitHub reliability estimates.

## Independent review

A fresh reviewer inspected the complete implementation at pre-fix HEAD `81dd9c8`
against audited main `9dc268f`. Source was later reorganized into reviewed slices;
that local pre-fix history is retained at `checkpoint/github-intelligence-before-review-fixes`.
Review identified five material defects:

1. Installation permission could exceed a member user's repository rights.
2. Late OAuth callback could undo disconnect.
3. Restoring A after A→B→A lost conflicts after stale edge cleanup.
4. Final manifest retirement was not fenced by the lease that fetched it.
5. New v5 extraction stranded existing queued v4 personal captures.

All addressed with regression coverage: `organization-red.txt`, `review-red.txt`,
`upgrade-red.txt` retain observed failures; `review-green.txt`, `verify-final.txt`
and `tests-final.txt` retain passing corrections. Personal-owner identity is now
verified at callback and token issuance; organization installations are explicitly
unsupported. Claimed OAuth state is finalized atomically and invalidated by
disconnect/new connection attempts. Restored content reuses extraction but
reconciles eligible links. Final retirement/checkpoint share a live leased
transaction. Exact matching v4 personal jobs are explicitly compatible with v5;
operator compatibility settings override this reviewed default.

Repository graph scoping and measured recall/import failure metrics were regraded
as required acceptance work and implemented; `graph-scope-red.txt` and passing
evaluation retain the graph regression. Citation accuracy is computed against
stored source slices, not assigned a constant. No reviewer minor is left deferred.
The reviewer did not certify live configuration, retention, isolation or model cost.

## Historical attempts and limits

Other `*-red.txt`/`*-initial.txt` receipts are expected failing tests or intermediate
runs, not acceptance claims. The first Sources browser run incorrectly queried an
accessibility-hidden navigation element while the dialog was open; the corrected
check includes hidden elements to count the unchanged navigation structure.
The first strengthened HTTP pilot attempted to reuse a completed import run for
new evidence and correctly failed closed; it now starts an explicit new run.
Receipt whitespace/ANSI decoration is sanitized without changing result text.
Tracked historical screenshots overwritten by the existing browser harness were
restored; no new binary evidence is committed.

## Gates before real use

Configure a personal-account GitHub App (Contents/Metadata read only, selected
repositories), owner-bound OAuth callback, secrets and runtime grants for migrations
009/010. Complete existing credential rotation, provider policy/spending, private
identity/isolation, backup-retention and restore/deletion-reconciliation gates
before setting `GITHUB_IMPORT_APPROVED=true` on API and processor. This flag is
unset by default. Repeat synthetic acceptance on private staging after explicit
deployment approval. Choose the intended APEX repository through discovery;
apex-3.0 and apex-operating-system both exist. The real five-repository Definition
of Done remains gated, not claimed by local fixtures.

## Standalone PR slice verification

Each snapshot ran `npm run verify` against its own fresh synthetic `_test`
database, with dependencies installed inside an isolated source archive:

| Slice | Result | Receipt |
| --- | --- | --- |
| Selection/client | typecheck, 173 tests, all build dry runs pass | slice-client-verify.txt |
| Evidence/lifecycle | typecheck, 177 tests, all build dry runs pass | slice-evidence-verify.txt |
| App/manual sync | typecheck, 190 tests, all build dry runs pass | slice-app-verify.txt |
| Complete pilot | typecheck, 193 tests, all build dry runs pass | verify-final.txt and tests-final.txt |

The first client-snapshot attempt accidentally used the full stack's schema-10
scratch database. Its two old restricted-role tests correctly failed against
newer triggers requiring source grants. `slice-client-verify-initial.txt` retains
that setup mismatch. A fresh schema-8 database for the client snapshot resolves
it without weakening tests or permissions. Later slices each use their own fresh
schema as well. Source archives are disposable verification copies, not deployed
or ingested repositories.

## Authorized merge gate

Owner explicitly authorized merging #18–#21 when green. Fresh `npm run verify`
passes typecheck, 193 tests and all build dry runs (`merge-verify.txt`);
`npm run format:check` passes (`merge-format.txt`). The source heads match the
independently reviewed/fixed pilot; only these merge receipts are added afterward.
GitHub reports no commit statuses, Actions runs, check runs, submitted reviews or
unresolved review threads on the four heads at inspection. `merge-head-checks.json`
retains the check-run observations. Main remains at the audited baseline before
the first merge. Branch-protection configuration inspection returned 403; it was
not modified or bypassed. Merges use GitHub's normal protected merge endpoint,
expected head SHAs and merge commits to preserve stack ancestry. Deployment and
real-content admission remain separately gated and are not authorized here.
