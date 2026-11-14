# GitHub adapter lifecycle fixes (PR A)

Receipts for the lifecycle defects fixed on `fix/github-adapter-lifecycle`. Every `<name>-red.txt` is the new regression test failing on unmodified code; every `<name>-green.txt` is the same test passing after the fix. `full-suite.txt` is the whole suite after all fixes (31 files, 202 tests). ANSI codes, absolute paths and the test database URL are stripped.

| Defect | Test (tests/github-lifecycle-\*.test.ts) | Receipts |
| --- | --- | --- |
| 1. Deleted documents never retired on partial runs; budget-cut changed documents kept serving the old version | `partial-retire`, `budget-cut-changed` (retire) | `partial-retire-*`, `budget-cut-changed-*` |
| 2. Removal did not fence recall, graph or profile until the final cleanup | `removal-fence` (removal) | `removal-fence-*` |
| 3. Installation check plus token mint reserved 2 calls on every step | `call-budget: a 60...` (budget), `call-budget: an already...` | `call-budget-medium-*`, `call-budget-expiring-*` |
| 4. Re-select kept the old installation id; stale connections stayed active | `reinstall-installation`, `finalize-deactivate` (budget) | `reinstall-installation-*`, `finalize-deactivate-*` |
| 5a. `/repos/{full_name}/...` broke on rename | `repository-id-paths` (budget) | `repository-id-paths-*` |
| 5b. Sub-router middleware leaked onto every `/api/*` route | `route-scope` (routes) | `route-scope-*` |

Notes:

- `call-budget-expiring` is a guard for the new token cache (a token that is about to expire is never reused and each mint is charged). It passes before the fix too; its red file shows that.
- The 60-directory repository fails on unmodified code with `github_call_budget` (about 244 calls against a 200 limit) and imports in 84 calls after the fix.
- Fix 5b also scoped the identical `use("*")` in `apps/api/src/memory-routes.ts`; without it the unknown-route POST still returned 400.
- `infra/cloudflare/github-grants.sql` now includes `installation_id` in the `github_repositories` UPDATE column grant. Re-run that file as admin on deploy.

## Not verified

- No live GitHub App: installation check, token mint, expiry and tree/blob responses are mocked transports; real GitHub behavior (token `expires_at` format, `/repositories/{id}/...` routing, rate limits) is unverified.
- Token cache behavior across real Worker isolates (per-instance, in memory) is untested.
- `git/trees?recursive=1` was not used; large trees still need one request per directory.
- Removal interruption is simulated by failing the first capture delete, not by more than 100 real captures.
- No deployment, no push, no real data.
