# Owner-scoped PostgreSQL memory worker

Durable jobs remain in PostgreSQL, with leases, bounded attempts/concurrency and
request ordering across processing versions. `npm run worker` polls the explicitly
configured owner; `npm run worker:once` drains at most two jobs. No transaction is
held over model calls. Restart/connection errors are safe; abandoned leases expire.

The Node CLI requires `PROCESSOR_OWNER_ID` in production. Local development
can use `DEV_USER_ID`. The CLI logs the processing version at startup and polls
every `PROCESSOR_IDLE_POLL_SECONDS` (1–3600, default 1) while idle. SIGTERM
ends an idle wait immediately. Production rejects fixture mode.

The [Windows personal runtime](../../infra/personal/OPERATION.md) starts this CLI
with the personal owner ID and a dedicated database role when processing is
enabled. It checks that the API and worker use matching processing versions.
