# Sprint 002E · Explore re-review

Implementation `55e6446dd7b9a2220aa75d4493d4673db35ae767` follows the first UI review at `271ac20ebc08dc97f8d2c148acf8c2ec00d20257`. [PR #67](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/67)

Markdown remediation is independently reviewable at `b0f9afbd756f56c4c76db7d236d9ca901fdb7e4e`. [PR #66](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/66)

## Reader and layout regressions

The real graph omitted `noteVersion` for the first Riverside revision. A separate browser context committed a replacement through the normal revisions API, outside the reader tab's BroadcastChannel. The prior code received revision 1 and kept the old quotation, connection, and reader open. Both browser projects reproduced the missing refresh. The fix normalizes absent versions to zero, clears cached reader evidence while opening or reopening a source, and refreshes the projection on mismatch. Tests hold the real capture read, verify that evidence and related controls stay hidden while unverified, and check that the refreshed projection drops the obsolete node and edge.

The label layer places measured labels in screen space inside the shared canvas and visible viewport. It tries nearby positions in priority order and avoids the navigation, graph controls, preview and reader. Labels without room are visually hidden and the accessible list remains available.

The first cold dense replay encountered PostgreSQL's existing five-second statement deadline. Using the restricted API role from the deployment grant script against freshly populated PostgreSQL, the original edges read timed out at 5,004 ms and the complete overview took 5,113 ms. The graph repository now discourages nested loops and disables JIT inside its existing read-only transaction. The restricted-role replay took 60 ms for the edges read and 132 ms for the full 108-node overview. Single-note focus took 83 ms and the 20-ID handoff took 116 ms. The five-second deadline, bounded projection and relationship eligibility still apply. The pooled connection regained the original planner settings after the transaction. The seven graph database tests passed on a fresh database, including the new cold dense and existing bounds regressions.

## Evidence

The [dense visual receipt](dense-universe/README.md) includes overhead, orbit, cluster focus and reader captures from the real graph API. The fixture publishes relationships through the production relationship publisher. Browser checks verify the persisted relationship IDs, connected component and exact endpoint passages. All data and services used for testing were local and synthetic.

## Verification

| Command or suite | Result |
| --- | --- |
| `npm ci` | Passed |
| `npm run verify:fast -- --db` | Typecheck and 129 tests across 20 files passed |
| `npm run verify` | Typecheck, 422 tests across 61 files, web build and API and worker dry-run builds passed |
| `npm run test:browser` | 94 desktop and mobile checks passed |
| `npm run test:browser:csp` | One check passed with actual WebGL under the shipped policy |
| `npm run test:browser:canonical` | Four desktop and mobile checks passed |
| `npm run test:browser:intelligence` | 24 desktop and mobile checks passed on a fresh fixture database |
| `npm run test:browser:pilot` | Eight desktop and mobile checks passed, including all four cross-device reader cases |
| `npx playwright test --config=playwright.universe-dense.config.ts` | Two checks passed with the 108-node persisted projection. One additional default-motion mobile replay passed |
| `npm run test:restore-drill` | 40/40 checks passed |

On the reviewed implementation, `npm run test:browser:pilot -- --grep 'revision-zero Explore reader'` failed on desktop and mobile at the missing refresh notice. The first fix replay passed both. The complete regression also checks reopening the same reader after a cross-device edit.

The first standard browser run timed out waiting for one of the three mobile lockless recovery buttons after reload. Its isolated replay and the full standard rerun passed with the original assertions.

An earlier intelligence run encountered a 503 during fixture cleanup while the API was restarting. The remaining mobile fixture reused the leftover notes and reported ambiguous results. The final run used a fresh disposable database and stable application processes.

## Combined tree

`git merge-tree --write-tree` produced `dbee8d9ff3a73739d01fd763e8decc1541a35209` from the UI implementation and the updated Markdown head. The archived tree passed `npm ci`, `npm run typecheck`, `npm test -- tests/markdown-export.test.ts tests/export.test.ts tests/graph.test.ts tests/explore-label-layout.test.ts tests/note-relationships.test.ts` (31 tests), and `npm run build -w @monolith/web`. A fresh database run of `npm run verify` passed typecheck, all 428 tests across 62 files, the web build and the API and worker dry-run builds. An isolated Playwright replay passed four desktop and mobile Markdown checks, including the combined All notes control, JSON availability and blocked incomplete downloads. The integration tree was exercised without merging either branch.
