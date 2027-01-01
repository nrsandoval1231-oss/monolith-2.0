# Memory universe: two approaches, measured

**Recommendation: pure Three.js (Arm A).** It is the only approach that could be measured. It is offered as an opt-in scene; the approved Explore scene stays the default. Houdini (Arm B) was written but never run, because Houdini is not installed on the reference machine, so it is **unverified**. This is a win by availability, not a measured win over Houdini. On January 1, 2027 the owner dropped Houdini and asked for its scripts to be removed. They remain in the commits of PR 95, at `dc457e4`.

Everything here is synthetic. Measured commit: `50cf46f` (clean tree). Later commits do not change the scene. They reword file paths in reports, tighten one browser test and remove the Houdini pipeline from the benchmark. After that removal, a short 1K desktop run completed 8 of 8 jobs, and 16 stills (1K and 10K, both themes, both scenes) were compared with the delivered ones. The new scene differed by at most 1 level in 255. Today's scene differed by at most 2, apart from 4 pixels in one still.

## Try it

Open `/?scene=universe#explore`. The choice is remembered in that browser. `/?scene=classic#explore` returns to the approved scene. Benchmark page: `npx vite --config tests/universe-benchmark/vite.config.ts`, then `http://127.0.0.1:5492/?arm=three&count=1000`.

## Result

"Today" is a reconstruction of the current Explore renderer, used as the control. It matched the shipping renderer in all six comparison images, five at 1K and one at 10K; none was made at 100K ([fidelity](fidelity.txt)). Medians of four repeats, 1920 x 1080 desktop on the physical RTX 5060. "Phone" is **emulation on the same desktop GPU with a throttled CPU; no phone was measured.**

Night is the heavier look of the new scene, so it is shown here. Ivory is in the [full results](results.md).

| Night theme                                    | Notes | Today  | Three.js |
| ---------------------------------------------- | ----: | -----: | -------: |
| Desktop FPS, display-limited                   |    1K |     60 |       60 |
|                                                |   10K |     60 |       60 |
|                                                |  100K |   59.8 |       60 |
| Emulated phone FPS, display-limited            |  100K |     60 |       60 |
| Desktop frame time p50 / p95, unlimited (ms)   |    1K | 0.43 / 0.54 | 0.57 / 0.73 |
|                                                |   10K | 0.64 / 2.06 | 0.92 / 1.44 |
|                                                |  100K | 2.40 / 15.05 | 3.33 / 4.94 |
| Select a note, desktop p95 (ms)                |    1K |    6.3 |      1.2 |
|                                                |  100K |  163.3 |      5.1 |
| First frame, desktop, display-limited (ms)     |    1K |    258 |      394 |
|                                                |  100K |    887 |      915 |
| JS heap growth, desktop, display-limited (MB)  |  100K |   33.8 |      0.6 |
| Renderer process growth, same runs (MB)        |  100K |   56.7 |     25.1 |
| GPU buffers + estimated render targets (MB)    |  100K | 12.2 + 0 | 13.0 + 26.2 |
| Scene code, gzip, without three (kB)           |   all |    5.9 |     19.0 |

- **Targets.** The 60 FPS desktop target was met at all three sizes. The 30 FPS mobile target was met in emulation only.
- **Where the new scene is better.** Slow frames (p95) on desktop at 10K and 100K and on the emulated phone at 100K, selecting a note at every size on desktop, and memory at 100K.
- **Where it is worse.**
  - The typical (p50) Night frame costs more at every size: on desktop as shown, and on the emulated phone 1.00 against 0.80 ms, 1.01 against 0.81 ms and 2.79 against 1.81 ms.
  - Slow frames (p95) are also worse at 1K on desktop, and on the emulated phone at 1K (1.25 against 1.02 ms) and 10K (1.24 against 1.18 ms).
  - Finding the note under the pointer is slower (p95). On desktop: 0.21 against 0.07 ms, 0.84 against 0.45 ms and 1.86 against 1.21 ms. On the emulated phone: 1.20 against 1.00 ms at 10K and 9.46 against 5.98 ms at 100K.
  - The first frame is slower at 1K and 10K. This metric is noisy: at 1K it was 258 against 394 ms in display-limited runs and 153 against 404 ms in unlimited runs. At 100K the order depends on the run type (887 against 915 ms, and 948 against 811 ms).
  - Night needs more video memory, and the scene ships more code.
  - In display-limited runs, none of this cost the new scene a displayed frame.
- **Groups.** Of each note's ten nearest neighbours on screen, 86 to 88% share its topic in the new scene (chance 28 to 29%). Today's scene is at chance, 15%. This is geometry only, and the new layout is built to do it. See the [image metrics](visual-metrics.md).
- **Real limit.** The live graph returns at most 2,500 passages and 2,500 originals, so 10K and 100K are stress tests, not product workloads.
- **Adaptive quality never engaged.** It was measured in Ivory only, display-limited, and the new scene held 60 FPS throughout. Its steps are covered by unit tests, not by a slow physical device. Night had no adaptive run.

Houdini generation time, asset size and frame rates: **no values**. Every Houdini cell in the recorded results says unverified.

## Maintainability

| | Three.js | Houdini + Python |
| --- | --- | --- |
| Source | About 2,160 lines of engine plus an 850-line scene component | About 1,500 lines of pipeline and tests, and it still needs the Three.js renderer |
| New dependencies | None | Houdini, a licence, numpy |
| When notes change | Layout recomputes in the browser | A new export for each notebook |
| Privacy | Notes never leave the page | A real notebook's link structure would have to be exported to another tool |
| Commercial use | No restriction added | Needs a Commercial or Indie licence; other output is stamped and refused |

The Houdini column describes the removed pipeline.

## How the look was reached

The [experiment log](../../universe-benchmark/EXPERIMENTS.md) records the techniques tried, what was kept and what regressed. Every light is a stored note and every line a stored link. Suggested links are dashed and accepted links solid. Nothing decorative stands in for data.

## Checks on this branch

Windows 11, disposable PostgreSQL, synthetic fixtures.

| Check | Result |
| --- | --- |
| TypeScript, web build, `npm run verify:fast` | Passed |
| Full test suite on Linux (Ubuntu 24.04, PostgreSQL 17) at `a733412`, 60 s timeout | **912 of 912 passed**, including the backup and restore drill tests. Run as three shards, each with its own database. The web build passed there too |
| Full `npm test` on Windows, before the Houdini removal, 60 s timeout | **910 of 914 passed.** Three `postgres-backup` tests and one `restore-drill` test fail. The same four tests also fail on the untouched base `6cedd38` on this machine. The backup failures fit Windows lacking POSIX file modes and SIGTERM. The drill failure is not diagnosed; it passes on Linux |
| Standard browser suite, production build | 139 passed, 1 skipped (touch only), 2 failed. The 2 are one `lifecycle` test on both viewports that needs a development server; it passed on one |
| Canonical / intelligence browser suites | 6 of 6 / 24 of 24 |
| Pilot Explore / CSP browser suites | 8 of 8 / 1 of 1 |
| Houdini Python tests, before removal | 70 passed, against a fake Houdini |
| `npm run format:check` | Warns on seven files this branch does not touch |

Browser suites ran on alternative local ports, because 5173 was in use. Specs were copied with only the port changed.

**Not run:** `test:retrieval`, `test:intelligence:acceptance`, `test:restart`, any physical phone, and anything inside Houdini.

## Review

Independent reviewers read the engine, the benchmark, the app integration and then the whole branch. They were AI reviewers separate from the implementers, not people. They first rejected the benchmark (a build could be replaced mid-run, and runs with a busy GPU were pooled) and blocked the integration (the camera view was lost on return). All of that was fixed before the measured run.

The last review read `7d41f50` and found no blockers. It asked for corrections to this receipt, which had left out unfavourable results; they are included above. Later edits corrected this receipt, two path-wording files and one browser test, and removed the Houdini pipeline.

A separate AI reviewer then read `a733412` and found it mergeable with no blockers. It asked for a check against unknown `--arms` names and for two more unfavourable figures and newer test records here. Those edits are the last commit, which was tested but not reviewed again. The owner asked for the review and merge on January 1, 2027.

## Known limits

- Deleting or backdating a note that has links can still move part of its group. In synthetic notebooks, a deletion typically moved 0.2 to 1% of notes by more than 3 units (worst case 10 to 16%). Moving a note to the oldest date typically moved 5 to 10% (worst case 14 to 25%). Unlinked notes do not have this effect.
- In Ivory on desktop, links are faint. On a phone-sized screen, dashed and solid are hard to tell apart without zooming.
- At 100K in Night, some distant links fall below visibility. Distant dimmed links may do so in smaller notebooks too.
- A notebook dominated by about 12 very large hubs has a bright white core: 3.0% of lit pixels on desktop and 4.9% on a phone-sized screen, measured before the final colour change.
- A reduced-motion mismatch reported in review was never reproduced; the fix is plausible, not proven.
- "Restore automatic layout" clears moved notes in both orientations.
- A burst of other GPU work inside a single benchmark job would not be detected. Jobs that started or ended with a busy GPU were excluded.

## Owner decisions, January 1, 2027

- The universe stays opt-in for now. The approved scene remains the default.
- Houdini will not be pursued, and its scripts are removed from this branch.

Images and recordings stay outside Git under D013. [SHA256SUMS](SHA256SUMS) identifies the delivered files.
