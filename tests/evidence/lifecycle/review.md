# Independent lifecycle review — 2026-11-07

> Historical excerpt. Totals apply to the original run.

One fresh reviewer examined the integrated changes against merged `f5cebd0`,
canonical docs, SQL/storage contracts, API, UI, policy and retained receipts.
Implementation used one coordinator; no parallel implementation agents/services.
The reviewer did not modify files or represent a production/physical-device test.

## Material findings and verified fixes

1. **P2: delayed reads can reintroduce a deleted original.** An old list/detail
   response could arrive after a deletion broadcast and repopulate the UI when
   the source was not yet loaded. Fixed by invalidating all preceding read
   generations, clearing matching selections and safely refreshing active lists
   or unrelated pending details. Tests `deletion invalidates a delayed list read`
   and `deletion invalidates a delayed detail read` hold actual pre-delete HTTP
   responses, delete in a second tab, release those responses and assert no
   deleted text reappears.
2. **P2: unsaved interpretations can disappear on reload/hash navigation.** Added
   unload and hash-change confirmation, preserving the previous route and text
   on cancellation. Dirty state propagates immediately from text input to the
   navigation guard, avoiding an effect-timing gap. Test `unsaved interpretations
   ask before reload and hash navigation` exercises real native unload and
   confirmation dialogs on desktop and mobile emulation.

`review-red.txt` retains the three observed regression failures before fixes.
Final `browser.txt` passes all 28 desktop/mobile checks, including these six
review regressions. Fixes were verified by the coordinator, not a second review
or an implied reviewer approval. No material finding remains unaddressed.

## Additional coordinator verification

A restricted PostgreSQL role check exposed insufficient deployment instructions:
row locking needs an UPDATE column privilege; exports also need read access to
empty scaffold tables. Instructions now grant SELECT as required, INSERT only
where needed, DELETE only on captures and UPDATE **only on capture state**.
`grants-red.txt` retains the real permission failure; the final suite proves the
full lifecycle works under those grants while original updates are denied.

## Reviewer assessment and limits

No additional material backend issue found: owner filters, capture/deletion key
locks, correction row locks, cascades, atomic tombstones/audit, version history,
and bounded repeatable-read export were sound within the supported scope. The
review found no expansion into AI or new infrastructure. No deferred minor
findings were raised.

Production blockers remain explicit: owner access checks,
operator-chosen backup retention and deletion reconciliation after restore,
physical-device/accessibility checks, operator export path above 8 MiB/100,000
records, and a verified future object cleanup consumer before uploads. Active-data
removal is not backup expiration, physical-media erasure or remote revocation of
browser/exported copies. No merge or deployment occurred.
