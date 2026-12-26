# Sprint 004 · Memory intelligence recovery

Start from draft PR #78 at 886eded4901f8d2da33317289b5b864f3968f88b. Keep promotion on hold pending two fresh independent holdouts that pass every applicable gate and independent review of the exact final commit. The [engineering report](sprint-004/engineering-report.md) records the baselines, experiments, and evaluation status. Preserve earlier evidence and use only disposable infrastructure and synthetic data for qualification.

# Sprint 003G · Recall intelligence and generalization

Start from PR #77 at `813548470c1380e0f94cf2fb3bd869617e3493a9`. Reproduce
Q06, Q11, Q12, Q20 and Q23, then repair their general source-attribution
failures. Preserve the original Sprint 003 benchmarks, source eligibility,
encryption, recovery and provider budgets. Keep verification local to
synthetic data. [Failure dossiers](sprint-003g/forensics.md)

The independent holdouts use at least 500 new notes and 200 questions each.
The release gates require 99% exact identifier recall, 90% vague and multi-hop
recall, 95% overall answerable recall and 95% full unanswerable abstention.
Require valid and factually supporting citations, no fabricated claims or
unsupported relationships, and no material resource regression. A failed
attempt stays in the evidence record and the next candidate must use a fresh
sealed holdout. [Holdout commitments](sprint-003g/holdout.md) ·
[Verification report](sprint-003g/performance.md)

## Previous delivery

## Sprint 003 · Memory Engine 2.0 and model upgrade

The sprint began from verified main `d96eeb5db5986170bbe26e8f537314e5d99194d1`. [Root STATE](../STATE.md) records the current integrated revision and follow-up. This file retains engineering acceptance and prior deliveries. Develop against disposable PostgreSQL/pgvector and synthetic notes. The personal installation and its stored notes remain outside the sprint.

| Review branch | Acceptance scope |
| --- | --- |
| Model | Verify exact provider model, feature compatibility and dated rates. Keep an explicit rollback configuration, conservative reservations and the UTC monthly budget. |
| 003A | Record frozen before results for the project-responsibility case, renamed entities and distractors. Diagnose ingestion, candidates, filtering and display. |
| 003B | Compare direct and hybrid retrieval using a fixed corpus. Measure per-category hit@5, multi-source coverage and retrieval latency. |
| 003C | Prove bidirectional typed connections from eligible passages and preservation of owner review. Measure judged precision and false positives. |
| 003D | Test cited cross-note answers, changed facts, partial evidence, follow-ups and abstention. Independently score validity and the answer claim. |
| 003E | Verify saved writing, recall source and graph journeys in desktop and mobile browser emulation. Keep Home quiet and Explore state intact. |
| 003F | Dry-run inventory and budget, resume interrupted work, preserve decisions and handle deletion and rollback without touching the personal notebook. |

The [PRD](PRD.md#91-memory-evaluation-contract) holds the thresholds. Record
tested commits, denominators, misses and limitations in [root STATE](../STATE.md), linking detailed receipts.
Owner review is required for live quality evaluation and deployment.

### Sprint 002E · Canonical UI and Markdown portability

## Scope

- Ship 04 Sage & Clay across the notebook. Match the eight approved references in their documented order and reserve visual sign-off for the owner. Use the standing-book symbol, lowercase wordmark, Playfair Display and Inter. Track provisional artwork.
- Open Home ready to write. Keep autosave quiet, Recents compact, and eligible contextual recall beneath the editor. Keep recovery, conflict resolution and edit history intact.
- Give Remember a single search input, inline dated keyword results and evidence-backed answers with follow-up questions. Open exact revisions and restore search context on return.
- Deliver one rotatable Explore Universe with a Chalk canvas, matte nodes, restrained links and a connected-note reader. Use persisted evidence, honest bounded counts, keyboard and touch access, a list alternative and reduced motion. Preserve camera and selection on return.
- Add a portable Markdown folder archive with readable collision-safe filenames, stable identifiers, and working links between eligible exported notes. Preserve JSON, owner isolation and deletion.

## Acceptance and handoff

Use synthetic Riverside notes to exercise writing, recovery, organization, delayed recall, search, passage inspection, graph traversal and export. Capture the requested desktop and mobile states and compare them with the approved references. Record remaining artwork, device and visual checks.

Keep UI and portability separately reviewable. Run focused verification, full verification, applicable browser suites and restore checks against disposable local infrastructure. Follow [D021–D023](DECISIONS.md), [PRD](PRD.md) and the [roadmap](ROADMAP.md). Ranking experiments, large-archive scaling and media ingestion follow in later sprints.

## Independent review remediation

- Use UTC capture dates and immutable note IDs for Markdown paths. Keep current headings and JSON history. Check that replaced text leaves no traces in Markdown output.
- Revalidate first-revision Explore evidence before showing quotations and connections in a reader. Exercise an edit from a separate browser context against the real API.
- Keep mobile graph labels clear of each other and the interface. Verify overview, orbit, cluster focus and reading against a synthetic projection of 100–120 connected nodes with persisted evidence. Recheck both PRs and their combined tree before re-review.
