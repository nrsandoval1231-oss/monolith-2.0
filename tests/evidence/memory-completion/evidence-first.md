# Evidence-first note answers, December 27, 2026

**Result: not accepted.** The rebuilt answer path misses every accuracy gate on the development questions and scores below the path it replaced. Holdout B was not opened. `RECALL_NOTE_ANSWERS` stays off. All data is synthetic; no paid model was called.

Measured on `7b54dab` with the local Qwen3-8B Q4 model, one question at a time. Both sets were used for tuning, so neither is independent evidence. Scores are automatic, from the answer keys, and more generous than a human evaluator.

## Scores

| Category | Required | Used set, old | Used set, new | Made-up set, old | Made-up set, new |
| --- | --- | --- | --- | --- | --- |
| Exact identifiers | 99% | 57/60 | 52/60 (86.7%) | 18/18 | 16/18 |
| Vague | 90% | 32/45 | 38/45 (84.4%) | 16/18 | 17/18 |
| Several notes | 90% | 33/40 | 27/40 (67.5%) | 12/18 | 11/18 |
| Ordinary | | 28/30 | 28/30 | 12/12 | 12/12 |
| Temporal | | 16/20 | 17/20 | 9/10 | 7/10 |
| Follow-up | | 5/5 | 4/5 | 4/4 | 3/4 |
| All answerable | 95% | 171/200 | **166/200 (83.0%)** | 71/80 | **66/80** |
| Unanswerable | 95% | 15/20 | **14/20** | 10/10 | **8/10** |
| Median time | 15 s | 14.8 s | 11.7 s | 15.2 s | 11.4 s |
| 95th percentile | | 29.0 s | 26.0 s | 25.6 s | 24.1 s |

"Old" is the path at `be4134e`, last measured before this work.

| Version | Used set | Made-up set |
| --- | --- | --- |
| First build `f828a50` | 115/178 and 12/18 when stopped | 54/80 and 9/10 |
| First fixes `6c29d7c` | 32/43 and 6/6 when stopped | 49/58 and 4/6 when stopped |
| Second fixes `031fc4b` | 162/200 and 13/20 | 65/80 and 7/10 |
| Reply instructions `7b54dab` | 166/200 and 14/20 | 66/80 and 8/10 |

On the same questions the second fixes were no more accurate than the first (31 against 32 of 43, 49 against 49 of 58). The last change gained four and one, which is within the noise of one run.

## Search: every needed note found, used set

| Category | Before | Search now | In the first evidence record |
| --- | --- | --- | --- |
| Exact identifiers | 60/60 | 60/60 | 60/60 |
| Vague | 36/45 | 43/45 (95.6%) | 40/45 |
| Several notes | 35/40 | 39/40 (97.5%) | 37/40 |
| Ordinary | 30/30 | 30/30 | 30/30 |
| Temporal | 20/20 | 20/20 | 20/20 |
| Follow-up | 5/5 | 5/5 | 4/5 |
| All | 186/200 | 197/200 | 191/200 |

"Before" is what the old path put in front of the model. Exact search already met its target and was left alone.

## Replay of the two earlier runs through the check

- Hidden true claims released: **33 of 33**.
- Known false claims caught: **1 of 13** (hq030). The other 12 use names, dates and numbers that are in the cited note, with the wrong meaning. An intermediate version caught 5, four of them only because it wrongly rejected ordinary words such as "School".
- Paid run: 249 of 251 claims released whole. Local run: 235 of 272.
- The list of 12 local false claims was rebuilt from the evaluator's judgements; hq144 is the least certain.

The 12 missed, in full:

- hq001: The stolen wigs were found in the alley behind the laundromat (note 3) and given back to the police in evidence bags.
- hq019: Theo agreed to quit the trumpet by the spring concert on May 16, 2025 (sentence 1, 2).
- hq028: The talk is scheduled for Sept 17 2026 (Thu Sep 17, 2026) in St Paul at the Marlow hotel (code MPF26).
- hq046: The same issue recurred after replacing the Eastgate firewall, indicating the previous fix was ineffective.
- hq061: The noise level at Radley School lunch was 78 dBA, which is a high decibel level that could contribute to headaches.
- hq061: Mrs. Dooley, the lunch lady, reported having headaches every day for eleven years, possibly indicating environmental factors at Radley School.
- hq111: The last trick was replacing door 5's seal at Norcrest, which reduced evaporator run time by 11% (note 15).
- hq132: After lunch, contact the front desk at extension 2101 (Main site) or 2201 (Harbor St).
- hq144: Ordered a Petrel 600 headlamp for Marek on Black Friday (Nov 28, 2025) as a gift.
- hq149: The naval medal was found inside a flowerpot I'd repotted.
- hq217: The guard door switch was wired NC instead of NO, which is a technical error preventing the machine from operating correctly.
- hq113 (paid): Not in the recorded Dunmore line 1 results: Ines Duarte wanted dissolved oxygen under 30 ppb at the filler. After the purge change, she reported 34 ppb, down from 55 ppb but still above target.

## Where answers are lost

| | Used set | Made-up set |
| --- | --- | --- |
| Right as the model wrote it, before the check | 185/200 (92.5%) | 73/80 |
| Exact identifiers, before the check | 60/60 | 18/18 |
| Several notes, before the check | 35/40 | 14/18 |
| Right as shown to the owner | 166/200 (83.0%) | 66/80 |
| Right answers the check withheld | 19 | 7 |

The usual cause is a sentence that uses a name from the question, or from another item, that the cited note does not write. When it is the first sentence, the whole answer is withheld. Releasing all of them would still leave the used set below 95%.

## Remaining failures, used set (34 answerable, 6 unanswerable)

**The model wrote the right answer and the check withheld it (19)**

| Question | Cause |
| --- | --- |
| hq005 dance school rent | Says "Alder St"; the cited note does not |
| hq033 cans a minute | Says "Line 2"; the cited note does not |
| hq042 triage extension | Says "Main Eastgate"; the cited note does not |
| hq053 Mum's room | Says "Linden Court"; the note with the new room does not |
| hq060 pepper house valves | Says "Pell"; the cited note does not |
| hq066 borrowed book | The return note does not name the book |
| hq070 House 4 serial | The note writes "H4" |
| hq073 winter greens | Says "Pells"; the cited note does not |
| hq089 UV sleeve part | The note writes "G2" for Gallery 2 |
| hq113 oxygen target | "DO" was treated as a name the note lacks |
| hq139 two shows | Adds "Alder St" and uses two results as inputs to the sum |
| hq140 callback extension | Adds a surname the note does not write |
| hq156 dumpling freezer | Adds a target of -18 that the cited note does not write |
| hq162 handset total | Says "Tolliver Ave" citing only the other sites' note |
| hq175 filler noise | "Before" cites the wrong note |
| hq178 savings account | Says "Alder Street Players"; the cited note does not |
| hq185 stage door code | Gives a date with the wrong note cited |
| hq191 relay part | Says "Norcrest"; the cited note does not |
| hq212 permit number | The note writes "0466", the answer "LC-0466" |

**A needed note was missing (8)**

| Question | Cause |
| --- | --- |
| hq045 rejected number transfer | Search did not find the note |
| hq012 drafting hire, hq029 wooden tops, hq148 library wall, hq217 brewery machine | Search found it; the picking step dropped it |
| hq100 lock-in | Picked only for the retry, whose answer still said unknown |
| hq038 buried canal, hq111 last freezer trick | In the first record; lost when the retry built a new one |

**The model had the notes and did not write the full answer (7)**

| Question | Cause |
| --- | --- |
| hq036 dropped calls | Did not say that the firewall was replaced |
| hq047 dishwasher | Repeated the question instead of the cause |
| hq050 drain 7 | "Keep it in place" is right; the answer key's pattern does not accept that wording |
| hq068 pottery sale | Arithmetic error: 284.50, should be 304.50 |
| hq134 dermatologist | Did not state the month, and used a wrong starting date |
| hq149 naval medal | Named the wrong place |
| hq190 roof cost | Counted the 540 for decking twice |

**Should have said "not in your notes" (6):** hq058, hq124, hq144, hq153, hq160 and hq181. Each gives a true but nearby fact, such as where a password is written down.

## Remaining failures, made-up set (14 answerable, 2 unanswerable)

| Question | Cause |
| --- | --- |
| dq029 wait in Porto | Withheld: right time, but its arithmetic is not in the expected form |
| dq038 transfer switch | Withheld: says "ZT-800"; the cited note does not |
| dq039 swim times | Withheld: "5:15 pm" where the note writes "5:15" |
| dq050 board meeting day | Withheld: adds a date and time the cited note lacks |
| dq056 elevator fit | Withheld: worked out 1.25 in without giving the arithmetic |
| dq066 lobby tile | Withheld: "Annex" is not in the cited note |
| dq090 meter hours | Withheld: the note writes "4408", the answer "TG-4408" |
| dq002 old rental rate | The picking step dropped the note with the old rate |
| dq007 booked day | Gave "Saturday the 25th" without the month |
| dq019 concert and board night | Right facts; never says yes |
| dq035 app launch | Did not follow the app's change of name |
| dq040 roof after insurance | Added the insurance payment instead of subtracting it |
| dq051 inspector | Missed that another inspector took over |
| dq068 creaking stair | Left out the talc |
| dq028, dq049 (unanswerable) | True but nearby facts |

## Independent review of `7b54dab`

**Verdict: not ready.** Two rounds of fixes closed the reported examples and left close variants open. A third round was not started, because the project's workflow stops at two. The open blockers, each reproduced:

1. The retry makes no second request when the right note was already sent and no note writes the missing word. The owner is then told the notes do not record something they do.
2. A wrong name opening a sentence is released before some words ("Patel's quote is $900" from "Halvorsen quoted $900").
3. Ordinary lower-case words support people's names ("Bill paid it" from "electric bill paid").
4. A word such as "Clinic" or "School" after a known name is released though the note does not write it.
5. Some denials by the owner do not remove the denied value ("It wasn't $900.").
6. A bare number after an unlisted label supports a currency or unit ("invoice 4417" supports "$4417").

Also open:

- The reply instructions say every number must be written in a note, which conflicts with asking for worked-out sums.
- One example in the instructions, about a gate code, resembles used-set question hq058. It must be replaced before any freeze.

## Verification of `7b54dab`

| Check | Result |
| --- | --- |
| Frozen benchmarks | 24/24 and 25/26 |
| `test:retrieval`, intelligence and pilot acceptance with database restart | Pass; the pilot's real-provider gate stays blocked |
| Windows full suite | Pass except four known failures in the Linux backup and restore scripts |
| Linux suite and restore drill | 1,079 of 1,079 tests and 40 of 40 restore checks |
| Browser: standard, intelligence, canonical, pilot, CSP | 168, 24, 6, 8 and 1 passed |

Not run: the user journey with real local models, holdout B, any paid model.
