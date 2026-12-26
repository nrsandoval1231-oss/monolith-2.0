# Monolith 2.0

A private, capture-first personal memory application. The first working slice
keeps original text reliably and supports opt-in, source-grounded memory processing.
Generated interpretations remain unreviewed until you review them.
Read the [product requirements](docs/PRD.md) and start with the [builder instructions](AGENTS.md), [current state](STATE.md), [authorized mission](MISSION.md) and [engineering memory](MEMORY.md).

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

The separate Windows personal runtime uses owner-only Tailscale HTTPS and an
isolated PostgreSQL/pgvector database. It is distinct from hosted staging.
See [Windows personal deployment](docs/PERSONAL_DEPLOYMENT.md) and its
[disaster recovery runbook](docs/DISASTER_RECOVERY.md) for setup and controls.

Write a thought, save it, close the browser, and return to **Saved thoughts**.
Open a capture to inspect the exact original and both capture/save timestamps.
Detail URLs are bookmarkable. With default processing disabled, the question field performs keyword
search over note text, titles and tags. With an explicitly configured model, it recalls source-backed memories,
quotes evidence and states uncertainty instead of inventing missing answers.

For the deterministic synthetic corpus, run `MEMORY_MODE=fixture npm run
dev:intelligence`. This is a development fixture, not a general local AI model.
See [memory operation](docs/MEMORY_INTELLIGENCE.md) and
[fixture evaluation](docs/RETRIEVAL_EVALUATION.md). No model key is bundled.

## Verification

```sh
# Separate disposable database: tests truncate its user-owned tables.
docker compose exec -T db createdb -U monolith monolith_test
# Required, there is no default. Use the port of the database above.
export TEST_DATABASE_URL=postgresql://monolith:local-only-monolith@127.0.0.1:5432/monolith_test
npm run verify
npx playwright install chromium
npm run test:browser
npm run test:browser:intelligence
npm run test:browser:canonical
npm run test:retrieval
npm run test:intelligence:acceptance
npm run format:check
# Optional, briefly restarts the local DB. Needs npm run dev started with
# API_PORT=8941 WEB_PORT=5373 APP_ORIGIN=http://localhost:5373
npm run test:restart
# Whole owner journey on desktop and phone against the running app and the local
# models (infra/local-models/README.md); receipt and screenshots go to --out or a
# temporary folder. Needs TEST_DATABASE_URL, pg_dump/pg_restore/psql and age.
npm run test:journey -- --out <folder>
```

If the test database already exists, omit `createdb`. Test and development
storage are separate. `TEST_DATABASE_URL` must name a dedicated database ending
in `_test`; check that its port is not another database server you care about. Browser tests use synthetic text
in the development database; never point the browser harness at personal data.
Use `npm run db:down` to stop the database while retaining its volume.

Retained results, screenshots and independent review are indexed in
[tests/evidence/intelligence/README.md](tests/evidence/intelligence/README.md). Canonical UI receipts are also indexed in [canonical evidence](tests/evidence/canonical-ui/README.md);
current private-pilot acceptance is in [pilot evidence](tests/evidence/private-pilot/README.md).
No GitHub Actions or deployed
resources are required by these commands. The Worker build is a dry run only.

## Working scope

[STATE](STATE.md) records verified capabilities, gaps and the next executable action. The [architecture](docs/ARCHITECTURE.md) describes the capture, search, processing and storage boundaries. The [canonical UI guide](docs/MONOLITH_UI_CANONICAL.md) covers Home, Remember and Explore. The [historical working-scope inventory](https://github.com/nrsandoval1231-oss/monolith-2.0/blob/813548470c1380e0f94cf2fb3bd869617e3493a9/README.md#working-scope) remains available for earlier pilot and asset gates.

## Privacy and lifecycle in this slice

Unsaved working drafts are kept in each tab's session storage, scoped to the
authenticated subject. A local-storage recovery copy keeps the latest draft
when a tab/browser is closed. Both stores are unencrypted. Tabs retain their own
text across reloads; saving one removes only the matching submission. If several
unsaved tabs are closed, only the latest local recovery copy is restored;
save thoughts before closing multiple unsaved tabs. A tab whose unsaved draft is
no longer the shared copy asks before it is closed; that cannot protect against
a crash, an OS kill or a mobile tab discard. Use a trusted browser profile;
clear site data to remove local drafts. If browser storage is unavailable, the
composer warns and retains text in memory while the page stays open. After an
ambiguous save failure, editing is paused until retry confirms the original
submission, preventing accidental duplicate writes.

Originals are never edited by API routes. The API returns no owner identifiers
inside captures and does not log text, SQL errors or tokens. Capture creation
and its metadata-only audit event commit together. Private text stays in
PostgreSQL; disabled/fixture modes send nothing to an AI provider. Explicit remote mode sends
source material/questions only to your configured approved model endpoint. Apply infrastructure TLS,
encryption at rest and least-privilege database credentials before real use.

Individual deletion, versioned interpretations and JSON export are implemented.
[Data lifecycle policy and export format](docs/DATA_LIFECYCLE.md) describe active
storage, browser copies, audit metadata, future R2 cleanup, export limits and
backups. The historical hosted staging/VPS arrangement used Neon history plus nightly
encrypted dumps retained for 30 days, as documented in [the data lifecycle record](docs/DATA_LIFECYCLE.md).
Those resources do not back up or restore the Windows personal database. The personal
deployment has a separate daily encrypted archive and hourly protected deletion ledger;
see its [backup and recovery runbook](docs/DISASTER_RECOVERY.md). Recovery evidence for
one environment does not verify the other.
Active-data deletion does not imply backup or physical-media erasure.

GitHub adapter setup and synthetic acceptance are documented in
[GitHub project intelligence](docs/MEMORY_INTELLIGENCE.md#github-project-intelligence-phase-1).
The native GitHub App and five real-repository staging pilot are not provisioned
by the implementation; security/retention gates remain required before content import.
