# Sprint 002D · Contextual recall

## Scope

- Evaluate acknowledged owner-authored revisions after a configurable writing pause. Start at 1.5 seconds. Coalesce rapid input and ignore trivial edits. Cancel late results when the editing context changes.
- Use current 002C links and exact supporting passages. Display up to three relevant, distinct notes beneath the editor with their title, date, excerpt and grounded explanation. Stay silent on weak evidence or disabled processing.
- Open both passages within the writing context. Preserve the draft, caret, focus and scroll. Offer scoped dismissal and Undo alongside the existing relationship confirmation, rejection and undo decisions.
- Preserve same-owner, revision, correction and deletion boundaries. Keep capture and keyword search independent of processing. Use existing PostgreSQL and worker publications.
- Keep an unchanged, eligible writing context available for delayed processing with bounded adaptive reads. Stop on completion, terminal failure, focus loss or invalidation. Keep expired contexts silent.

## Acceptance and handoff

Replay synthetic Riverside writing sessions on desktop and mobile, including quiet intervals, rapid typing, topic changes, late responses, feedback, deletion and disabled processing. Record useful and missed opportunities, inappropriate interruptions and observed display latency against explicit fixture labels. Retain screenshots and the full verification record.

Exercise publication delays of 5, 15 and 30 seconds without additional typing. Verify terminal failure, deletion, rejection, stale responses and the per-context request budget. Report writing pause and processing-dependent latency separately.

Use disposable local infrastructure and submit a dedicated PR for independent review. Follow [D021 and D022](DECISIONS.md), [PRD §8](PRD.md#8-intelligence-contract) and the [roadmap](ROADMAP.md). Portable export continues in 002E, ranking evaluation in 003 and Universe work in 004.
