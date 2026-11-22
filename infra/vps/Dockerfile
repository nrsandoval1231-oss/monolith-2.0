# Two images from one install:
#   processor  (default target in compose) runs the worker CLI (apps/worker/src/cli.ts) and nothing else.
#   tools      nightly backups and the restore tool: the processor's Node install plus a PostgreSQL client
#              whose MAJOR VERSION MATCHES THE NEON SERVER (build arg PG_MAJOR) and `age` (encryption).
# Installs only the worker workspace plus root tooling (tsx runs the TypeScript directly, as in
# `npm run worker`). NODE_ENV is deliberately NOT set: it would skip tsx at install time.
FROM node:22-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
# --ignore-scripts: no package install script runs in the build.
RUN npm ci -w @monolith/worker --include-workspace-root --ignore-scripts \
 && npm cache clean --force

FROM base AS processor
USER node
CMD ["node", "--import", "tsx", "apps/worker/src/cli.ts"]

FROM base AS tools
# Must equal the Neon project's Postgres major version (shown in the Neon console). backup.sh refuses to
# run if it does not match the server it connects to.
ARG PG_MAJOR=17
USER root
# PostgreSQL client from the official PGDG apt repository (Debian's own package is one major version);
# age from Debian. Neither is a Node dependency; nothing here runs in the processor image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg age \
 && install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends "postgresql-client-${PG_MAJOR}" \
 && apt-get purge -y curl gnupg && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*
# Only the scripts the tools image runs: nothing else under infra/vps (such as a local env file) can reach a layer.
COPY infra/vps/backup.sh infra/vps/restore.ts infra/vps/reconcile.ts infra/vps/neon-dump.ts ./infra/vps/
USER node
CMD ["/app/infra/vps/backup.sh", "--daemon"]
