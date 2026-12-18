# Staging at `82cce82`: observed 2026-12-18 (UTC), read-only

A read-only inspection on 2026-12-18 found deployments labelled `82cce82a871ea80f69b78a896b99a13ef79362a4`
(PR #49, the recall name-matching fix) on all three parts of staging, made on 2026-12-17 about three minutes
after the PR merged. No receipt was written at the time. The evidence is labels and timestamps: a deployment
message, a Pages source field and a folder name. Content was not checked. Nothing was changed. Counts,
ids and settings only: no note text, no credentials, no host address.

| Part | Observed |
| --- | --- |
| API Worker `monolith-staging-api` | Latest deployment created 2026-12-17T05:47:59Z, message `release 82cce82a871ea80f69b78a896b99a13ef79362a4`, version `2561cf1a-e74a-4f62-a5e9-7e14df31123b` at 100% (`wrangler deployments list`). The two before it are the go-live ones: `3fc30efc-…` and the secret change `fe4d47c3-…`. |
| Pages `monolith-private-staging` | Latest production deployment `3e1dd75a-e772-4058-a893-b8039b9a95bb`, source `82cce82`; the one before is `695e4dd9-…` at `9469354` (`wrangler pages deployment list`). |
| VPS release | `/opt/monolith/releases/` holds `82cce82…`, `9469354…` and `e113c19…`. Both containers run from the `82cce82…` release folder (compose working directory), started 2026-12-17T05:48:16Z. Images `monolith-processor:local` and `monolith-tools:local`, created 2026-12-17T05:46:47Z and 05:47:06Z. |
| VPS processor | Running. Its `memory_worker_started` line reports version `extract-v7:gpt-6.2-astra:text-embedding-3-small:1536:effort=medium` and `idlePollSeconds` 1200. |
| VPS backup service | Running, healthy. |
| Evaluation state file | None found. No `live-provider-evaluation-state*.json` on the VPS root file system (`find / -xdev`) or in either running container. |

Rollback targets from here: API `fe4d47c3-5b92-450a-b8af-ab2c3a697f50`, Pages
`695e4dd9-6882-4dc8-bde7-0c6372a251d9` (the `9469354` go-live deployments).

## Not verified

- Who ran the deployment, and whether its gates were checked at the time.
- That the served assets match a build of `82cce82`, and what `GET /api/intelligence/status` returns (the
  site is behind Access; no browser session was used).
- That the VPS release files and images match the commit (folder name and timestamps only).
- Whether the `medium` evaluation was run again after this deployment. No report or state file was found;
  the database was not queried.
- The fix against the live model. PR #49's own evidence is an offline replay and 13 database tests.
