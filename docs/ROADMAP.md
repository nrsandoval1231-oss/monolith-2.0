# Monolith delivery roadmap

[PRD §§8–11](PRD.md) owns requirements and targets. [SPRINT](SPRINT.md) owns active work. [D023](DECISIONS.md) moves interface delivery to 002E without changing active 002D work. [Research options](MEMORY_RESEARCH.md) require comparative evidence before adoption.

## Delivery sequence

| Sprint | Deliverable and exit evidence |
| --- | --- |
| 001 and 002A | Preserve autosave, recovery, revisions, keyword retrieval, independent review and full verification. Fast checks supplement the full suite. |
| 002B | Revision-scoped titles, tags and collections. Demonstrate consent, owner overrides, concurrent edits and stale-result exclusion on Riverside. No new harness or research obligations. |
| 002C | Resolve entities conservatively. Link two Riverside notes, keep the unrelated Jo separate, prove both passages, rejection, undo and invalidation. |
| 002D | Dismissible contextual recall. Replay pauses, topic changes, weak evidence and stale responses. Preserve cursor and focus. |
| [002E](#sprint-002e) | Ship the D021 interface across Home, Remember and Explore, plus portable Markdown. Preserve JSON. |
| 003A | Reproduce the written multi-project recall failure with synthetic notes. Freeze keyword, direct text and existing recall baselines and identify where evidence drops out. |
| 003B | Compare structure-aware passages, exact, semantic and entity retrieval, compound questions, bounded graph traversal, rank fusion and source diversity. |
| 003C | Persist typed, directional connections with exact revision-specific passages, provenance and review history. Find candidates incrementally in both directions without merging identities on shared names. |
| 003D | Synthesize across notes with exact citations, partial answers and explicit uncertainty. Test historical claims, contrasts, follow-ups and missing evidence. |
| 003E | Use the same persisted evidence in Home, Remember and the unified Universe. Preserve capture focus, reading context, camera and selection. |
| 003F | Prepare an owner-scoped, resumable reprocessing and rollback plan. Dry-run before separate authorization to process the personal notebook. |
| 004 | Scale the existing Universe. Validate five-year workloads, incremental layouts, progressive rendering and frame times. Repeat navigation, list and reduced-motion checks at scale. |
| 005 · gated | After separate authorization, verify hosted alpha, provider terms, owner controls, physical phone, screen reader, backup and populated restore. Follow [pilot readiness](MONOLITH_PRIVATE_PILOT_READINESS.md) and obtain explicit approval before 100 private captures. |
| 006 · gated | Evaluate voice, photo and file capture individually with consent, provenance, retention, export, deletion and cost criteria. |

## Sprint 002E

Start from synced main after PR #63 merges. Refresh STATE and SPRINT at kickoff. Follow the [UI guide](MONOLITH_UI_CANONICAL.md) and [brand specification](BRAND.md). Keep UI and export changes separately reviewable.

- **Shared interface.** Apply the standing-book identity, lowercase wordmark, Chalk canvas, Ink text, Sage and Clay accents, Playfair Display headings and Inter controls consistently. Replace legacy styling across navigation, note details, recovery, settings and empty/error states. Inspect the [eight canonical references](design-reference/04/README.md). Track missing production vectors explicitly. Reserve final visual sign-off for comparison with approved originals.
- **Home.** Open ready to type. Keep save status quiet, Recents compact and All notes reachable. Place up to three grounded suggestions below the editor only when eligible. Preserve caret, scroll, dismissal, Undo and delayed processing behavior. No decorative graph, mandatory filing, or inactive media buttons.
- **Remember.** Lead with a single input, dated excerpts and direct access to cited revisions. Verify keyword search with processing disabled. Returning from a passage restores query, results and position.
- **Explore.** Use one warm ivory 3D Universe with overhead-to-oblique rotation, zoom, search and recenter. Show matte Sage and Stone nodes, thin edges, progressive labels and Clay selection. Dim unrelated nodes. Omit time slider and mode switches. Use the current bounded data and honest counts. Preview by pointer, focus or tap. Open a reading panel alongside the graph on desktop and an accessible sheet on mobile. Follow a connected note and return to the prior selection and camera. Preserve the equivalent list and reduced motion.
- **Portability.** Export readable Markdown filenames, stable references and relative links. Verify collisions, moved folders, deleted notes and rejected links. Retain structured JSON and owner isolation.
- **Acceptance.** Replay Riverside from writing through contextual recall, search, passage inspection, graph traversal and return. Verify keyboard navigation, narrow layouts and intact drafts. Update legacy visual assertions to D021 while preserving functional coverage. Retain desktop and mobile screenshots including quiet Home, active recall, Remember results and Explore selection with the reader open. Record full local verification, applicable browser and restore checks and outstanding physical device, screen reader and owner review.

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
