# Sprint 003G recall failure dossiers

Reproduced on merged PR #77 at `813548470c1380e0f94cf2fb3bd869617e3493a9`.
The unchanged 100-note diagnostic scored 19/24 exact source sets, 25/28
required sources and 27/27 exact quotation spans. The traced run measured
95 ms p95 over 24 retrievals after ingestion. These timings reflect one
disposable local PostgreSQL run with deterministic embeddings. Exact span
validation measures quotation fidelity. Factual support requires a separate
check. The existing corrected 26-question and 100-note receipts remain
attached to their original revisions.
[PR #77 verification](../../tests/evidence/memory-engine-2/integration-review/README.md)

## Reproduction and shared pipeline

The diagnostic loads 20 synthetic originals and 80 synthetic distractors
through the capture and processing repositories. Its fixture extractor
produces one current project memory per complete note, uses the first
recognized project as its subject and records the entire note as its value.
It supplies zero-cost token-hash vectors. Processing verifies the exact
source span, caches or obtains an embedding and publishes behind the current
revision, correction and lease fences. PostgreSQL persists an English text
vector over the quote. Capture and current revision text also have a separate
keyword index. The diagnostic requires all 100 notes to have current memories
before asking a question.
[Diagnostic](../../tests/synthetic-100.mjs) ·
[Processing](../../packages/db/src/processing.ts) ·
[Memory index](../../packages/db/migrations/004_memory_intelligence.sql) ·
[Direct index](../../packages/db/migrations/015_direct_passage_search.sql)

Recall combines lexical, embedding, entity and bounded one-hop graph seeds,
then checks source eligibility and exact spans. The weighted rank and
reciprocal-rank complement nominate candidates for the intent filters.
Citation selection takes the highest-ranked passing memories within the
limit. The final graph read accepts only edges with both endpoints selected.
Raw search results are listed separately and do not enter answer synthesis.
Extraction quality and raw-text retrieval each matter because a source can
be lexically findable and still be excluded from the answer.
[Recall pipeline](../../packages/db/src/recall.ts) ·
[Direct passage selection](../../packages/db/src/direct-passages.ts)

Run the frozen diagnostic with a disposable local `alpha_test` database.

```sh
TEST_DATABASE_URL=postgresql://alpha:alpha@127.0.0.1:55432/alpha_test \
  node --import tsx tests/synthetic-100.mjs
```

A scratch trace used identical ingestion, questions, retrieval and scoring.
It changed import paths to run outside the checkout and added the five full
responses with fixture source labels. It preserved the unmodified 24
question records. During this task those artifacts are in
`/workspace/scratch/003g/trace-baseline.mjs` and
`/workspace/scratch/003g/trace-baseline.json`.

| Question | Required sources | Cited sources | Observed outcome |
| --- | --- | --- | --- |
| Q06 | M06, M20 | M20, M12, M06 | Included Cedar's statement as evidence about Atlas and Harbor |
| Q11 | M10, M11 | M10, M04, M11 | Included an unrelated pilot date and cited all three as owner sources |
| Q12 | M12 | none | Abstained despite the indexed maintainer statement |
| Q20 | M12 | none | Abstained despite the indexed independence statement |
| Q23 | M03, M04 | M04 | Cited the reason and omitted the prior plan |

Order in the table is the returned evidence array. Answer display may
reorder citations. The following traces distinguish observed outputs from
the code paths that explain them.

## Q06 · How do Atlas and Harbor relate?

- **Ingestion and index.** M06 explicitly says Harbor depends on Atlas JSON
  exports. M20 says the Harbor demonstration follows receipt of a valid Atlas
  JSON export. M12 says Cedar is independent of both projects. The fixture
  assigns all three the subject Atlas and predicate `records`, while
  preserving the full notes.
- **Candidates and ranking.** Both project names occur in all three
  quotations. The broad relation gate checks name co-occurrence, any relation
  word and an interpreted subject substring across the candidate. M12 passes
  on `independent` and the attributed subject Atlas. M12 ranks ahead of M06
  even though its own-query embedding similarity is below the semantic
  admission threshold. Keyword and entity signals both score 1.
- **Traversal.** The returned edges are three ungrounded
  `potential_conflict` suggestions. Legacy reconciliation treats unequal
  values as possible disagreements when capture-wide subjects and predicates
  agree. The typed dependency classifier requires mirrored exact clauses
  across notes. The export object and the demonstration condition are
  direct evidence in their own clauses, while their wording falls outside
  those mirrored rules.
- **Synthesis and citations.** The two-name request falls through to the
  chronological quote list because no selected edge is grounded. That list
  cites M12 and marks the answer fully supported. The root cause is selective
  attribution by whole-note metadata when the relation needs clause-bound
  participants and polarity. Keep neither inferred conflict suggestions nor
  a third entity's contrast in the support set. Verify direct dependency
  evidence and an unrelated negative contrast alongside a new project pair.
  [Recall](../../packages/db/src/recall.ts) ·
  [Legacy reconciliation](../../packages/db/src/reconcile.ts) ·
  [Typed graph classification](../../packages/memory/src/note-relationships.ts)

## Q11 · What is the latest Atlas review meeting date?

- **Ingestion and index.** M10 schedules the review for November 12. M11
  records November 13 replacing November 12. M04 schedules the volunteer
  pilot for November 20 and separately mentions `citation review capacity`.
  The fixture marks all three memories current.
- **Candidates and ranking.** The lexical search uses OR terms, and the
  admission filter accepts any recognized date together with any one topic
  term anywhere in the whole source and its metadata. M04 qualifies on
  `review` and an unrelated pilot date. M04 ranks ahead of M11.
- **Traversal.** The output contains an ungrounded `potential_conflict`
  between the review notes and two ungrounded `potential_supersedes`
  suggestions pairing them with M04. The latter type is produced by M04's
  `instead` cue and matching capture-wide metadata. It describes a different
  change entirely.
- **Synthesis and citations.** The latest display orders the three `current`
  rows by capture time. It quotes the corrected date first, then quotes the
  prior schedule and unrelated pilot date as additional owner sources. The
  root cause is failure to bind a date and the event topic within the same
  assertion, compounded by ordering without detecting explicit replacement.
  Verify same-project dated distractors and preservation of independently
  cited prior and replacement dates. Preserve explicit topic continuations
  such as a following sentence that restates the pilot date.
  [Recall](../../packages/db/src/recall.ts) ·
  [Legacy reconciliation](../../packages/db/src/reconcile.ts)

## Q12 · Who maintains Cedar?

- **Ingestion and index.** M12 includes the Cedar definition immediately
  followed by `Its maintainer is Leena Moss.` The fixture captures the exact
  full note, but assigns Atlas as the extracted subject and includes all
  three project mentions.
- **Candidates and ranking.** Cedar is an exact indexed name and the
  `maintainer` alias matches the requested role. The role filter trusts the
  subject, requires a single local project group for inferred linkage and
  recognizes a narrow exact role-verb sentence as the alternative.
  M12 has three project groups and a possessive noun construction, so it
  never reaches selected evidence.
- **Traversal.** No selected evidence means no final endpoints. The answer
  cannot use a graph relationship to fill the lexical attribution gap.
- **Synthesis and citations.** Direct search returns the Cedar introduction
  and the Cedar watering note. The direct channel picks one sentence per
  capture and omits the adjacent maintainer sentence. The answer abstains.
  The root cause is treating contrast mentions as alternative antecedents
  while failing to recognize the preceding clause's subject. Verify precise
  attribution of a possessive role to an immediately stated definition and
  reject role transfer across new subjects, negation, questions and unresolved
  pronouns.
  [Recall](../../packages/db/src/recall.ts) ·
  [Direct passage selection](../../packages/db/src/direct-passages.ts)

## Q20 · How does Cedar depend on Harbor?

- **Ingestion and index.** M12 explicitly places Harbor in the list of
  projects from which Cedar is independent. The full statement and both
  entity names are indexed. The fixture subject is still Atlas.
- **Candidates and ranking.** The relation vocabulary includes
  `independent`, but the two-name guard requires an interpreted subject
  substring matching a requested entity. Atlas matches neither Cedar nor
  Harbor. The rule rejects explicit contrary evidence before the final
  ranking cutoff.
- **Traversal.** Exact dependency patterns look for a positive stored
  dependency and cannot provide the clause's negated proposition. No final
  answer evidence means no returned graph endpoints.
- **Synthesis and citations.** The direct results show the Cedar independence
  passage, but synthesis abstains without citing it. The root cause is the
  same separation of textual participants from whole-note subject metadata
  seen in Q06. Recognition must support the scoped negative answer without
  turning missing positive evidence into a denial. Verify that a source
  denying dependence on one named entity cannot deny dependence on another.
  [Recall](../../packages/db/src/recall.ts) ·
  [Typed graph classification](../../packages/memory/src/note-relationships.ts)

## Q23 · Why? after a question about the changed volunteer count

- **Ingestion and index.** M03 records the initial plan for twelve
  volunteers. M04 says three instead of twelve because citation review
  capacity is limited. Both full statements are available.
- **Candidates and ranking.** A content-free `Why?` uses the prior question
  as its lexical focus. Both count statements can support the prior premise.
  A later rationale-only filter removes every memory without a detected
  rationale, so the supporting original plan is discarded before the
  source limit is applied.
- **Traversal.** The final evidence set has only one memory, so no final
  relationship can connect the earlier plan to the revision.
- **Synthesis and citations.** The answer cites M04 for the reason and sets
  `missingEvidence` to false. The root cause is applying the rationale
  constraint to every source instead of requiring one source for the
  explanation and distinct grounded evidence for the premise. Verify bounded
  recovery of the changed value, prior value and reason. Preserve the existing
  behavior that a current question with its own topic cannot inherit
  unrelated facts from the preceding question.
  [Recall](../../packages/db/src/recall.ts) ·
  [Context regressions](../../tests/recall-context.test.ts)
