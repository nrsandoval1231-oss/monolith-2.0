# Owner-scoped PostgreSQL memory worker

Durable jobs remain in PostgreSQL, with leases, bounded attempts/concurrency and
request ordering across processing versions. `npm run worker` polls the explicitly
configured owner; `npm run worker:once` drains at most two jobs. No transaction is
held over model calls. Restart/connection errors are safe; abandoned leases expire.

The chosen runner is this CLI in a container on the VPS (D016; see `infra/vps/README.md`). It polls
every `PROCESSOR_IDLE_POLL_SECONDS` (1–3600, default 1) when idle, so a Neon Free database can
suspend between checks, logs its processing version at start, and stops promptly on SIGTERM.

The Cloudflare scheduled entry is kept but must stay unscheduled while the VPS runs. It uses Hyperdrive and requires PROCESSOR_OWNER_ID.
It pins production mode and rejects fixtures. Its build is dry-run only; no cron,
Hyperdrive binding, secret or deployed resource is provisioned. No Redis/Queues
service or separate vector store is introduced. See docs/MEMORY_INTELLIGENCE.md.
