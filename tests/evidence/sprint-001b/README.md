# Sprint 001B verification

PR #57 continues from `d97f13f`, stacked on PR #56. The reported failure was reproduced in desktop Chromium with `navigator.locks` disabled. Three tabs recovered and edited the same draft during a write outage. After they closed, the first editor's text was absent from recovery. The Web Locks control passed on the same baseline.

Recovery can take over a slot only after obtaining its Web Lock and confirming the stored ownership marker. Otherwise, it saves a copy to a new slot and leaves the source entry available. An existing pending operation is copied unchanged. The original submission key stays the same even when recovery precedes the first save. A confirmed deletion clears entries that match either the note or the shared submission key.

| Regression | Evidence |
| --- | --- |
| Concurrent recovery without Web Locks | Three editors kept separate text through closure and reload. On reconnection, the shared pending request created exactly one note. The competing edit surfaced as a revision conflict and saved to the same note after review. |
| Confirmed deletion of recovery copies | A third recovery copy still knew only the original submission key when the note was deleted. The deletion event cleared its editor and local candidates. Replaying its create returned 410. |
| Web Locks control | Both peers were refused while the first editor held the slot. After closure, exactly one peer could recover it. The recovered text survived another close and reload, then saved using the original request. |
| Mixed browser capabilities | A tab with Web Locks recovered an unsent draft written by a lockless tab. Both edits had distinct local entries before any create was sent. Their different create payloads shared a submission key. The second surfaced a conflict and the server stored one note. |

The outage tests abort write requests and allow app and status reads so the browser can reload. The browser suites use desktop Chromium and Pixel 7 emulation, and the no-lock cases remove the capability before app code loads.

## Verification

| Command | Result |
| --- | --- |
| `npm ci` | Completed |
| `npm run verify` | 367 tests in 52 files, TypeScript and local builds passed |
| `npm run test:browser` | 84 passed, including all six cross-tab cases across desktop and mobile |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:intelligence` | 10 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed with the WebGL renderer |
| `npm run test:restore-drill` | 34 of 34 checks passed |

The first full browser run passed 82 of 84 cases and exposed a request-order assumption in the mixed-capability test. The final test holds the second create until the first is acknowledged. The full browser rerun passed, with the application code unchanged.

## Limits

Recovery without exclusive ownership can leave more than one local entry for a note. Conflicting edits require owner review. Local storage denial still requires the editor to stay open until its text is acknowledged. Physical-device and screen-reader checks remain separate, and independent review of the updated head remains open.
