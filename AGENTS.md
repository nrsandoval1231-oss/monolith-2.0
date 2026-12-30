# Monolith engineering

When stuck, uncertain, or recovering from context loss, reread the canonical PRD (or the governing mission or specification if no PRD exists), confirm the intended outcome and acceptance criteria, then continue within the approved scope.

## Start here

1. Read this file, [STATE](STATE.md), [MISSION](MISSION.md) and [MEMORY](MEMORY.md). Check the worktree, branch and verified base. Resume existing work from the next executable task and preserve unrelated edits.
2. Consult [PRD v0.4](docs/PRD.md), [decisions](docs/DECISIONS.md) and [architecture](docs/ARCHITECTURE.md) for the affected area. Read the relevant code and tests before editing. Use narrow searches and keep earlier evidence attached to the commit it verified.
3. Use the [Obelisk family identity](docs/BRAND.md) under D025 and the [canonical UI guide](docs/MONOLITH_UI_CANONICAL.md) for behavior and visual acceptance. Preserve earlier references as historical evidence.

## Product and architecture

- Monolith is a private, single-owner notebook. Open ready to write. Keep save, draft recovery, revisions and keyword retrieval independent of AI. Preserve Sprint 001B's immutable retry operations, independent cross-tab drafts, conflict resolution and deletion.
- Keep React/Vite in `apps/web`, Hono in `apps/api`, and owner-scoped processing in `apps/worker`. Extend shared contracts, PostgreSQL/pgvector and the existing leased jobs, retrieval and evidence paths in `packages/`. Keep dependencies and infrastructure lean.
- Preserve owner isolation and distinguish owner text and correction history from generated interpretations. Ground recall and relationships in attributable passages and eligible revisions. Preserve owner overrides, rejection, undo and deletion across retries and reprocessing. A shared name alone cannot establish identity.
- Coalesce background work at natural pauses after saving. Require explicit consent for processing and keep provider calls out of the keystroke path. Preserve contextual evidence and the accessible Explore list. Defer unsupported ingestion.

## Execution and verification

Finish the authorized outcome, establish the simplest measurable baseline and judge progress by capture, retrieval and recovery outcomes. If repeated fixes fail on unseen evidence, question the retrieval assumptions before expanding the architecture. Preserve privacy, integrity and independent evidence.

For setup use the [README commands](README.md#run-locally). For full verification use the [isolated test commands](README.md#verification), including `npm run test:restore-drill` when recovery is affected.

- One coordinator owns integration and the final verification record. For independent work, use subagents when supported and assign files or surfaces before they edit. Coordinate shared contracts and integrate in dependency order.
- Run `npm ci` when setting up the checkout or after dependency changes. Use `npm run verify:fast` and exact affected tests while editing. Diagnose failing commands before retrying. Keep assertions and acceptance gates intact.
- Before handing off a PR, run `npm run verify`, applicable browser suites and restore verification. Use disposable local test databases and synthetic fixtures. Check the actual results and record any skipped checks or known limits. D006 requires an independent review receipt before merge.
- Keep credentials, private notes and production resources outside test runs and committed evidence. Obtain separate approval for deployment, production operations, private data, live provider calls or spending. Review and merging belong to the designated reviewer.

## Continuity

Replace stale entries in [STATE](STATE.md) when the branch, blocker or next task changes. Record the verified SHA, executed commands, outcomes and outstanding manual checks. Keep [MISSION](MISSION.md) scoped to authorized work and link [engineering acceptance](docs/SPRINT.md) and the PRD. Link receipts and PRs in the handoff and keep progress reports concise.
