# Dense Universe visual verification

> Historical excerpt. Totals apply to the original run.

The disposable fixture contains 108 distinct notes and 108 projected memory nodes across nine memory kinds. All 170 visible edges resolve to current rows in PostgreSQL, each with an exact, source-hashed passage from both original notes. The sorted relationship IDs from the graph API match the sorted persisted IDs. Traversing those edges from one node reaches all 108, with zero isolated nodes and no projection truncation.

The fixture loads synthetic owner text, memory spans and organization records. Each supported connection has explicitly named workstream and subject evidence in both notes. The existing relationship publisher verifies that evidence and writes the relationships. The visual test opens the normal web app and retrieves the real API projection. It checks WebGL, camera rotation and restoration, selection, drawer traversal and label placement against fixed controls and other labels.

| View | Canonical reference | Desktop | Mobile |
| --- | --- | --- | --- |
| Overhead | [<img src="../../../../docs/design-reference/04/06-explore.png" width="255" alt="Canonical Universe overview">](../../../../docs/design-reference/04/06-explore.png) | [<img src="desktop/01-overhead.png" width="255" alt="Dense desktop overhead">](desktop/01-overhead.png) | [<img src="mobile/01-overhead.png" width="145" alt="Dense mobile overhead">](mobile/01-overhead.png) |
| Rotated | [<img src="../../../../docs/design-reference/04/07-five-years.png" width="255" alt="Canonical depth and density">](../../../../docs/design-reference/04/07-five-years.png) | [<img src="desktop/02-rotated.png" width="255" alt="Dense desktop rotated">](desktop/02-rotated.png) | [<img src="mobile/02-rotated.png" width="145" alt="Dense mobile rotated">](mobile/02-rotated.png) |
| Selected Projects cluster | [<img src="../../../../docs/design-reference/04/08-riverside.png" width="255" alt="Canonical Riverside selection and reading">](../../../../docs/design-reference/04/08-riverside.png) | [<img src="desktop/03-riverside-cluster.png" width="255" alt="Dense desktop Riverside focus">](desktop/03-riverside-cluster.png) | [<img src="mobile/03-riverside-cluster.png" width="145" alt="Dense mobile Riverside focus">](mobile/03-riverside-cluster.png) |
| Connected-note reader | [08 · Riverside](../../../../docs/design-reference/04/08-riverside.png) | [<img src="desktop/04-reader.png" width="255" alt="Desktop reader and connected notes">](desktop/04-reader.png) | [<img src="mobile/04-reader.png" width="145" alt="Mobile reader with original evidence">](mobile/04-reader.png) |
| Connected links | | Visible in reader screenshot | [Screenshot](mobile/05-connected-notes.png) |
| Projection and geometry | | [JSON](desktop/projection.json) | [JSON](mobile/projection.json) |

Create a disposable loopback PostgreSQL/pgvector database named `monolith_002e_dense_universe_test` and set `DATABASE_URL` to that database. This suite resets only its named synthetic owner and runs its two projects serially. It uses ports 5393 and 8993.

```sh
npm run db:migrate
CI=1 npx playwright test --config=playwright.universe-dense.config.ts
```

The desktop and mobile projects passed in 35.0 seconds. The four primary views showed 9, 9, 9 and 2 visible labels on desktop, and 9, 7, 1 and 1 on mobile, in view order. No displayed label intersected another label, escaped the stage or viewport, or covered the controls or reader. The test verifies at least one visible label in each primary view.

To replay with default-motion mobile emulation, set `DENSE_UNIVERSE_DEFAULT_MOTION=1` and add `--project=mobile` to the Playwright command. The software-WebGL runner has a 15-second assertion budget for camera settlement. The independent default-motion mobile replay passed in 27.1 seconds with the same geometry and navigation checks. [Default-motion projection](mobile/default-motion-projection.json)

Screenshots and JSON are written under `test-results/universe-dense`. No model provider was used. Mobile uses an emulated touch device with reduced motion for deterministic captures. The test still verifies that the touch gesture changes the camera pose. Desktop uses default motion. Physical GPU performance and owner visual sign-off remain open.

The captured overhead and rotated views use the Chalk field and matte Sage/Stone nodes from canonical references 06–08. The selected Riverside reader adds Clay emphasis and opens the persisted neighboring notes. The fixture is smaller than the multi-year archive illustrated in reference 07, so its empty canvas margins and cluster density differ.
