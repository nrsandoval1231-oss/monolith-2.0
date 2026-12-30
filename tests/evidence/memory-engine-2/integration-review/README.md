# Sprint 003 integration review · December 22, 2026

> Historical excerpt. Totals apply to the original run.

PR #77 combines #74, #73, #70, #72 and #76 in ancestry order, plus #75. Compared main `f518960` with `cf09bb1` (runtime tree `1a11fa5e8bc28a064e2e85ea1951d2fe9d56194c`). The integration checkout at `b37bf7f` has the same tree. Receipts below contain synthetic IDs only.

| Offline source retrieval | Main | Integrated |
| --- | ---: | ---: |
| [Frozen questions](frozen.json) with exact source sets | 16/26 | 25/26 |
| Expected sources found | 18/34 | 31/34 |
| Exact quotation spans | 23/23 | 31/31 |
| [100-note diagnostic](synthetic-100.json) with exact source sets | 19/24 | 19/24 |
| Expected sources found | 25/28 | 25/28 |
| Exact quotation spans | 27/27 | 27/27 |
| Diagnostic p95 | 4,339 ms | 133 ms |

The strict miss on the frozen fixture asks about unnamed projects. Clarification leaves all three expected sources missing. The larger test produced identical source sets to main. Q06 and Q11 include extra sources. Q12 and Q20 miss M12. Q23 retrieves only the revision and omits the prior plan. Revisit entity attribution, negative evidence and follow-up context before expanding. Citation accuracy measures source spans only. Neither benchmark grades factual completeness of the generated answer.

## Reproduction and limits

- Run the corrected baseline harness against disposable PostgreSQL 17 with pgvector. This Linux run replaced the Windows Docker launcher and port discovery with a fresh loopback database. Fixture data, deterministic model, questions and scoring stayed unchanged.
- Run `node --import tsx tests/synthetic-100.mjs` with TEST_DATABASE_URL pointing to a disposable 127.0.0.1 database named alpha_test. For main, copy the same diagnostic into its tests folder. The 20 original synthetic notes supply the expected answers to 24 questions. Eighty generated notes compete for retrieval. Each entire note becomes one memory, with token-hash vectors. Query latency excludes ingestion. An earlier main run took 69 ms at p95. Cold planning and concurrent workload varied, so no fixed speedup is claimed. These 24 observations on shared hardware are diagnostic only.
- An intermediate build scored 18/24 and took 4.1 seconds at p95. PostgreSQL logged multi-second reads of memory_connection_projection. Transaction-local graph planning and preference for direct project definitions recovered the lost source-set match and reduced latency. The 100-note test informed those fixes and is no longer held out.
- Review covered stale jobs and lease invalidation, starvation, role and premise matching, withdrawn relationships, missing semantic signals, comparison scope, graph coverage and the UI and budget paths. Follow-up review reproduced two more cases involving an absent project and a passive withdrawal. Both now have passing regressions.
- No live processing, deployment, provider call or spend. Physical iPhone testing, Windows installation verification, provider availability, judged connection quality and unseen retrieval performance remain open.

## Review follow-up

Checked all 18 existing review threads. The combined branch includes the direct passage UI, stem matching, explicit edge direction and current-generation reprocessing checks. New tests cover missing prices in otherwise valid evaluation rows, first-name conflicts in unprocessed notes, calendar May versus modal may, trailing conditions, mixed-project budgets and unresolved pronouns. The direct identity check considers up to 30 candidate passages. Coordinated requests and unfamiliar attribute wording can lead to conservative clarification or abstention. Original source-branch findings are addressed in this integration.

Independent reviewers checked each other's fixes. A follow-up review reproduced a numbered team being mistaken for a calendar day. The corrected runtime passed all 12 guard tests and five independent probes. The additional SQL statement for reading the graph is transaction-local. The temporal test double accepts that exact statement and continues to reject unknown SQL.

The full regression suite caught a missing second quote in Q05 of the separate live-recall-quality fixture. A verified adjacent source can now support “leads it” without treating “leads its competitor” as the same claim. Independent review checked the final restriction and passed 13/13 guard tests. Only test import formatting changed after that review.

The browser run covered desktop and mobile Chromium emulation. The Linux harness launched the same development entry points without the watch process and supplied a local headless Chromium binary. Six canonical, six focused processing and relationship, and two capture tests passed. The encrypted recovery drill passed all 40 checks. These checks preceded the final narrow pronoun correction, which is covered separately in the repository tests. The full browser inventory and physical devices were outside this review.

## Final verification

The final local `npm run verify` exited 0 with type checking, all 516 Vitest cases across 72 files, the Vite web build. An earlier test run mixed revisions while changes were underway and failed. The final run tested the corrected code with PostgreSQL 17.12 and pgvector 0.8.0. No timeouts or assertions were relaxed. The final branch was fetched and compared by Git tree. Only documentation and evidence follow the tested tree.
