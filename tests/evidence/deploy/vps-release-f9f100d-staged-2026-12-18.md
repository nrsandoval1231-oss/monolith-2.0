# VPS release `f9f100d` staged and built: 2026-12-18 (UTC)

Owner-approved scope: stage `f9f100dd06b1a0d352b500f1c68f03c8f880061e` (main after PRs #52 and #53) on the
VPS and build its images, **without restarting the processor**. No container was started, stopped or
restarted; no model call, database connection or Cloudflare change was made. Ids, counts and settings only:
no credentials, no host address.

| Step | Result |
| --- | --- |
| Source | `git archive` of `f9f100dd06b1a0d352b500f1c68f03c8f880061e` from a clean checkout equal to `origin/main`; 1,266 files; tar SHA-256 `7f9839416797f4f2620442777c416a5abb718464d57f02fd043806708bc706f8` |
| Upload | Tar SHA-256 on the VPS matched. Extracted to `/opt/monolith/releases/f9f100dd06b1a0d352b500f1c68f03c8f880061e` (did not exist before); 1,266 files; `tar --compare` reported only owner and mode differences, no content or size difference |
| Release folder extras | `processor.env` and `backup.env` are symlinks to the mode-600 files in `/opt/monolith`, as in the earlier release; 0 secret files inside the release. The compose `.env` (one key, `PG_MAJOR`) was copied from the `82cce82` release |
| Earlier images kept | Before the build, the running images were also tagged `monolith-processor:82cce82` (`sha256:4798bf07…`) and `monolith-tools:82cce82` (`sha256:abd955a3…`) |
| Build | `docker compose --profile backup build` in the new release's `infra/vps`: exit 0 |
| New images | `monolith-processor:local` = `sha256:8ee5c3cb8538fc9d5f6a8c615a76da9302a91dea3b5ccc1c254c7a5bacc8943c`; `monolith-tools:local` = `sha256:85da9b819cdadf4a7b78af56d8892815117e9e168780893de14d45ada82700d7`; created 2026-12-18 about 21:14Z |
| Tools image check | Read-only, network disabled: `pg_dump` 17.12, `age` 1.1.1 |
| Running containers after | Unchanged: processor and backup still on the `82cce82` images (`4798bf07…`, `abd955a3…`), started 2026-12-17T05:48:16Z, compose folder still the `82cce82` release; backup healthy |
| Other services | n8n and Traefik still up, uptime unchanged (2 weeks) |

## Consequences to know

- The `:local` tags now point at the `f9f100d` build. The running containers keep the `82cce82` images until
  they are recreated. A `docker compose up` from either release folder would start the new images.
- VPS rollback no longer needs a rebuild: the `82cce82` images are kept under the `:82cce82` tags.
- The processor image does not contain `tests/` (the build excludes it), so the evaluation harness and its
  corpus are not in the image. They are in the release folder, which matched the commit. The harness run
  has to mount the release's `tests/` into the container; the go-live receipt does not say how that was done.

## Not verified

- The new processor image was not started, so there is no `memory_worker_started` line for it.
- The evaluation harness was not run. Nothing was checked against the live database or the model provider.
- Image contents were not compared file by file with the commit; the build context was the verified release folder.
