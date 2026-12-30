# Local builder handoff

[Root state](../STATE.md) identifies the branch, verified revision and next
action. Follow [engineering instructions](../AGENTS.md), the [mission](../MISSION.md)
and [canonical PRD](PRD.md). Use the [README](../README.md) setup and verification
commands with synthetic data and disposable development and test databases.

## Personal installation boundary

The owner operates the [Windows notebook](PERSONAL_DEPLOYMENT.md) privately
through Tailscale. Keep personal storage, backup files, recovery keys, provider
keys and identifying device information outside the repository. Never run a
development or test command against the personal database.

Use [disaster recovery](DISASTER_RECOVERY.md) for isolated restore and deletion
reconciliation. Follow [pilot readiness](MONOLITH_PRIVATE_PILOT_READINESS.md)
before personal use. Changing the personal installation, processing provider,
spending limit or real data requires separate owner authorization.
