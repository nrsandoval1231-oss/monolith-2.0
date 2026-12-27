# Journey receipt

git e94bb49db18e33416d2f0b54842c9ff536f1dc32; started 2026-12-27T00:34:29.243Z; 695 s
30/36 steps passed

| viewport | step | result | seconds | failed checks or error |
| --- | --- | --- | --- | --- |
| desktop | 01 open the app, empty state | PASS | 1.6 |  |
| desktop | 02 write thirteen untitled notes | PASS | 104.9 |  |
| desktop | 03 edit a note; first version unchanged | PASS | 18.6 |  |
| desktop | 04 restart API and worker; everything is there | PASS | 1.8 |  |
| desktop | 05 recover drafts after lost network and after reload; offline state | PASS | 13.1 |  |
| desktop | 06 find a note from a description with no shared words; loading state | PASS | 8.5 |  |
| desktop | 07 a question that needs two notes | FAIL | 12.9 | a written answer from notes (not the passage fallback); answer says September; answer says 5–10 MW; cites the March 3 note; cites the edited March 18 note |
| desktop | 08 follow each citation to the supporting passage and version | FAIL | 0.2 | Cannot read properties of undefined (reading 'captureId') |
| desktop | 09 contextual follow-up: and when was that? | FAIL | 15.0 | locator.fill: Timeout 15000ms exceeded. |
| desktop | 10 owner correction; original intact | PASS | 18.2 |  |
| desktop | 11 the answer changes with the correction | PASS | 16.9 |  |
| desktop | K keyboard only: write, ask, open citation, return | PASS | 15.5 |  |
| desktop | U model server unreachable (app pointed at a closed port) | PASS | 2.3 |  |
| desktop | 5R reject a suggested connection, then undo (PRD step 5) | PASS | 35.9 |  |
| desktop | 12 delete a note | PASS | 0.9 |  |
| desktop | 13 gone from search, Remember, Explore, export and derived tables | PASS | 13.5 |  |
| desktop | 14 back up and restore into a separate empty database | PASS | 62.2 |  |
| desktop | 15 survivors intact after restore; deleted stays deleted, stale retry refused | PASS | 1.0 |  |
| phone | 01 open the app, empty state | PASS | 1.7 |  |
| phone | 02 write thirteen untitled notes | PASS | 108.8 |  |
| phone | 03 edit a note; first version unchanged | PASS | 17.6 |  |
| phone | 04 restart API and worker; everything is there | PASS | 2.3 |  |
| phone | 05 recover drafts after lost network and after reload; offline state | PASS | 14.2 |  |
| phone | 06 find a note from a description with no shared words; loading state | PASS | 8.0 |  |
| phone | 07 a question that needs two notes | FAIL | 12.9 | a written answer from notes (not the passage fallback); answer says September; answer says 5–10 MW; cites the March 3 note; cites the edited March 18 note |
| phone | 08 follow each citation to the supporting passage and version | FAIL | 0.5 | Open cited passage 1: highlight is the cited quote; Open cited passage 1: current version of the note; Cannot read properties of undefined (reading 'captureId') |
| phone | 09 contextual follow-up: and when was that? | FAIL | 15.1 | locator.fill: Timeout 15000ms exceeded. |
| phone | 10 owner correction; original intact | PASS | 18.0 |  |
| phone | 11 the answer changes with the correction | PASS | 16.9 |  |
| phone | K keyboard only: write, ask, open citation, return | PASS | 14.8 |  |
| phone | U model server unreachable (app pointed at a closed port) | PASS | 1.8 |  |
| phone | 5R reject a suggested connection, then undo (PRD step 5) | PASS | 36.4 |  |
| phone | 12 delete a note | PASS | 1.0 |  |
| phone | 13 gone from search, Remember, Explore, export and derived tables | PASS | 13.5 |  |
| phone | 14 back up and restore into a separate empty database | PASS | 62.5 |  |
| phone | 15 survivors intact after restore; deleted stays deleted, stale retry refused | PASS | 1.0 |  |

## Answers

- desktop 06: The part to fix a leaking faucet (a 40mm ceramic cartridge) can be obtained from the plumbing place on Mill Lane.
- desktop 07: Historical source: “Utility service slipped.” [2]
Historical source: “Riverside call with Jo. Utility service slipped.” [1]
- desktop 11: The utility service was delayed with no commitment, and temporary power (5–10 MW) was considered for June. The original expected date for utility service was September, but this was corrected to November. Temporary power remains an option despite the delay.
- desktop K: The bike lock combination is 7302.
- desktop U: Third-party statement: “boiler man came.. serial on the unit is VX-4471-QD, warranty runs out next spring apparently” [1]
These sources cannot establish that as your own personal information.
- desktop 5R: The utility service was initially delayed with no commitment, requiring 5–10 MW of temporary power by June. The original expected completion date of September was corrected to November by Jo's update. Temporary power remains an option despite the delayed utility service.
- desktop 13: The utility service was delayed, with a potential need for 5–10 MW of temporary power by June, but no commitment was made.
- phone 06: The part to fix a leaking faucet (a 40mm ceramic cartridge) can be obtained from the plumbing place on Mill Lane.
- phone 07: Historical source: “Riverside call with Jo. Utility service slipped.” [1]
Historical source: “Utility service slipped.” [2]
- phone 11: The utility service was delayed with no commitment, and temporary power (5–10 MW) was considered for June. The original expected date for utility service was September, but this was corrected to November. Temporary power remains an option despite the delay.
- phone K: The bike lock combination is 7302.
- phone U: Historical source: “boiler man came.. serial on the unit is VX-4471-QD, warranty runs out next spring apparently” [1]
- phone 5R: The utility service was initially delayed with no commitment, requiring 5–10 MW of temporary power by June. The original expected completion date of September was corrected to November by Jo's update. Temporary power remains an option despite the delayed utility service.
- phone 13: The utility service was delayed, with a potential need for 5–10 MW of temporary power by June, but no commitment was made.

Page errors: none
