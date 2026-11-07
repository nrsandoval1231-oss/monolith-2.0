# Monolith 2.0

A private, capture-first personal memory application. The first working slice
keeps original text reliably; it does not generate memories or answers.
Canonical product direction lives in [docs/PRD.md](docs/PRD.md).

## Run locally

Requires Node 22.12+ (verified on Node 24), npm 11, and Docker Compose.

```sh
npm ci
cp .env.example .env
npm run db:up
npm run db:migrate
npm run dev
```

Open **http://localhost:5173**. Local development uses the explicit development
identity in `.env`; this is a convenience for your own machine, not a sign-in
provider. Both development servers bind loopback. Never expose them publicly.
Production uses verified Cloudflare Access identity; see
[Cloudflare setup](infra/cloudflare/README.md).

Write a thought, save it, close the browser, and return to **Saved thoughts**.
Open a capture to inspect the exact original and both capture/save timestamps.
Detail URLs are bookmarkable. The question field performs literal substring
search; it does not interpret natural-language intent or synthesize answers.

## Verification

```sh
# Separate disposable database: tests truncate its user-owned tables.
docker compose exec -T db createdb -U monolith monolith_test
npm run verify
npx playwright install chromium
npm run test:browser
npm run format:check
# Optional, with npm run dev running: briefly restarts the local DB.
npm run test:restart
```

If the test database already exists, omit `createdb`. Test and development
storage are separate. To override test storage, set `TEST_DATABASE_URL` to a
dedicated database whose name ends in `_test`. Browser tests use synthetic text
in the development database; never point the browser harness at personal data.
Use `npm run db:down` to stop the database while retaining its volume.

Retained results, screenshots and independent review are indexed in
[tests/evidence/lifecycle/README.md](tests/evidence/lifecycle/README.md). No GitHub Actions or deployed
resources are required by these commands. The Worker build is a dry run only.

## Working scope

- Authenticated text creation, immutable originals, timestamps and audit receipt.
- Transactional, owner-scoped idempotency; conflicting payloads return 409.
- Owner-scoped list/detail and paginated basic keyword search.
- Mobile/desktop capture UI, local draft recovery and safe ambiguous-save retry.
- Versioned user interpretations with inspectable history and immutable originals.
- Confirmed individual deletion, derivative cascades, safe retries and content-free audit.
- Consistent owner-scoped JSON export with documented size/time budgets.
- PostgreSQL migrations including pgvector and initial artifact, processing and
  interpretation contracts, with owner-preserving foreign keys.

**Scaffolded:** image/audio uploads, R2 integration, queue execution, extraction,
embeddings, semantic recall, AI answers, and generated relationships. See/Speak explain their unavailable state. No processing jobs or
interpretations are invented. Stored text remains `stored`, never `processed`.
Production authentication and managed infrastructure require operator setup and
live verification; no production sign-in or deployment has been exercised.

## Privacy and lifecycle in this slice

Unsaved working drafts are kept in each tab's session storage, scoped to the
authenticated subject. A local-storage recovery copy keeps the latest draft
when a tab/browser is closed. Both stores are unencrypted. Tabs retain their own
text across reloads; saving one removes only the matching submission. If several
unsaved tabs are closed, only the latest local recovery copy is restored;
save thoughts before closing multiple unsaved tabs. Use a trusted browser profile;
clear site data to remove local drafts. If browser storage is unavailable, the
composer warns and retains text in memory while the page stays open. After an
ambiguous save failure, editing is paused until retry confirms the original
submission, preventing accidental duplicate writes.

Originals are never edited by API routes. The API returns no owner identifiers
inside captures and does not log text, SQL errors or tokens. Capture creation
and its metadata-only audit event commit together. Private text stays in
PostgreSQL; this slice sends nothing to an AI provider. Apply infrastructure TLS,
encryption at rest and least-privilege database credentials before real use.

Individual deletion, versioned interpretations and JSON export are implemented.
[Data lifecycle policy and export format](docs/DATA_LIFECYCLE.md) describe active
storage, browser copies, audit metadata, future R2 cleanup, export limits and
backups. **Backup retention is unset:** an operator must choose and verify it,
including safe restore/deletion reconciliation, before real-data deployment.
Active-data deletion does not imply backup or physical-media erasure.
