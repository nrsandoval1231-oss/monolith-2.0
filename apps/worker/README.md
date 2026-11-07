# Owner-scoped PostgreSQL memory worker

Durable jobs remain in PostgreSQL, with leases, bounded attempts/concurrency and
request ordering across processing versions. `npm run worker` polls the explicitly
configured owner; `npm run worker:once` drains at most two jobs. No transaction is
held over model calls. Restart/connection errors are safe; abandoned leases expire.

The Cloudflare scheduled entry uses Hyperdrive and requires PROCESSOR_OWNER_ID.
It pins production mode and rejects fixtures. Its build is dry-run only; no cron,
Hyperdrive binding, secret or deployed resource is provisioned. No Redis/Queues
service or separate vector store is introduced. See docs/MEMORY_INTELLIGENCE.md.
