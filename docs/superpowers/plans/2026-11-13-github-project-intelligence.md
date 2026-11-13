# GitHub Project Intelligence Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. Steps use checkboxes.

**Goal:** Deliver the approved read-only documentation adapter through the existing intelligence pipeline.
**Architecture:** Owner-bound GitHub App authentication, selective resumable imports into immutable captures, repository provenance and current-version filtering. Profiles project existing memories rather than storing duplicate summaries.
**Tech Stack:** Existing TypeScript, Hono, React, PostgreSQL/pgvector, fetch, jose and Vitest/Playwright.
**Spec:** docs/superpowers/specs/2026-11-13-github-project-intelligence-design.md

## Global Constraints

- Monolith understands. Foxglove verifies. Orloom executes.
- No new service, dependencies, GitHub writes, merges or deployments.
- Five repositories, 20 documents/repository/run, 32 KiB fetched/file, 10,000 characters/file, 200 KiB stored/run, 200 GitHub calls/run, 10,000 metadata entries/run.
- Synthetic validation only; no sensitive production ingestion before existing gates.

## Review Focus

- Callback replay/foreign installation must fail closed.
- Rate limits and crash retries must preserve total budgets.
- A→B→A must reuse content while citing the latest observation.
- Removed knowledge and partial manifests must not reappear after late work.
- Same-named subjects in different repositories must not merge facts.

### Task 1: Safe GitHub client and selection

Files: `packages/memory/src/github.ts`, `tests/github-client.test.ts`.
Interfaces: `selectGithubFile(path,size)`, `GithubClient` with bounded JSON GET, read-only App token and installation verification.
- [x] Write/run failing tests for allowlist, secrets, binary/size limits, URL/redirect boundaries, rate limits and token permission reduction.
- [x] Implement deterministic priority and bounded API responses using existing fetch/jose.
- [x] Run targeted tests and commit with retained output.

### Task 2: Evidence, import and lifecycle

Files: migration 009; `packages/db/src/github.ts`; capture, processing, recall, graph, reconcile and export modules; contracts.
Interfaces: owner-scoped connection, repository, sync and immutable content/observation storage; `GithubRepository` methods for selection/import/status/removal/profile.
- [x] Write/run failing real DB tests for provenance, unchanged/A→B→A idempotency, current/history citations, foreign IDs, recovery and deletion.
- [x] Reuse capture transaction/enqueue; preserve source text and shared connector lock order; add current-source eligibility and repository scope before LIMIT.
- [x] Run adapter integration and existing DB regressions; commit.

### Task 3: Authentication and manual sync API

Files: `apps/api/src/github-routes.ts`, `apps/api/src/github-service.ts`, API entry/dev wiring, config docs.
Interfaces: authenticated `/api/github/*` connect/callback/discovery/selection/sync/status/disconnect/removal endpoints.
- [x] Write/run failing route tests for callback state replay/owner mismatch, Origin and limiter gates, reduced permission validation, partial sync and rate-limit recovery.
- [x] Implement OAuth ownership proof with ephemeral tokens, App JWT, bounded resumable fetch batches and persisted budgets; disabled by default.
- [x] Run route tests and typecheck/build; commit.

### Task 4: Sources UI, claims and evaluation

Files: Sources panel, source/recall citation UI, extraction contract/model/validation, synthetic fixture evaluation, operational docs.
Interfaces: minimal Sources panel, profile projection, explicit claim status and versioned citations.
- [x] Write/run failing synthetic end-to-end tests for five-project architecture/rationale recall, cross-project scope, citations, conflicts, abstention and injection.
- [x] Implement panel and source context without changing ordinary capture semantics; add browser workflow checks.
- [x] Run full verification/browser checks, retain results, independent whole-branch review; fix material findings and open small draft PRs where access permits.

## Execution ledger

Approved design: user said “Approve”. Native execution follows the request to implement; no second approval checkpoint. Existing isolated feature branch is clean at cc2b817.
Pre-flight: Task 2 consumes Task 1 selection/types; Task 3 consumes Task 1 client and Task 2 persistence; Task 4 consumes Task 2 evidence contracts and Task 3 routes. All use repository IDs as strings (GitHub stable numeric IDs serialized losslessly).

### Review and implementation rulings

- Personal-account installations only: enforce the authenticated GitHub account ID/type at callback and each token mint. This closes organization installation permission ambiguity without storing user tokens or adding an ACL engine; organization support is deferred.
- Known unchanged v4 personal prompt: explicitly list the exact matching predecessor for v5; explicit operator compatibility settings override it. This avoids stranding pending personal captures without inferring version order.
- Regraded repository graph scope and measured recall/failure metrics as required acceptance work; both implemented rather than deferred.
- New source versions rejected for size/unsafe content retire positively identified stale pointers; incomplete listings preserve unseen sources.

Independent review identified five material defects (ownership scope, callback revocation, conflict restoration, stale final-manifest lease, v4 adoption). Each has a failing regression receipt followed by passing tests. Whole-suite final verification receipts are retained in tests/evidence/github. No merge/deployment or sensitive import is authorized by completion of this plan.
