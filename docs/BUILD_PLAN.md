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
