# Explore placement and Connections

[Draft PR 90](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/90) builds on `3a8433c`. The engineering candidate is `ea323cc53650357b3af613180e91cf70196b3eb4`. The [Connections guide](../../../docs/CONNECTIONS.md) describes privacy, provider limits and supported exports.

## What changed

The owner's latest direction replaces the always-visible labels in the approved reference. The default 3D view has no note, cluster or focal labels. A mouse hover shows one title. A touch tap or click opens the existing preview. The list retains names and cluster controls.

Drag a sphere in either orientation to move its center at its current camera depth. Its existing segments move with it. No relationship mutation is sent. Dragging empty space rotates. Shift-drag pans. A second touch cancels placement for a pinch. Escape cancels a drag. The first placement pauses ambient rotation. A new restore button clears manual positions. Coordinates, note IDs and the overview camera are local to this owner and browser. Clearing site storage clears the arrangement.

The preview uses an export of the synthetic fixture, with 544 notes and 756 relationships. Desktop moved Bridge power to the upper right. Touch emulation moved Obelisk. The camera stayed still during each drag. Reloading and opening the moved sphere returned the same note. The video records mouse interaction in Chromium with software WebGL. It shows the actual 3D scene. The opening loading interval was trimmed. D013 keeps binaries outside Git. The manifest identifies the files delivered for owner review.

## Review

D006 independent source review at `ea323cc` accepted the implementation after requesting stale-note revalidation, handling unconfirmed remote revocation and guarding unsaved conversation edits. The corrections also bind direct sends to the active connection and refresh the editor for each new answer. This is an engineering review only.

No private notebook, live model requests, provider credentials, real chat archives, Windows account, physical touchscreen or target GPU were used. Sign-in, DPAPI and actual provider availability still need Windows validation with separate permission. The sample preview has no account sign-in. Chat links open real sites, and sample imports last only for the open tab. No deployment or merge.

## Executed checks

- Installed from the lockfile with `npm ci`. Final `npm run verify:fast` passed TypeScript, whitespace and 97 focused checks.
- Stopped the first `npm run verify` attempt after widespread database timeouts while recording and running browsers. The fresh PostgreSQL 17 run passed 860 of 861 tests. The dense rejected-pair undo test reached its 30-second limit. Immediately afterwards, `npm test -- tests/note-relationships.test.ts` passed all nine checks in 18.70 seconds with unchanged timeouts. This was not an uninterrupted green full run. The final handoff and hash-navigation edits have separate TypeScript and browser coverage.
- `npm run test:restore-drill` passed all 39 synthetic backup, deletion and restore checks.
- `npm run test:browser` passed 10 Explore and UI checks, 18 capture checks and four GitHub Sources checks. `npm run test:browser:canonical` passed six. The contract-limit renderer selection from `npm run test:browser:pilot` passed two. Those suites were targeted during implementation. The final Connections and route run passed all 14 checks on desktop and mobile. It included a simulated personal plan, stale notes, denied clipboard, chat selection, saving through the actual capture API, retry identity and draft protection. Earlier runs exposed a missing timestamp in a test fixture and a Vite reload during source edits. The final run used a corrected fixture and stable server.
- `node --import tsx tests/explore-acceptance.ts` passed both viewports through the local development API. It checked the stored edge statuses, pan, rotation, touch zoom, search, previews, related travel, dark mode, reader, evidence, filters, List, Focus, Connections, Remember and Home. The local preview file passed separate mouse and touch placement, reload, reset, message preview and sample import checks.
- `npm run build -w @monolith/web` passed separately. Vite reported the lazy Explore scene above its chunk warning threshold at 975.04 kB minified and 264.06 kB gzip. The lazy Connections panel is 13.58 kB minified and 5.40 kB gzip.

## Rotation measurements

Each measurement uses 38 changing camera samples per viewport in Chromium 158 with SwiftShader software WebGL. These measurements do not establish performance on the owner's graphics hardware. The desktop software-rendered view visibly stutters. Navigation remains available through the accessible list. The first run shared CPU with database tests. The repeat used the same gesture and frame sampler from `tests/explore-acceptance.ts` without those tests.

| Run | Viewport | Ready, seconds | Mean FPS | Median frame, ms | p95 frame, ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Development, shared CPU | 1280 × 800 | 4.05 | 6.85 | 100.0 | 500.0 |
| Development, shared CPU | 390 × 844 | 3.10 | 22.14 | 33.4 | 150.0 |
| Development, isolated | 1280 × 800 | 7.23 | 8.17 | 99.9 | 416.7 |
| Development, isolated | 390 × 844 | 3.45 | 23.75 | 33.4 | 83.4 |
| Local production build, isolated | 1280 × 800 | 3.28 | 11.75 | 66.6 | 316.6 |
| Local production build, isolated | 390 × 844 | 1.77 | 35.62 | 16.7 | 66.7 |

See [full acceptance measurements](performance.json), [isolated development measurements](isolated.json), [local build measurements](built.json) and [artifact hashes](SHA256SUMS).
