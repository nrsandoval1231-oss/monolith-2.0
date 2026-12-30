# Sprint 002E · Markdown filename remediation

> Historical excerpt. Totals apply to the original run.

Implementation `80d36e76e3e9aed6f13453dcd1881c89f48b1f2f` updates [PR #66](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/66).

The original renderer derived ZIP paths from each note's immutable first line. Editing a note changed its body but could still expose superseded text in the filename and in links targeting it. The Markdown projection now reads original text only for notes whose current revision is the original. Each note path uses `YYYY-MM-DD-<note-id>.md` with the immutable UTC capture date and full note ID. Current titles remain in headings and link labels. The structured JSON export preserves originals and history.

## Regression

On the prior implementation, the new database/API replay failed at the filename check because the ZIP path included a synthetic superseded marker. On the updated implementation, it checks all ZIP paths and documents immediately after revision and again after the real local fixture worker publishes a grounded Riverside connection. It verifies stable paths, an index link, a connected-note link, the current body and both preserved JSON revisions. Additional coverage proves same-date IDs stay distinct, the path date uses UTC and relative links survive moving the folder.

The desktop and mobile browser replay downloads Markdown after revising a synthetic note, checks the dated filename and every archive member for the superseded text, then downloads JSON and verifies both versions. Existing lifecycle and response-integrity tests exercise JSON download, deletion and incomplete responses.

## Verification

| Command or suite | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm test -- tests/markdown-export.test.ts -t 'superseded original'` against the prior implementation | Expected filename assertion failure |
| `npm test -- tests/markdown-export.test.ts tests/export.test.ts` | 13 passed |
| `npm run verify:fast -- --db` | Typecheck and 147 tests across 23 files passed |
| `npm run verify` | Typecheck, 423 tests across 61 files, web build passed |
| Playwright Markdown and JSON export/lifecycle selection | 8 passed across desktop and mobile |
| `npm run test:restore-drill` | 40/40 checks passed |

The browser tests used a local Playwright base URL on port 5473, with API port 8987. The default-port equivalent is `npm run test:browser -- tests/browser/markdown-export.spec.ts tests/browser/lifecycle.spec.ts --grep 'Markdown|capture, correct, inspect history|failed export'`. All checks used disposable PostgreSQL, synthetic notes and local fixture processing or disabled processing. Physical-device archive readers remain unverified.
