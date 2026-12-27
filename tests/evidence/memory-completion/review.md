# Independent review receipt

Commit `e94bb49db18e33416d2f0b54842c9ff536f1dc32`. The reviewer was a separate agent that wrote none of the code.

**Verdict:** fit to merge from a code point of view, on condition that the full suite, backup, restore and journey pass on this commit. **It is not an accuracy approval:** the sealed evaluation failed (144 of 200).

- **Blockers:** none. **Open should-fixes:** none.
- **Rounds after the sealed evaluation:** five. The first found six rules that turned a question's own numbers and names into facts; they were removed or narrowed.
- **Checked:** types, 213 wording, claim and answer tests, all labelled claim sets, and 391 of the reviewer's own probes. An earlier round on `40a6051` ran 955 tests.

## Accepted limits

- The model check is weak, so a wrong claim that passes the written rules will usually reach the owner.
- Known ways a wrong claim can pass: the right figure with the wrong meaning, a duration put on another item, a plan told as done, roles swapped between people, a figure added again in a later step of a sum, and a percentage applied to another item when its price has no currency sign.
- Correct answers are still withheld at times, mainly unusual wording and sums without a currency sign.
- Labelled claims, with the model check: 24 of 403 correct ones lost and 3 of 65 wrong ones released on the original sets; 12 of 201 and 10 of 23 on claims from the exposed holdout.
- The limits in [the architecture](../../../docs/ARCHITECTURE.md#note-answers).

## Before use with real notes

Apply migrations 020 to 023, rerun `notebook-grants.sql` and `processing-grants.sql`, and reprocess old notes so that earlier links are replaced. Each of these, and any deployment, needs the owner's go-ahead.
