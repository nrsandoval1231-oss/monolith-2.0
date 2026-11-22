# Memory processor image: runs the existing worker CLI (apps/worker/src/cli.ts) and nothing else.
# Installs only the worker workspace plus root tooling (tsx runs the TypeScript directly, as in
# `npm run worker`). NODE_ENV is deliberately NOT set here: it would skip tsx at install time. The
# runtime environment (processor.env) sets NODE_ENV=production.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
# --ignore-scripts: no package install script runs in the build.
RUN npm ci -w @monolith/worker --include-workspace-root --ignore-scripts \
 && npm cache clean --force
USER node
CMD ["node", "--import", "tsx", "apps/worker/src/cli.ts"]
