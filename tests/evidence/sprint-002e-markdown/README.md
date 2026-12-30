# Sprint 002E · Markdown portability

> Historical excerpt. Totals apply to the original run.

Implementation `bfc997aaaba5cbc3edfeb3b51768664796809e06` on `ab399e2ae5bd9e2fa7e2e26060fea6529ccb7ef2`. The Markdown branch and canonical UI branch are independently based on main.

The [filename remediation verification](filename-remediation.md) records the current date-and-ID naming contract and the superseded-text regression. This receipt describes the initial implementation.

**Export Markdown** in All notes downloads a ZIP with a `Monolith` folder, a Markdown index and one file per current saved text note. The filename uses a readable part of the immutable first line and a full note ID. A current title override changes the heading and link text while preserving the path. Current owner-authored text is stored verbatim in a literal block. The structured JSON export carries exact originals, revision and correction history, and lifecycle and review metadata. [Data lifecycle](../../../docs/DATA_LIFECYCLE.md#portable-markdown-export)

## Replay

- Reviewed all eight approved Sage & Clay references before changing the secondary export controls. Opened both export formats from All notes on desktop Chromium and Pixel 7 emulation. Verified that a 413 or an incomplete ZIP directory cannot initiate a download. [Browser tests](../../browser/markdown-export.spec.ts)
- Generated a fixture archive with Unicode-normalization and case collisions and titles containing Markdown markup. Unpacked it, renamed the parent folder and followed every generated index and relationship path on disk. Verified exact indentation, CRLF, trailing whitespace, embedded markup and fence characters. Checked deterministic output and the uncompressed byte limit.
- Replayed Riverside with the fixture processor. The archive linked both endpoints for current evidence, carried an explicit title override, suppressed rejected links across reprocessing, showed revision text while keeping the stable filename, restored eligible links after Undo and removed a deleted endpoint and its links. A second owner could only export their own sources. Structured JSON retained original and revised texts and rejection history.
- Verified that a concurrent capture after the read snapshot is omitted until the next export. Missing current revision data returned a storage error without an attachment. Anonymous and rate-limited requests also returned no attachment. [API and archive tests](../../markdown-export.test.ts)

## Verification

All runs use disposable loopback PostgreSQL and synthetic data. The browser suite uses disabled processing. The Riverside API test uses the deterministic local fixture processor.

| Command or suite | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm run verify:fast -- --db` | Typecheck and 146 tests across 23 files passed |
| `npm test -- tests/markdown-export.test.ts tests/graph.test.ts` | 11 passed in the isolated rerun |
| `npm run verify` | Typecheck, 422 tests across 61 files, web build passed |
| Playwright capture, lifecycle and Markdown export | 38 passed across desktop and mobile |
| Playwright Markdown export on final implementation | 4 passed across desktop and mobile |
| `npm run test:restore-drill` | 40/40 checks passed |
| Python `zipfile` reader | Verified archive CRCs, a Unicode path and both exported Markdown files |

The expanded browser run preceded the final ZIP directory and missing-revision guards. The final browser run repeated the export-specific tests on the implementation commit. Both runs used local Vite and API ports `5473` and `8987` to let independent UI work use the standard ports. Only hard-coded test fixture Origin values were adapted in the ignored copies. The checked-in tests use the standard ports. Reproduce the expanded selection with `npm run test:browser -- tests/browser/capture.spec.ts tests/browser/lifecycle.spec.ts tests/browser/markdown-export.spec.ts`.

The first full run reported one 5-second timeout in the existing graph projection test while the affected browser suite was running. The targeted check and full verification rerun passed at the same timeout. OS-specific archive readers remain outside this receipt.
