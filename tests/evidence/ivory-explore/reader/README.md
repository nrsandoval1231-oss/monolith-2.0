# Explore reader and rendering follow-up

> Historical excerpt. Totals apply to the original run.

Implementation `470fa19e555fdc88f9e78882e77036159beab109` on [draft PR 88](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/88). The [earlier verification](../README.md) records integration checks at the previous revisions.

## Reader

Search for **Foxglove review** and choose **Open memory**. The date, title and original sentence appear once. The default view now includes three compact related rows. Choosing a title travels to that memory. Choosing **Suggested** or **Confirmed** reveals the basis and two clickable passages. Opening a different explanation folds the previous one. On a short phone screen the panel scrolls to reveal the active row.

The full source still goes through the revision check. A matching quote and interpretation no longer repeat the entire note. When the user requests another passage of the same note the details reopen. Duplicate titles are resolved once per related set. The reader creates the passage buttons only when needed.

## Rendering

The new sphere shader projects the tangent bounds of the sphere plus its blur footprint. It rejects a sphere outside the view before expanding the drawing quad. It moves depth-of-field coefficients to vertices and skips subpixel grain during low-resolution motion. During slow navigation the scene adapts its pixel budget based on measured frame intervals. Text stays at native resolution. The selection ring uses Sand in Sovereign. Leader lines stop at the projected radius and can use either side of the sphere.

Run the [coverage comparison](../../../explore-coverage.ts) with `node --import tsx tests/explore-coverage.ts` against the local [fixture](../README.md#data-and-reproduction). At each distance it projects the same 544 notes from 180 evenly spaced horizontal angles in a 1280 × 737 canvas. The [estimates](coverage.json) sum the areas of clipped drawing quads including overlaps before fragment rejection, at one pixel per CSS pixel.

| Camera distance | Previous mean area, px² | New mean area, px² | Reduction |
| --- | ---: | ---: | ---: |
| 16.2 | 260,580 | 195,003 | 25.2% |
| 12 | 963,319 | 276,514 | 71.3% |
| 8 | 3,337,683 | 365,891 | 89.0% |

This comparison measures geometry only. It excludes lines, compositing, CPU time and multisampling. A reduction in covered area does not imply an equivalent improvement in frame rate.

## Verification

- TypeScript and all 47 tests selected by `npm run verify:fast` passed. The three workspace builds passed. The lazy Explore scene bundle is 264 kB gzipped and still triggers the Vite size warning.
- The eight pilot browser checks passed, including keyboard and camera restoration, stale evidence on another device, deletion and a lost WebGL context.
- The standalone HTML used the same revision of the Explore component, scene and brand assets with a local read-only snapshot. Its capture set and graph were checked against the disposable notebook. Playwright blocked network access and observed zero outbound requests or page errors during the desktop and mobile flows. The checks included real orbit input, search, travel, source passages, a single expanded explanation, keyboard changes, opening a cited passage, Focus, List and theme switching. Home, Remember, Connections and live AI are outside the offline file.
- Follow-up independent source inspection flagged the pre-validation title, mismatched Open label and same-note passage changes. The updated reader waits for the revision check, uses the visible Open text as the accessible label prefix, and reopens details after selecting another passage in the same note. This is not the designated D006 approval.
- The full integration and restore results in the earlier receipt remain scoped to those runs. No API, database or worker changes in this follow-up. No deployment, merge or access to a private notebook.

The six canonical and eight targeted browser cases passed, for 22 browser cases with the pilot suite. The [dense test](../../../explore-acceptance.ts) also passed on both viewports without captured browser errors. It now opens Foxglove review, checks that its text appears only once, expands note details and a relationship, and switches disclosures by keyboard.

### Navigation results

Same 544 stored notes, 756 grounded pairs and 38 active camera intervals per viewport as the initial receipt. The [first run](first-run.json) predates the last reader refinements. The [final run](performance.json) uses the implementation above. Both use Chromium with SwiftShader.

| View | First mean FPS | Final mean FPS | Final median frame | Final p95 frame | Final canvas readiness |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | 6.26 | 14.43 | 66.6 ms | 183.3 ms | 4,071 ms |
| Emulated phone | 8.14 | 16.64 | 50 ms | 133.3 ms | 3,146 ms |

The earlier desktop results were 5.17 and 10.86 FPS, with mobile at 11.88 and 19.32 FPS. Host contention and software rendering limit comparison. These results do not establish a consistent speedup or meet the 60 FPS target. Reference GPU and physical touch verification remain open.

The [manifest](SHA256SUMS) identifies the offline file, recording, screenshots and measurement files delivered privately. The recording captures normal-speed camera motion, navigation to Foxglove, a relationship explanation and a related note. No artificial intermediate frames were added. New media stays outside Git per D013.
