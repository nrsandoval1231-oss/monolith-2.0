# Architecture — initial target
Web: React + TypeScript + Vite; API: Hono + TypeScript; hosting: Cloudflare Pages/Workers; database: PostgreSQL with pgvector; private object storage: Cloudflare R2. Queue/background worker via Cloudflare Queues or equivalent, chosen during implementation. Python is optional for later specialized processing, not a required service. Keep provider adapters isolated.

Flow: capture UI → authenticated API → transactional capture metadata + private artifact → queued processing → versioned memory interpretation → embedding/keyword indexes → source-grounded retrieval → answer with citations.

Deployable boundaries: apps/web, apps/api, apps/worker. Packages: contracts, db, memory, ui, config. Start as a modular monorepo. Never introduce microservices solely to match folder structure.

Security: owner_id checks at every storage/retrieval boundary, signed short-lived artifact URLs, secret management, request validation, rate limiting, data minimization, deletion propagation and audit events. Never log raw personal captures. Test tenant isolation from the beginning.

All implementation is prospective until verified.
