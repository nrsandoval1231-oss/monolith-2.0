# Sprint 002 · Engineering harness and automatic organization

## 002B · Automatic organization

- Generate titles, restrained tags and people, project, topic and date collections from consent-eligible saved web notes using the existing worker. Present organization after saving. Browse and filter collections without duplicating a note.
- Allow title and tag overrides, collection dismissal and restoration, and a return to automatic values. Keep these choices across processing, version changes and retries. Fence publication and reads by current note version, correction generation and lease eligibility.
- Extend the Riverside fixture through disabled keyword search, processing, grouping and owner control. Preserve D021, save and recovery reliability, evidence and JSON export. Harness and design authority were merged in [PR #59](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/59).

## 002C–E · Follow-on work

- Show related notes in the editor after natural pauses, with grounded explanations and links to both exact passages. Confirm, reject and undo relationships. Keep contextual suggestions dismissible and preserve typing focus.
- Provide portable Markdown with readable filenames, stable references and working relative links. Preserve structured JSON export.
- Reuse existing PostgreSQL, pgvector, leased jobs, retrieval and evidence. Require consent before processing. Keep persistence and search available with processing disabled. Fence results by current source revisions and reject late results for deleted or superseded sources. Keep owner text and correction history intact.

## Acceptance

Extend [PRD §6](PRD.md#6-user-journeys) and [§9](PRD.md#9-success-criteria--acceptance) using fictional Riverside notes. Both project notes organize together and the garden note stays separate despite a shared name. Owner changes survive reprocessing. Contextual links resolve to current supporting passages. Rejection persists, undo works and Markdown links open after export.

Exercise concurrent edits, interrupted processing, frozen retries, stale results, deletion, owner isolation, disabled processing and the Sprint 001A/001B regressions. Run focused checks during work and `npm ci`, `npm run verify`, applicable browser suites and restore verification at handoff. Record exact SHAs, results, limitations and manual device, accessibility and visual checks.

## Delivery boundary

Submit 002B as a dedicated PR for independent review. Keep follow-on PRs cleanly stacked where useful. Use disposable databases and synthetic fixtures. Deployment, production access, private imports, live providers, spending and merging are outside this delivery. Preserve the [canonical architecture](ARCHITECTURE.md) and existing Sprint 001B reliability.
