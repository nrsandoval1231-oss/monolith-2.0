# GitHub adapter lifecycle fixes (PR A)

> Historical excerpt. Totals apply to the original run.

Receipts for the lifecycle defects fixed on `fix/github-adapter-lifecycle`. Every `<name>-red.txt` is the new regression test failing on the code before that fix; every `<name>-green.txt` is the same test passing after it. `full-suite.txt` is the whole suite after all fixes (31 files, 203 tests). ANSI codes, absolute paths and the test database URL are stripped.

| Defect | Test (tests/github-lifecycle-\*.test.ts) | Receipts |
| --- | --- | --- |
| 1. Deleted documents never retired on partial runs; budget-cut changed documents kept serving the old version | `partial-retire`, `budget-cut-changed` (retire) | `partial-retire-*`, `budget-cut-changed-*` |
| 2. Removal did not fence recall, graph or profile until the final cleanup | `removal-fence` (removal) | `removal-fence-*` |
| 3. Installation check plus token mint reserved 2 calls on every step | `call-budget: a 60...` (new service per request), `call-budget-routes` (real step route, new app and service per request) | `call-budget-fresh-service-*`, `call-budget-routes-*` |
| 4. Re-select kept the old installation id and did not fence in-flight runs; stale connections stayed active | `reinstall-installation`, `reselect-generation-fence`, `finalize-deactivate` (budget) | `reinstall-installation-*`, `reselect-generation-fence-*`, `finalize-deactivate-*` |
| 5a. `/repos/{full_name}/...` broke on rename | `repository-id-paths` (budget) | `repository-id-paths-*` |
| 5b. Sub-router middleware leaked onto every `/api/*` route | `route-scope` (routes) | `route-scope-*` |

## How the call budget is fixed

The original handler built a new `GithubService` for every request, so a per-instance token cache never helps. Instead one `sync()` invocation now runs several one-request steps with the single client it minted: up to 60 steps or about 10 seconds of wall clock, whichever comes first, still inside the persisted call, entry and byte budgets. The checkpoint is persisted after every step and the 90 second lease is extended, so a cut-off request loses nothing. The 2 calls for installation check plus mint are charged only when a token is minted, once per invocation. There is no cache across requests; the token lives only in the invocation's local variables. The web step loop (`SourcesPanel.tsx`) only repolls while the returned status is active, so it works unchanged with multi-step responses.

The medium repository (60 directories, 20 documents) fails with `github_call_budget` on the earlier per-instance-cache version when a new service is built per request (see the `-red` files), and completes within budget after this change.

Behavior change: in `mode: "test"` with an injected client factory, the 2-call reservation is no longer made at all (previously it was skipped only when `mode` was `test`). Production `app` mode charges it per mint.

Other notes:

- Re-selecting a repository under a different installation now bumps the repository generation, so a run started under the old installation can no longer proceed (`reselect-generation-fence` leaves the run active across the re-select).
- `retireChanged` now locks the run row `FOR UPDATE` under the live lease inside its transaction.
- Fix 5b also scoped the identical `use("*")` in `apps/api/src/memory-routes.ts`; without it the unknown-route POST still returned 400.
- `infra/personal/github-grants.sql` now includes `installation_id` in the `github_repositories` UPDATE column grant. Re-run that file as admin on deploy.

## Not verified

- No live GitHub App: installation check, token mint and tree/blob responses are mocked transports. Real GitHub behavior (`/repositories/{id}/...` routing, rate limits, real step latency against the 10 second budget) is unverified.
- Server CPU and wall-clock limits for a multi-step invocation were not measured.
- `git/trees?recursive=1` was not used; large trees still need one request per directory.
- Removal interruption is simulated by failing the first capture delete, not by more than 100 real captures.
- No deployment, no push, no real data.
