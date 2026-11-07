# Independent whole-change review — 2026-11-07

A fresh reviewer examined the integrated sources, tests and canonical guidance
against foundation commit `4c7c2df`. One coordinator implemented the slice; no
parallel implementation workers were used. The reviewer ran typecheck separately.

## Findings and disposition

1. **P2: multi-tab draft loss/conflict.** Saving A could delete B's newer local
   draft; editing a recovered draft could reuse A's key and become locked on 409.
   Fixed with per-tab working storage, compare-before-removal of the shared latest
   recovery copy, fresh submission identity for unsubmitted edits, and an explicit
   “Keep as a new thought” action for definite conflicts. Browser regression:
   `saving one tab preserves another tab draft and both can save independently`.
   Conflict recovery also has a separate browser regression.
2. **P2: idle timestamp.** Empty drafts acquired a timestamp before writing began.
   Fixed by timestamping first text entry; submitted payloads retain their time
   and key across retries. Browser regression:
   `timestamps the first writing action rather than an idle page`.
3. Coordinator's keyboard check found focus lost during native-dialog StrictMode
   mounting. Focus now moves after each modal opens, with keyboard/320px coverage.
4. Coordinator's storage-denial checks found successful-save cleanup could throw,
   and denied session storage could mask an available local recovery copy. Fixed
   by treating each storage independently; both failure paths have browser tests.

5. The local database-restart check exposed an unhandled idle-pool error that
   terminated the development API. Runtime pools now handle connection loss with
   a fixed, non-sensitive log message. `restart-red.txt` and `restart.txt` retain
   failure and recovery proof against the real local database.

Expected failures were retained before fixes in `review-red.txt`,
`keyboard-red.txt`, `storage-conflict-red.txt` and `session-storage-red.txt`.
Final passing receipts are `verification.txt` and `browser.txt`. Fixes were
verified by the coordinator with regression tests; no second approval/re-review
is implied.

## Reviewer conclusions

No additional material security/source blocker found: Access verifies signed
identity and required claims; production pins Access mode; writes validate Origin;
SQL is parameterized and owner-scoped; idempotency and audit creation are atomic;
originals have database immutability protection. Pagination precision matches its
serialized cursor. Interpretation/semantic capabilities are clearly scaffolded.
Scope matches the narrowed reliable-text-capture milestone.

## Residual limits

Latest browser recovery copy is not a multi-draft archive: separate open tabs
retain working drafts across reloads, but after closing several unsaved tabs,
only the latest local recovery copy is restored. This is documented in the root
README; save thoughts before closing multiple unsaved tabs. Confirmed captures
remain independent in PostgreSQL.

Live Access/Hyperdrive/edge rate limiting, infrastructure provisioning, physical
mobile devices, backup recovery/retention, deletion/export and full accessibility
are not certified by this review. They remain documented follow-up work. No
merge or deployment was performed. No deferred minor review findings were raised.
