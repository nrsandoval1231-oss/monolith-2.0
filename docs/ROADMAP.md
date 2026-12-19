# Monolith delivery roadmap

[PRD §§8–11](PRD.md) owns requirements and targets. [SPRINT](SPRINT.md) owns active work. This plan leaves 002B unchanged. [Research options](MEMORY_RESEARCH.md) require comparative evidence before adoption.

## Delivery sequence

| Sprint | Deliverable and exit evidence |
| --- | --- |
| 001 and 002A | Preserve autosave, recovery, revisions, keyword retrieval, independent review and full verification. Fast checks supplement the full suite. |
| 002B | Revision-scoped titles, tags and collections. Demonstrate consent, owner overrides, concurrent edits and stale-result exclusion on Riverside. No new harness or research obligations. |
| 002C | Resolve entities conservatively. Link two Riverside notes, keep the unrelated Jo separate, prove both passages, rejection, undo and invalidation. |
| 002D | Dismissible contextual recall. Replay pauses, topic changes, weak evidence and stale responses. Preserve cursor and focus. |
| 002E | Portable Markdown and existing JSON. Open relative links after moving the export. Verify readable filenames and stable references. |
| 003A | Freeze synthetic fixtures, labels and direct passage, keyword and current hybrid baselines before tuning. Record misses by stage. |
| 003B | Compare independent retrieval channels, rank fusion, bounded graph expansion and optional reranking. Retain measured improvements. |
| 003C | Test original, current and as-of questions, contradictions, tentative dates and invalidated claims. |
| 003D | Answer vague questions and follow-ups with exact citations. Verify PRD §6 including missing evidence and honest abstention. |
| 004 | D021 Home, Remember and unified Universe. Demonstrate five-year navigation, preview, reading panel, return, equivalent list, reduced motion and performance. Obtain artwork and visual review. |
| 005 · gated | After separate authorization, verify hosted alpha, provider terms, owner controls, physical phone, screen reader, backup and populated restore. Follow [pilot readiness](MONOLITH_PRIVATE_PILOT_READINESS.md) and obtain explicit approval before 100 private captures. |
| 006 · gated | Evaluate voice, photo and file capture individually with consent, provenance, retention, export, deletion and cost criteria. |

## Evaluation protocol

Keep the existing [nine-note regression suite](RETRIEVAL_EVALUATION.md). Build synthetic tiers incrementally. These are planned workloads.

| Notes | Workload |
| ---: | --- |
| 25 | Riverside revisions, changed deadlines, same-name decoys, rejected links |
| 250 | Personal topics, vague clues, typos, writing pauses and appropriate silence |
| 1,000 | Professional archive, similar projects, unit changes, attribution and conflicting evidence |
| 10,000 | Five-year chronology, long gaps, analogies, multi-hop questions and interactive rendering |
| 100,000 | Stress only. Measure storage, indexing, retrieval, projection limits and rendering separately. |

Freeze fixture seeds, snapshots, available-at times, expected passages, permissible alternatives, forbidden evidence and answerable status. Split by project and chronology to avoid leakage. Replay each event using only what was available then. Include disabled processing, missing evidence, deletion, owner isolation, retries and ambiguous names. Keep held-out labels out of tuning. Never publish pilot content.

- Measure hit@5 as answerable queries with a relevant note among five divided by all answerable queries per category. Count abstentions as misses there. Report all-required-source coverage separately for multi-source questions. Score correct abstention on unanswerable questions and distinguish outages.
- Blind reviewers to method. Link precision is supported useful pairs divided by judged pairs. Suggestion usefulness is useful items divided by judged displayed items. Sample across topics and age, include ignored items for explicit assessment and report unjudged counts. Label opportunities before replay. Report opportunities served usefully divided by all eligible opportunities, missed opportunities, interruptions per 100 pauses and false displays on silence cases. No displays means undefined precision.
- Verify each citation against the owner, revision, exact passage and supported claim. Count uncited claims independently. Test invalidation across search, answers, graph, exports and restored data.
- Record commit, model or fixture version, hardware, dataset, sample counts, uncertainty, cold/warm p50 and p95, frame times, processing cost and end-to-end latency including any authorized inference. Measure retrieval from request to candidate return and display from pause to paint.
- Compare on identical held-out inputs and budgets. Add one change at a time. Track candidate misses, ranking losses, unsupported answers and timing failures separately. Retain the simpler approach when the benefit is inconclusive. Report failures and skipped cases alongside [PRD targets](PRD.md#91-memory-evaluation-contract).

## Operating boundary

Local development uses disposable PostgreSQL with pgvector, existing worker leases and disabled or deterministic fixture processing. Local hosting alone does not keep inference local. No live calls, private imports, infrastructure changes or spend under this plan. Keep code in GitHub. Later, under [D016–D019](DECISIONS.md), Cloudflare serves web/API/Access, Neon stores data and the VPS runs only Monolith processing and backups alongside existing services after resource checks. Do not enable competing schedulers.
