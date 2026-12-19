# Sprint 002 · Engineering harness and automatic organization

## 002A · Harness and design

Open a dedicated reviewable PR with bounded startup records and dependency-free fast verification. Reconcile the [UI guide](MONOLITH_UI_CANONICAL.md) with [D021 and 04 Sage & Clay](BRAND.md). Document missing approved artwork and visual checks. Keep runtime styling changes and organization features out of this PR.

## 002B–E · Organization

- Produce concise titles, restrained tags and automatic people, project, topic and date collections from eligible saved revisions. Allow multiple memberships on one stable note ID. Preserve owner edits and overrides through reprocessing.
- Show related notes in the editor after natural pauses, with grounded explanations and links to both exact passages. Confirm, reject and undo relationships. Keep contextual suggestions dismissible and preserve typing focus.
- Provide portable Markdown with readable filenames, stable references and working relative links. Preserve structured JSON export.
- Reuse existing PostgreSQL, pgvector, leased jobs, retrieval and evidence. Require consent before processing. Keep persistence and search available with processing disabled. Fence results by current source revisions and reject late results for deleted or superseded sources. Keep owner text and correction history intact.

## Acceptance

Extend [PRD §6](PRD.md#6-user-journeys) and [§9](PRD.md#9-success-criteria--acceptance) using fictional Riverside notes. Both project notes organize together and the garden note stays separate despite a shared name. Owner changes survive reprocessing. Contextual links resolve to current supporting passages. Rejection persists, undo works and Markdown links open after export.

Exercise concurrent edits, interrupted processing, frozen retries, stale results, deletion, owner isolation, disabled processing and the Sprint 001A/001B regressions. Run focused checks during work and `npm ci`, `npm run verify`, applicable browser suites and restore verification at handoff. Record exact SHAs, results, limitations and manual device, accessibility and visual checks.

## Delivery boundary

Open 002A for independent review before starting feature implementation. Keep follow-on PRs cleanly stacked where useful. Use disposable databases and synthetic fixtures. Deployment, production access, private imports, live providers, spending and merging are outside this delivery. Preserve the [canonical architecture](ARCHITECTURE.md) and existing Sprint 001B reliability.
