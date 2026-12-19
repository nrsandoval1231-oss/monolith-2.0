# Private Alpha 001 synthetic evaluation

**Prepared. Live execution requires separate approval.** The fixture contains 100 distinct fictional notes, 40 labeled questions, seven required abstentions, and separate edit and deletion probes. Labeled evidence identifies the source and a verbatim source passage. An exact quote alone does not establish that it supports the answer. Independent review also checks attribution, chronology, scope, uncertainty, and whether omission changes the substance.

```sh
node tests/private-alpha-001-score.mjs --self-test
node tests/private-alpha-001-score.mjs --export > corpus-100.json
node tests/private-alpha-001-score.mjs --score /path/to/reviewed-observations.json
```

## Stage the evaluation

1. Use a newly created synthetic-only PostgreSQL/pgvector database and distinct owner identity. Verify the API and worker agree on processing version, model/deployment, dimensions, reasoning effort, caps, token rates and compatible versions. Keep fixtures, the personal database and the historical staging run in their own environments. Verify owner-only sign-in, exact HTTPS origin and deletion recovery before enabling anything.
2. Record the approval for the exact source manifest, disclosure, provider/account settings, numerical spending ceiling and stop owner. Record the dated provider retention, purpose/no-training and deletion terms, actual account controls and an independent means to stop charges. Record approved input/output/embedding prices separately from invoice evidence. No credential belongs in this repository or a receipt.
3. Start with a 3-note synthetic smoke set, then 20, then the complete 100-note set after review. Use a fresh database for each stage so earlier data cannot improve a later score. On each stage set a positive cumulative amount lower than or equal to the separately approved ceiling, daily amount, provider-side hard stop, and wall-clock stop. Stop on a configuration or accounting discrepancy, unsupported claim, wrong identity, invalid citation, or privacy/deletion failure. Stop the worker and disable or block API inference before attempting any cleanup or restart.
4. Import the stage's explicit `memories` rows via the existing authenticated `POST /api/captures` contract, using `originalText`, `capturedAt` and one stable unique `idempotencyKey` per row. Keep the synthetic ID to application UUID mapping outside version control. Let the normal worker process each row and record settled state, label quality, exact revision, attempts, timing and usage. Check title/tag/collection grounding and owner overrides separately from answering questions. Review all suggested links involving the probes, including same-name and explicit independence examples. Preserve links only where both endpoint passages support them.
5. Run the questions through Remember on the exact approved HTTPS API. For explicit `context`, pass the preceding question in `POST /api/recall`, then ask the labeled follow-up. For the Home contextual experience, type the corresponding passage, wait for save and settlement, then record whether suggestions arrive, remain silent or show stale evidence. Use only source evidence available at the stated checkpoint. Capture citation positions and map application UUIDs back to synthetic IDs. Review exact quotes, whether the answer follows, each disclosed uncertainty and unsupported cases separately from provider/timeout failures.
6. After baseline scoring, edit the designated note through its normal revision endpoint and verify the former content is available only through legitimate historical inspection. Verify current keyword search, organization, active recall, graph and Markdown exclude superseded evidence. Back up the populated synthetic dataset before deleting the marked note. Delete through the API, verify note and derivative disappearance across reads, search, recall, graph and exports, reconcile the old backup with a newer deletion record, and confirm the surviving comparison note is still readable. Retain only permitted tombstone, usage and audit metadata. Clean up the synthetic run and attach a sanitized receipt.

The historical runner `tests/live-provider-evaluation.ts` deliberately pins the approved 20-note release, staging database, consent and budget. This evaluation uses the existing product API and worker as the execution path. The scorer is offline and cannot activate the provider or submit a note.

## Review observations

Supply one row per question ID. Set `abstained` using the actual result, `judgment` using independent review, and include all returned citations with their synthetic source ID, exact quotation and revision. Use `error` for a failed or timed-out request. An evidenced statement that a value remains unconfirmed can satisfy a question, even if an implementation flag calls it an abstention. Review conflicting reports separately from unsupported questions. See [PR #55](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/55) for the historical qualified Q14 result.

```json
[
  {
    "id": "Q001",
    "judgment": "pass",
    "abstained": false,
    "citations": [
      { "sourceId": "SYN002", "quote": "Four loan fixtures remained in the cage.", "revision": 0 }
    ]
  }
]
```

An omitted question remains missing. The scorer separates missing, errors, partial evidence and invalid citations. It checks that baseline quotes match the fictional sources, and flags forbidden sources and wrong revisions. Operators still must verify citation offsets, authorization, semantic support, all edits/deletions, product interactions and timing.

Report the denominators for each category and the PRD's measures separately. Use current keyword, direct passage and hybrid retrieval for comparison without tuning against these labels. The minimum safety checks are zero unsupported or misattributed claims, zero invalid citations, zero unsupported links in the labeled relationship probes, every required abstention honored, and zero active or recovered content for the deleted marker. Before the run, freeze numerical quality, latency and cost gates with the owner. A scorer pass alone cannot approve personal-data admission.
