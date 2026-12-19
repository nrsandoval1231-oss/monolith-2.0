# Sprint 001 verification

The implementation is stacked on PR #56 at `ad790d5a3f1f80599890024547577b534f5896af`. Tests use disposable PostgreSQL 17 with pgvector, synthetic notes and local-only configuration. The browser notebook suite runs with AI disabled. The existing semantic and Explore checks use the deterministic fixture adapter.

| Check | Evidence |
| --- | --- |
| Dependency install | `npm ci` |
| TypeScript, database/API tests and local builds | `npm run verify` · 363 tests passed |
| Desktop and mobile browser journeys | `npm run test:browser` · 62 passed |
| 3D Explore, reduced motion, accessible list and loss of WebGL context | `npm run test:browser:canonical` · 4 passed |
| Source recall, interpretation correction and review carry-forward | `npm run test:browser:intelligence` · 10 passed |
| Focused Explore handoff, deletion and bounded renderer | `npm run test:browser:pilot` · 4 passed |
| Built-app security headers and browser journey | `npm run test:browser:csp` · 1 passed with the WebGL scene |
| Populated backup and restore | `npm run test:restore-drill` · 34 checks passed |

The Riverside story was exercised through the editor and API. Three untitled notes survived reopening. Editing August to September kept one note with its original March capture date. “Riverside” found both project notes with the latest text, and excluded the neighborhood garden note. Searching “August” stopped matching the edited note. Its former text remained in history until deletion. The structured export included the revision and omitted its write operation ID.

The interrupted-save case held the first response while the owner continued typing. It then dropped that response after a real database commit. Reload recovered the newer draft, replayed the same creation and advanced the same note to a new revision. Other tests closed independent tabs during an outage, raced two edits, resolved a conflict, deleted an offline draft's note, and delivered an obsolete keyword response after a newer edit. A delayed processor lease could not publish evidence for the superseded text.

The restore drill kept the surviving note's original and revision, excluded the later-deleted note and its revision, and verified tombstones rejected stale retries. Chromium used desktop and mobile viewport/input emulation. Physical-device behavior, screen-reader interaction and owner visual review remain outstanding.

## Screenshots

- Desktop [Home after draft recovery](desktop-home.png) and [note history](desktop-history.png)
- Mobile [Home after draft recovery](mobile-home.png) and [note history](mobile-history.png)

## Follow-on

Sprint 002 should verify automatic project collections, conservative identity handling, editable suggestions, related passages and readable Markdown. Sprint 003 should verify the full Riverside answers, including the uncommitted 5–10 MW proposal and the absence of a current service month after the March 18 note is deleted. Existing fixture tests continue to check source-backed recall, review, relationship rejection and deletion.
