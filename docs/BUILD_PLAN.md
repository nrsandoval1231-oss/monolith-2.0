# Bounded implementation sequence

0. Scaffold package manifests, TypeScript configs, local development, environment examples, database migration framework and basic smoke checks.
1. Implement identity, tenant-scoped capture and original storage; test idempotency.
2. Add processing queue, versioned extraction and source spans; test retries.
3. Add hybrid retrieval and grounded question-answering; test abstention and citation validity.
4. Add correction, deletion, export and memory relationships; test lifecycle and isolation.
5. Add audio/image interpretation and pilot instrumentation.
   Each slice: scoped PR, commands and receipts, tests, review findings, no automatic merge or deployment.

## Current slice: reliable text capture (2026-11-07)

Spec: PRD sections 4, 7 and 9, narrowed by the Phase 1 builder directive.
PR #1 verified merged at 4c7c2df before implementation.

- [x] Foundation and persistence: npm workspaces, strict TypeScript, React/Vite,
      Hono Worker, PostgreSQL/pgvector migration runner and transactional owner-scoped
      capture repository. Prove original preservation, durable reconnect, concurrent
      idempotency and conflicting key rejection against real PostgreSQL.
- [x] Authenticated API: Cloudflare Access JWT validation (issuer, audience,
      expiry, allowlisted subject); explicit local-only development identity.
      Test missing/forged identity, ownership, validation, origin checks, outages,
      and list/detail/keyword retrieval. No model answers.
- [x] Capture UI: near-empty obsidian home, See/Speak/Write, question field,
      text composer, saved list and source detail. Preserve unsaved text and retry
      key after failures, scope drafts by identity, accessible mobile/desktop.
      Browser tests must cover failed save, retry, reload and a fresh session.
- [x] Integrated verification: typecheck, deterministic DB/API tests, production
      build, desktop/mobile browser tests and retained synthetic-data screenshots.
      Independent final review of security, attribution and lifecycle; fix material
      findings, then open implementation PR without merging or deploying.

Implementation choices: Access provides private single-user sign-in without
introducing a new auth service; development identity is never production auth.
Originals remain immutable. Processing/provenance contracts are scaffolding;
See/Speak explain unavailability. Keyword search is labeled basic retrieval.
Dependencies provide the requested stack, SQL driver, JWT verification, runtime
validation, and repeatable tests; existing modules contain documentation only.
No extra service beyond the canonical database, and no GitHub Actions.


Verification completed: 16 database/API tests, 14 desktop/mobile browser checks,
strict typecheck, formatting, production bundles (Worker dry-run), production
package audit, and live local database restart/reconnect. Receipts and independent
review findings/disposition live in `tests/evidence/`. Both material review
findings were fixed with observed failing then passing browser regressions.
No production service was provisioned; no merge or deploy was performed.

## PR #3: ownership, lifecycle and trust

Base verified: PR #2 merged at f5cebd0. Canonical PRD remains authoritative.
No new runtime dependency/service is needed: existing PostgreSQL transactions,
Hono, React and test harness cover this milestone. This section records the
implementation choices rather than introducing a parallel product specification.

- [x] Add migration 003: content-free deletion tombstones and retained audit
  metadata; append-only user corrections; transactional future-object cleanup
  intents. Existing derivative foreign keys cascade on capture deletion.
- [x] Implement owner-scoped lifecycle repository/API. Serialize creation and
  deletion by submission key; 410 on attempts to reuse deleted keys. DELETE is
  200 with a receipt for an owned original or tombstone; 404 for unknown/foreign
  IDs. Corrections append with optimistic version checks and retry keys; never
  mutate originals. History is paginated and inspectable.
- [x] Implement JSON schema v1 export using one repeatable-read transaction,
  cursor batches and explicit byte/row/time limits. Fail before sending a file
  if limits/storage fail; never present a partial export as complete. Include
  all active originals, correction versions and available derived metadata.
- [x] Integrate restrained detail controls, confirmation, correction history,
  export and local-draft cleanup. Keep text from failed corrections in memory;
  on deletion invalidate saved views and matching pending draft keys in open tabs.
- [x] Document active data, browser storage, future objects/derivatives, audit,
  exported files and operator-owned backup expiration. Do not invent a retention
  period or imply that backup/R2 cleanup exists.
- [x] Run migrations twice, regression and new tests, desktop/mobile browsers,
  typecheck/build, formatting and dependency/security checks. Retain receipts and
  independent review; fix material findings, open PR, never merge or deploy.

Review focus: delete/create and delete/correction races; partial export or mixed
snapshots; cross-owner metadata leaks; browser copies resurrecting deleted keys;
truthful active-data versus backup/object deletion status. All receive targeted
regression tests. Production backup retention remains an explicit operator gate.


PR #3 verification: 33 real-DB/API tests, 28 desktop/mobile browser checks,
migrations/rerun, typecheck, web/Worker dry-run builds, formatting, dependency
security audit and PostgreSQL restart/reconnect. Independent review found two
material UI lifecycle gaps; both have observed RED→GREEN regressions. Retained
receipts: `tests/evidence/lifecycle/`. Runtime grants were additionally verified
with a temporary restricted role. No production deployment or merge performed.
