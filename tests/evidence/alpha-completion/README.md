# Alpha completion audit — receipts (2026-12-16)

Scope: recovery audit of `main` `1e4ae35` + PR #44, a dependency remediation, two stale-test repairs, a
shared-host compose label and runbook/config consistency fixes. Synthetic data only. Nothing was deployed;
no live database, VPS, Cloudflare or OpenAI state was changed.

Environment: cloud Linux container, Node 22.23.5, native PostgreSQL 16 + pgvector (no Docker daemon),
Playwright 1.65 with the container's Chromium. Earlier receipts were on PostgreSQL 17 (WSL) and 16;
both majors pass.

| Receipt | Result |
| --- | --- |
| [verify.txt](verify.txt) | typecheck, 50/50 files, 346/346 tests, 3 builds, format |
| [browser.txt](browser.txt) | 78 standard, 39 iPhone 15 emulation, 10 intelligence, 4 canonical, 4 pilot, 1 CSP |
| [acceptance.txt](acceptance.txt) | pilot HTTP acceptance, intelligence acceptance, retrieval fixture gate, restart, restore drill 33/33 |
| [dependency-audit.txt](dependency-audit.txt) | 8 → 3 advisories; production tree 0; remaining 3 need a vitest major |
| [vitest-5-upgrade.txt](vitest-5-upgrade.txt) | vitest 3.2.7 → 5.1.2; advisories 3 → 0; native Windows suite 356 of 360 before and after (same 4 backup-tool failures) |
| [live-inspection.txt](live-inspection.txt) | Read-only: Neon endpoint disabled, org on Launch, Workers from 2026-11-18 |
| [continuation.txt](continuation.txt) | Second session, fresh container: 347/347, all browser and acceptance suites, connection review, provider key rejected |

Failures found and how they were dispositioned (failed runs are described, not hidden):

- Intelligence browser 8/10 → 10/10, and intelligence acceptance failure → pass. Both tests had gone
  stale after the 2026-11-17 recall grounding rules. Probe questions changed; recall code unchanged.
  The compound-question abstention is recorded as a limitation, not asserted either way.
- An iPhone run under a non-`mobile` project name failed 4 layout-branching tests; under the `mobile`
  name all 39 pass. Emulation only.
- Acceptance scripts need `docker compose restart db`; a scratch shim mapped it to the native service.

Not covered: anything live, WebKit/Safari, a physical device, real-provider quality at `medium`.
