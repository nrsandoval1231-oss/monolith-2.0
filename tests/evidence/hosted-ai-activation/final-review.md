# Independent final hosted-AI review

Reviewed November 17, 2026 America/Chicago (final receipts extend into November 18 UTC).

**Verdict: the retained evidence supports bounded disposable synthetic staging acceptance. NO-GO for a private personal pilot.** AI is enabled on the reviewed staging candidate; this is no longer a disabled-mode-only demonstration. No production deployment or merge is represented. Unresolved source-opening failures, incomplete authentication testing and unproven personal-data recovery prevent a broader readiness claim.

## Candidate and verification

Deployed source: `6ce4300ef58e7d72b240e17f8e4a0065d7a762ee`. The critic independently checked the committed and working-tree blobs:

| Component | Git blob |
| --- | --- |
| Recall role repair | e1cccd01868985fe67cf1e0de0affded94788b4b |
| Role regression tests | ee6c2e36e69be6e868175e222da3bcc5aaeaa14f |
| Shared cumulative budget guard | 2fb98d99dd47225df59aa41c6081f2e206a14a5b |
| Model configuration | 089cedf6536c375f7b59deacd5fbd1b53c776794 |

The critic inspected the retained [297-test integrated run](role-repair-tests.txt), [typecheck](role-repair-typecheck.txt) and [build](role-repair-build.txt), and independently ran all nine focused role/temporal regressions during the scoped repair review. The full database suite and build were executed by the designated operators, not rerun by the critic. The earlier 296-test receipts describe the preceding candidate.

The [deployment receipt](deployment-enabled.json) reports both staging Workers in remote mode, the exact source SHA, matching 28 API and 13 processor first-party source-map entries, clean matching Pages deployment, identical pinned models/prices, a 20000000-microUSD total cap, cache-disabled verify-full staging database connections, closed alternate Worker hosts and GitHub import disabled. API version is `14408327-465e-48f6-8ac2-352cc9fa7805`; processor version is `9c917ce5-cd22-4164-ac7d-210298d20123`. These are independently inspected operator receipts, not critic queries of the live services. Artifact/manifest evidence does not constitute individual hashing of every served asset.

## Substantive behavior and source integrity

The [repaired browser answer](browser-recall-lead-repaired.txt) answers “Who leads Larch Grove?” with the exact owner quotation “Mira Chen leads Larch Grove.” and citation [1]. The [source inspection](browser-source-lead-repaired.txt) shows the original text and labels extracted interpretations as unreviewed. The [correction answer](browser-recall-corrected.txt) cites the PostgreSQL decision and shared-search rationale as a user interpretation source. It does not overwrite or relabel the earlier SQLite original. The first question had falsely abstained on the preceding deployed candidate; the bounded role-clause repair and actual retry close that specific defect.

The critic reconstructed the four explicit synthetic original texts and the correction text from retained evidence, then recomputed source SHA-256 values, Unicode quote spans and text/quote equality for every reported current interpretation in `initial-processing-state.json`, `correction-state.json` and `recovery-completed-state.json`: **20 interpretation instances checked, zero failures**. Repeated instances across snapshots are not 20 unique memories. All 11 retained browser DOM files also match the SHA-256 values in the browser receipt. This supports source attribution and exact quotation; it does not certify every extracted taxonomy, temporal label or graph relationship.

The browser receipt records four durable synthetic captures, initial processing, one correction, a generation-2 reprocess, refresh/new-tab persistence and export. Initial/correction processing occurred on `725d726`; the repaired question, later processing/recovery and deletion were observed on `6ce4300`. This is a staged journey across a narrow repair, not a fresh replay of every earlier operation on the final release. The only intervening application change was the independently reviewed role-clause selection repair.

The [deleted bookmark](browser-deleted-bookmark.txt), [deleted recall](browser-deleted-recall.txt) and [empty Explore](browser-explore-after-deletion.txt) DOM evidence agree with the browser receipt and final database counts. All four owned synthetic captures were removed; final export reports zero captures, corrections, memories, embeddings and jobs while retaining 17 current-owner usage rows. The global ledger retains earlier evaluation usage as well. These are active-storage deletion observations, not backup-erasure or recovery guarantees.

## Scheduled recovery and accounting

The scoped Birch Harbor exercise queued a synthetic source while the processor was disabled, then injected one expired lease into that exact job. The [injection receipt](expired-lease-injection.json) states that source/job/revision/generation matched and usage rows were untouched. [Recovery state](recovery-completed-state.json) shows one completed job at attempt 2, revision 0, generation 1. Cron evidence records one processed job and zero failures at 00:05 UTC, followed by an idle 00:10 UTC tick. This supports recovery from a **simulated expired lease**, not an actual process crash, provider outage or two real processing executions. Extraction and embedding remain distinct provider operations.

The raw cron capture has overlapping observations for the same 00:05 and 00:10 scheduled times. The final event file correctly deduplicates these and labels requested tail versions as subscription metadata, with executedVersion unknown; 12 observations represent 10 scheduled events. The critic inspected that correction. The matching application release SHA and final job state support the narrower recovery conclusion. The earlier Cedar schedule-pause attempt allowed an in-flight event to finish and is explicitly not an outage-test pass. The original five-minute schedule was restored.

[Final global preflight](final-preflight.json) and [final state](final-state.json) agree on **312 operations across two owner scopes, USD 0.344259 accounted, zero unresolved operations**. This includes USD 0.316587 from the prior five-attempt evaluation; hosted work added 17 operations and USD 0.027672. Arithmetic headroom against the same USD 20 authorization is USD 19.655741 at that observation. These are configured-rate ledger figures, not provider billing verification. No ledger reset or deletion is evidenced. Final counts are zero active captures/memories, no job backlog and 123 tombstones.

The preflight probe's `localConfigs` values describe its inspected local configuration, not the deployed remote mode. Its `providerCallsMade: 0` describes the read-only probe itself; it cannot mean the complete hosted acceptance made no provider calls. Deployed mode is established by the deployment receipt and observed processing.

## Findings and remaining uncertainty

- **P2, unresolved reliability:** two source-open operations failed with approximately 15-second network/timeouts. A later retry succeeded, but no failing invocation trace was retained. Successful 89 ms source and 454 ms intelligence reads do not resolve the root cause. This blocks an unqualified personal-pilot reliability claim.
- **Acceptance gaps:** the CLI HTTP harness, logout/reauthentication and expired-session cases were not run. A valid authenticated in-app browser supports the observed UI tests without implying those missing checks passed. Mobile was a simulated viewport requested at 390×844 with a 375-pixel document width and no horizontal overflow; no physical device/WebKit certification is established.
- **Product/recovery limits:** file/image/voice workflows are unavailable; GitHub import remains unconfigured/unapproved. No new backup drill, snapshot proof or durable deletion-journal proof was produced. Earlier backup evidence does not establish sustained personal-data recoverability. The prior 24-question synthetic evaluation and this small hosted journey do not establish general recall quality or long-term reliability.
- **Credential scope:** the owner confirmed replacement and revocation, and the installation receipt reports stdin installation on both Workers. Revocation was not independently verified by the critic. No credential values were inspected in this review. The application cap cannot account for unrelated external use of a provider key.
- **Report corrections resolved:** the final README now uses the `role-repair-*` check receipts for the 297-test claim, distinguishes the successful final evaluation run's USD 0.065598 from cumulative evaluation USD 0.316587 and 20 source captures from 27 interpretations, and explains local-preflight and overlapping-tail fields. The critic inspected those corrections. Historical disabled post-deployment receipt bytes were preserved; its SHA-256 still matches the earlier deployment review.

No new code, budget-accounting or source-attribution blocker was found within the bounded synthetic scope. The unresolved findings and missing checks remain visible and are the basis for the private-pilot NO-GO verdict. The critic made no provider calls, deployment changes, database mutations or credential reads while performing this final review.
