# Memory universe: two approaches, measured

**Recommendation: pure Three.js (Arm A).** It is the only approach that could be measured. It is offered as an opt-in scene; the approved Explore scene stays the default. Houdini (Arm B) is complete as code and **unverified**: Houdini is not installed on the reference machine, and installing it needs the owner's SideFX account and licence acceptance. This is a win by availability, not a measured win over Houdini.

Everything here is synthetic. Measured commit: `50cf46f` (clean tree). Later commits change report and capture wording and evidence only, not the scene or the measuring code.

## Try it

Open `/?scene=universe#explore`. The choice is remembered in that browser. `/?scene=classic#explore` returns to the approved scene. Benchmark page: `npx vite --config tests/universe-benchmark/vite.config.ts`, then `http://127.0.0.1:5492/?arm=three&count=1000`.

## Result

"Today" is a reconstruction of the current Explore renderer, used as the control. It matched the shipping renderer in all six comparison images ([fidelity](fidelity.txt)). Medians of four repeats, 1920 x 1080 desktop on the physical RTX 5060. "Phone" is **emulation on the same desktop GPU with a throttled CPU; no phone was measured.**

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
- **Where the new scene is better.** Worst-case frames at 10K and above, selection at every size on desktop, and memory at 100K.
- **Where it is worse.** The typical (p50) frame costs more on desktop at every size, the first frame is slower at 1K and 10K, it needs more video memory in Night, and it ships more code. None of this cost a displayed frame here.
- **Groups.** Of each note's ten nearest neighbours on screen, 86 to 88% share its topic in the new scene (chance 28 to 29%). Today's scene is at chance, 15%. This is geometry only, and the new layout is built to do it. See the [image metrics](visual-metrics.md).
- **Real limit.** The live graph returns at most 2,500 passages and 2,500 originals, so 10K and 100K are stress tests, not product workloads.
- **Adaptive quality never engaged**, because every run held the display rate. Its steps are covered by unit tests, not by a slow physical device.

Houdini generation time, asset size and frame rates: **no values**. Every Houdini cell in the results says unverified.

## Maintainability

| | Three.js | Houdini + Python |
| --- | --- | --- |
| Source | About 2,160 lines of engine plus an 850-line scene component | About 1,500 lines of pipeline and tests, and it still needs the Three.js renderer |
| New dependencies | None | Houdini, a licence, numpy |
| When notes change | Layout recomputes in the browser | A new export for each notebook |
| Privacy | Notes never leave the page | A real notebook's link structure would have to be exported to another tool |
| Commercial use | No restriction added | Needs a Commercial or Indie licence; other output is stamped and refused |

To earn its place, Houdini would have to look clearly better under the same camera path. The pipeline, [commands](../../universe-benchmark/houdini/README.md) and validation are ready for that test.

## How the look was reached

The [experiment log](../../universe-benchmark/EXPERIMENTS.md) records the techniques tried, what was kept and what regressed. Every light is a stored note and every line a stored link. Suggested links are dashed and accepted links solid. Nothing decorative stands in for data.

## Checks on this branch

Windows 11, disposable PostgreSQL, synthetic fixtures.

| Check | Result |
| --- | --- |
| TypeScript, web build, `npm run verify:fast` | Passed |
| Full `npm test`, with a 60 s timeout instead of the default | **910 of 914 passed.** Three `postgres-backup` tests and one `restore-drill` test fail. The same four fail on the untouched base `6cedd38` on this machine, which has no POSIX file modes or SIGTERM |
| Standard browser suite, production build | 139 passed, 1 skipped (touch only), 2 failed. The 2 are one `lifecycle` test on both viewports that needs a development server; it passed on one |
| Canonical / intelligence browser suites | 6 of 6 / 24 of 24 |
| Pilot Explore / CSP browser suites | 8 of 8 / 1 of 1, run shortly before the last scene edits |
| Houdini Python tests | 70 passed, against a fake Houdini |
| `npm run format:check` | Warns on seven files this branch does not touch |

Browser suites ran on alternative local ports, because 5173 was in use. Specs were copied with only the port changed.

**Not run:** the restore drill on Linux, `test:retrieval`, `test:intelligence:acceptance`, `test:restart`, any physical phone, and anything inside Houdini.

## Known limits

- Deleting or backdating a note that has links can still move part of its group, usually 0.2 to 1% of notes for a deletion. Unlinked notes do not have this effect.
- In Ivory on desktop, links are faint. On a phone-sized screen, dashed and solid are hard to tell apart without zooming.
- At 100K in Night, some distant links fall below visibility.
- A notebook dominated by about 12 very large hubs has a bright white core (3.0% of pixels on desktop, 4.9% on a phone-sized screen).
- A reduced-motion mismatch reported in review was never reproduced; the fix is plausible, not proven.
- "Restore automatic layout" clears moved notes in both orientations.
- A burst of other GPU work inside a single benchmark job would not be detected. Jobs that started or ended with a busy GPU were excluded.

## Owner decisions

- Whether the universe becomes the default. The canonical UI guide bans galaxy imagery and decorative particles, so that change needs owner approval of the wording.
- Whether to install Houdini and run Arm B.

Images and recordings stay outside Git under D013. [SHA256SUMS](SHA256SUMS) identifies the delivered files.
