# Infrastructure inspection: 2026-11-11

Current checkpoint and resume plan: [README.md](README.md).

Repository `nrsandoval1231-oss/monolith-2.0`, source commit `21507f781b5676a7642184c28e38c56ad5f0d594`. Deployment runbook: `infra/cloudflare/README.md`.

## Cloudflare (read-only)

- Existing Wrangler authentication verified; no token copied to evidence.
- No Monolith Pages project, Worker deployment (`monolith-api` returned code 10007), Hyperdrive configuration or Access application found.
- An unrelated Hyperdrive configuration was left unchanged.
- Access organization lookup returned HTTP 403; no permission expansion attempted.
- No configured Monolith origin, Access issuer/audience/subject or Hyperdrive binding in this checkout.
- No Cloudflare resource, DNS record, role, secret, policy or permission was changed. Cloud login page was prepared only. No live URL exists.

## Neon (new isolated synthetic preflight only)

- Created `monolith-preflight` on the Free plan with PostgreSQL 17; observed server version 17.11 and pgvector 0.8.0.
- Created dedicated `monolith_preflight_test` and `monolith_browser_test` databases; browser migrations completed.
- TLS client verification passed. No existing Neon project changed; no paid plan selected.
- Free pricing checked at https://neon.com/pricing: advertised 1 GB storage and 100 compute hours per project/month. Free restore history is limited; durable pilot retention and a restore drill remain unresolved.
- The default branch name `production` is a provider label for this scratch project, not a production approval.
- Existing account authentication is required to find this project and retrieve credentials. Credentials and infrastructure identifiers are intentionally absent from this checkpoint.

## Still required

All runbook preflight tests must pass before staging. Configure and verify a dedicated runtime role, enforced TLS and at-rest protection, explicit backup retention, whole-hostname Access, immutable owner identity, disabled Hyperdrive caching, protected alternate hostnames, live security headers and synthetic acceptance. Processing remains disabled. Follow the runbook's deletion-tombstone reconciliation drill before restoring any real-data backup.
