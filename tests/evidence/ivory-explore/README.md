# Explore verification

> Historical excerpt. Totals apply to the original run.

[Draft PR 88](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/88) · [PRD §8.4](../../../docs/PRD.md#84-universe) · [Design](../../../docs/MONOLITH_UI_CANONICAL.md) · [Brand manifest](../../../brand/family-manifest.json)

## Review the experience

Open `/#explore`. Drag to rotate, use Shift-drag or the secondary button to pan, and scroll to zoom. Touch supports one-finger rotation and two-finger pan and pinch. Search for **GridLens design rules** with ⌘K or Ctrl+K. Press Enter, open its three connections, choose another memory, then inspect the original and the evidence for the relationship. Try Focus, List and Sovereign. Connections opens the existing Sources dialog. No service activity or access controls were simulated.

The attached reference sets the desktop framing. The standing book, font files and Ivory and Sovereign tokens come from the Software Factory family kit. The 1280 × 800 check compares the header, centered search, leader labels, sphere highlight, anchored card, mode switch and camera controls. At 390 × 844 the card moves below the selection, zoom moves above it and navigation moves to the bottom. The original passages determine the text, note sizes and available links. The example has three supported neighbours instead of the twelve in the reference. Foreground blur and landmark positions vary with camera angle and notebook contents.

## Data and reproduction

The app requests the real owner-scoped Universe projection. The verification database holds synthetic field journals, project decisions, commitments, and original notes of varying lengths. There are 536 processed memories and eight unprocessed originals. The existing publisher generated 756 relationship pairs, 386 accepted and 370 suggested, each with evidence in two passages. The seed checks for an untruncated projection. There is no demo branch in the renderer and no private notebook or external provider in this check.

1. Follow the [local setup](../../../README.md#run-locally). Create an empty local PostgreSQL database named `monolith_explore_preview` with pgvector available. Use a private environment file as described at the top of [the seed script](../../seed-explore.ts). Set development auth and environment, memory mode disabled, user ID `explore-preview`, a loopback database URL and app origin `http://localhost:3000`.
2. Run `node --env-file=.env.explore.local --import tsx tests/seed-explore.ts` once. Run the API with the same environment and the web app with the same API port and `WEB_PORT=3000`.
3. Install Playwright Chromium and run `node --import tsx tests/explore-acceptance.ts`. This checks the fixture identity before capture. Outputs go to `.tmp/explore/`. It verifies the graph counts, grounded links, ambient and reduced motion paths, camera movements, restoration of full resolution, native touch and mouse picking, search, preview, relationship travel, reading, back, mode switches, theme, empty results and app navigation.
4. The [SHA-256 manifest](SHA256SUMS) identifies the specific screenshots and navigation recording delivered in the originating conversation. D013 keeps new binaries out of Git. A new capture will vary with timing.

## Measurement method

[Raw measurements](performance.json) use a four-vCPU cloud environment with Playwright Chromium and SwiftShader. The mobile test uses Chromium touch emulation. Each run measures from navigation until the graph response parses and until the canvas advertises its note count. The latter is a readiness signal, not a GPU paint timestamp. Frame intervals use requestAnimationFrame during a scripted pointer drag, counting changed camera positions after two warm-up moves. This samples interaction on the browser main thread. It does not measure hardware presentation or certify the PRD's desktop target. No physical phone or reference GPU was available.

| View | Graph response | Canvas signal | Rotation mean | Median frame | p95 frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop 1280 × 800 | 7,527 ms | 12,239 ms | 5.17 FPS | 166.6 ms | 483.3 ms |
| Mobile 390 × 844 | 2,490 ms | 4,076 ms | 11.88 FPS | 66.6 ms | 350.1 ms |
| Desktop repeat | 2,775 ms | 4,373 ms | 10.86 FPS | 66.7 ms | 333.3 ms |
| Mobile repeat | 2,949 ms | 4,798 ms | 19.32 FPS | 33.4 ms | 183.3 ms |

The isolated run and its [repeat](repeat.json) passed both interaction sequences with no captured page or console errors. They used the same implementation and settings. The screenshot manifest refers to the first of these two runs. The [earlier run](baseline.json) on `e872871` measured 4.69 and 11.40 FPS under load. Differences in CPU contention and response time prevent attributing the change to a particular optimization. Disabling antialiasing hurt line quality without a clear benefit, so the final renderer retains it. It batches sphere and edge draws, limits detail, suspends drift when reading and reduces pixel density on slow navigation frames. The dense software-rendered run remains well below 60 FPS. Measure on reference hardware before release.

## Engineering checks

The implementation head is `4ef80a2b2a96d7244f2aef21a7acff6f2d92d10e` against `12859b8ed5e4b0d71b443bf837a0fab58a75e65a`. Tests used disposable local databases. Long suites ran on isolated snapshots to keep browser evidence and test data separate from the running preview.

| Check | Observed outcome |
| --- | --- |
| Brand identity | Both SVG hashes and all eight token values match the pinned revision 3 manifest. |
| `npm run verify:fast` | TypeScript, whitespace and 46/46 focused tests passed. |
| `npm run build` | All three workspaces passed. Vite warns about the lazy-loaded 973 kB scene chunk (264 kB gzipped). |
| `npm run verify` | Earlier integration snapshot passed typecheck and 870/872 Vitest checks. Two timing cases failed under load. The slow-reasoning case in note-recall passed a targeted retry and both review-order cases passed in isolation with their original thresholds. The aggregate command did not pass and skipped its build. |
| `npm run test:restore-drill` | 40/40 on the unchanged backend. |
| `npm run test:browser` | 54 desktop and 54 mobile checks passed across snapshots and retries. A narrow reader hid Recenter and the loading status. The failing mobile scenario passed after the CSS correction. Three unrelated timeouts in deletion retry, cross-tab drafts and frozen-save recovery passed on the implementation head with unchanged thresholds. |
| `npm run test:browser:canonical` | 6/6 on the implementation head, including real WebGL loss, keyboard access, revision reconciliation and exact-source retrieval. |
| `npm run test:browser:pilot` | 8/8 at `7bc84e3` before the List filtering change. Included exact camera restoration, keyboard travel, expired evidence, search changing canvas pixels, and WebGL loss. The synthetic 120-node renderer test measured median rAF intervals of 16.7 ms on both viewports. This is distinct from continuous dense rotation. |
| `npm run test:browser:csp` | 1/1 using local production headers and the WebGL canvas on an integration snapshot. |

Independent source inspection at `7bc84e3` covered PRD §§4, 8.4 and 9. It confirmed fixes to the direct link, camera navigation from List, keyboard focus, composition input, gesture checks and narrow readers. It found that List search could still select results outside the active cluster. The implementation head filters the projection first and adds this scenario to the dense interaction test. Designated D006 review, owner approval, physical-device and reference GPU checks remain open. No release action taken.

## Navigation evidence

The Playwright recording captures the actual 1152 × 720 app, with regular motion enabled, using the preview API. The 35.36-second H.264 clip retains wall-clock playback after trimming the startup wait. Software rendering and concurrent testing affected the recording. The scripted actions drag the canvas, scroll, secondary-drag, recenter, search for GridLens, choose the design rules, follow one related note and switch modes. These are sampled camera positions from that run in scene units.

| Point in recording | x | y | z |
| --- | ---: | ---: | ---: |
| Before orbit | 0.1453 | 0.4219 | 16.0772 |
| After orbit | −13.2347 | 9.7029 | 1.1102 |
| After zoom and pan | −12.4000 | 8.0076 | 2.6082 |
| Search destination | 2.2381 | −1.9532 | 17.0484 |
| Related memory | 5.3431 | −1.7339 | 13.6459 |
