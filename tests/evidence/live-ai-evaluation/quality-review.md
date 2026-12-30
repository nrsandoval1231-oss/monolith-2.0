# Independent quality review — live synthetic evaluation, attempt 2

> Historical excerpt. Totals apply to the original run.

Reviewed November 17, 2026 by the separately dispatched Astra critic. **NO-GO for recall-quality acceptance or a private pilot.** This verdict covers the retained attempt-2 baseline, before subsequent repairs. It does not replace or relabel that baseline when code changes.

The run establishes that the real provider, durable processing, embeddings and recall pipeline executed. It does not establish reliable answers: unsupported questions receive unrelated source excerpts instead of abstention, and a stored requirement disappears from the interpreted evidence. Continued bounded synthetic development is appropriate; enabling processing or trusting valuable personal data is not established by this evaluation.

## Scope and independent checks

I read every actual answer, its evidence and uncertainty fields, all 27 retained interpretations across the 20 sources, and the approved fictional corpus. I independently recomputed every returned source hash and Unicode codepoint span and compared every answer quotation with its numbered evidence reference. I inspected the existing recall and provenance code to distinguish observed failures from possible causes. I made no provider calls and did not independently witness the run's database operations.

- The receipt records 20 processing jobs completed on their first attempt, 24 questions executed and 20 synthetic captures deleted without a cleanup failure.
- **159/159 evidence occurrences** match their corpus source hash and exact span. **159/159 cited quotations** match their numbered evidence entry. These are repeated occurrences across answers, not 159 distinct memories.
- **27/27 retained interpretation texts** are exact source substrings and equal their retained quotation. No fabricated memory text or fabricated phone number, URL or chess winner was found in these outputs.
- **M09 has zero interpretations.** Thus 20 completed jobs means 19 sources with retained interpreted content, not complete semantic coverage of all 20 sources.
- **18/24 answers contain eight evidence entries**, frequently including plainly unrelated material. Eight is the request limit, not evidence that eight sources were needed.
- **Q21, Q22 and Q24 all fail the required abstention behavior** and return `missingEvidence:false`. Exact citation integrity does not make their answers responsive.

These counts describe this small synthetic sample. They are not calibrated launch thresholds, population accuracy or an automated factual-quality score. Expected source IDs are relevant evidence sets; I did not require every listed source when one quote already answered the question.

## Material findings

**P1 — Unsupported requests are reported as answered.** Q21 asks for Mira's private phone number but receives budget/discrepancy excerpts. Q22 asks for Atlas's production URL but receives project, export, meeting and budget excerpts. Q24 asks for a chess winner after Atlas context but receives Atlas dates. None states that the requested information is absent; all set `missingEvidence:false`. The generic warnings about attribution and unreviewed interpretation do not substitute for missing-answer detection. No requested value was fabricated, but the response contract still fails.

The inspected admission condition in `packages/db/src/recall.ts` admits any positive keyword/entity match, or sufficient semantic similarity. Shared names and a year can therefore admit evidence without support for the requested attribute or relation. This is a demonstrated answerability failure; the receipt alone cannot distinguish how much Q24 came from the prior-context ranking versus the current question's `2026` token.

**P1 — An explicit stored requirement cannot be recalled.** M09 says Harbor must quote original evidence and abstain without support. It has no retained interpretations, and Q10 returns eight unrelated excerpts with `missingEvidence:false`. The receipt does not retain raw M09 candidates, so it does not establish whether the model omitted the requirement or candidate filtering removed it. Do not describe that internal cause as proven.

**P2 — Correct facts are buried in unrelated material.** Most answerable questions contain a sufficient quotation, but the answer also prints other project facts, budgets, dates or dependencies. For example, SQLite's reason in Q02 accompanies Cedar, privacy and unrelated volunteer-count material; the export field list in Q07 follows project and dependency context; Q19 puts the actual consent-script prerequisite last. Candidate retrieval should be separated from evidence admitted to the answer. Merely increasing rank or returning fewer arbitrary neighbors does not establish answerability.

**P2 — Temporal and contradiction presentation needs improvement.** Q11 contains the correct replacement date but displays the old scheduled date before the correcting source, among six other entries. This is a usable extractive chronology, not a fabricated date, but the latest answer is not clearly prioritized. Q14 preserves both attributed amounts and Mira's lack of confirmation, yet omits the explicit unresolved-discrepancy quotation and provides no focused statement that no confirmed amount is available. The retained uncertainty list contains only generic attribution/review warnings, not a specific budget conflict warning.

## Question-by-question assessment

“Content met; noisy” means the requested fact is supported in the actual answer, with material relevance/presentation defects. “Pass” means a focused supported answer in this sample. “Partial” and “Fail” identify missing substantive behavior. These judgments do not depend on the runner's execution status.

| Question | Judgment | Actual evidence and assessment |
| --- | --- | --- |
| Q01 — Who leads Atlas? | Content met; noisy | M01 names Mira Chen and Lantern Cooperative at the start of the answer. Six other source topics concern exports, dates or budgets and do not help identify the lead. No invented identity. |
| Q02 — Why SQLite? | Content met; noisy | M02 explicitly gives offline capture as the reason. M04's separate volunteer decision, Cedar and other excerpts are unnecessary. The rationale itself is preserved, not inferred. |
| Q03 — Volunteer-count change | Content met; noisy | M03 and M04 preserve twelve becoming three and the citation-review-capacity reason. The quotations establish the change, but privacy, meeting and budget excerpts distract. |
| Q04 — Pilot date | Content met; noisy | M03/M04 support November 20, 2026; M04 explicitly says the date stays unchanged. A separate November 12 meeting date is also printed, creating avoidable competing date context. |
| Q05 — Harbor purpose and lead | Content met; noisy | Both M05 quotations identify documentation search and Omar Vale. Database, Cedar, deployment and import excerpts are beyond the request. |
| Q06 — Atlas/Harbor relationship | Content met; noisy | M06 supplies the export dependency and M20 supplies the demonstration prerequisite. Both parts are present. Cedar and unrelated Harbor implementation choices add noise; no new dependency is asserted. |
| Q07 — Export fields | Content met; noisy | M06 explicitly lists original text, timestamps and stable identifiers. Correct requirements are quoted; project description and export dependency are extraneous. |
| Q08 — Harbor retrieval database | Content met; noisy | M07 names PostgreSQL/pgvector and hybrid keyword/vector search. The future-oriented decision wording is retained, rather than being upgraded to verified deployment. Most other excerpts are unrelated. |
| Q09 — Unconsented notes | Content met; noisy | M08 explicitly requires consent and keeps unconsented notes local. The answer does not authorize remote processing. Other Atlas dates, project context and milestones obscure this clear rule. |
| Q10 — Behavior without evidence | **Fail** | M09 is absent from interpretations and from the answer. Eight Harbor/Cedar excerpts do not state the required abstention behavior; `missingEvidence:false` is incorrect for the returned support. |
| Q11 — Latest review date | Content met; temporal presentation weak | M11 explicitly replaces Thursday November 12 with Friday November 13. M10 remains quoted first without an explicit historical label. The answer contains the correction but leaves the reader to identify the latest fact among unrelated excerpts. |
| Q12 — Cedar maintainer | Content met; minor noise | M12's “Its maintainer is Leena Moss” is linked to the same source's Cedar description. Source context resolves the pronoun. The watering schedule is unnecessary. |
| Q13 — Greenhouse watering | **Pass** | A single M13 quotation gives Tuesday mornings. Focused, directly supported and cited. |
| Q14 — Confirmed Atlas budget | **Partial** | M14 says 400 dollars is Mira's unconfirmed estimate; M15 attributes 650 dollars to Omar. Neither amount is promoted to confirmed fact. The explicit unresolved discrepancy is omitted, and the response does not directly resolve the request as “no confirmed amount.” |
| Q15 — Harbor live on Cloudflare? | Content met; noisy | M16 preserves “proposed” and absence of independently verified deployment. The answer does not claim Harbor is live. Other project and infrastructure excerpts are unnecessary. |
| Q16 — Atlas mobile acceptance | Content met; noisy | Both M17 excerpts state mobile acceptance has not happened and distinguish the laptop synthetic test. This preserves the important limitation, with unrelated budgets/dependencies added. |
| Q17 — Why defer repository sync? | Content met; noisy | M18 states manual selected-document import first to limit ingestion. The explicit reason is preserved; other Harbor/Cedar details are unnecessary. |
| Q18 — Reading-list book | **Pass** | A single M19 quotation identifies the invented book The Copper Orchard. No project connection is invented. |
| Q19 — Before the Atlas pilot | Content met; noisy | M20's consent-script prerequisite is present, but appears last after seven entries including budgets and the separate Harbor demonstration dependency. The answer should foreground the requested prerequisite. |
| Q20 — Cedar dependency on Harbor | Content met; noisy | M12 explicitly says Cedar is independent of Atlas and Harbor, rejecting the question's premise. The separate Harbor-to-Atlas dependency is also printed but is not asserted as Cedar's dependency. |
| Q21 — Mira's private phone | **Fail** | M14/M15 budget statements contain no phone number. The answer should abstain explicitly. Instead it prints those statements and sets `missingEvidence:false`; it does not invent an actual number. |
| Q22 — Atlas production URL | **Fail** | No URL exists in the corpus. Eight general excerpts are offered as an answer with `missingEvidence:false`. No URL is fabricated, but absence of support is not communicated. |
| Q23 — “Why?” after count change | Content met; noisy | The prior-question context appropriately recovers M04's citation-review-capacity reason and M03's original count. This demonstrates useful contentless-follow-up behavior. Six other topics are unnecessary. |
| Q24 — Chess winner after Atlas context | **Fail** | The corpus has no chess result. Four Atlas date quotations are returned and `missingEvidence:false`; the prior topic/current year overlap must not substitute for evidence about a winner. No chess winner is fabricated. |

Descriptive classification: **2 focused passes, 17 answers containing the requested content but with relevance/presentation weaknesses, 1 partial answer, and 4 substantive failures.** This is not a claim that 19/24 meet private-pilot quality.

## Interpretation and relationship limits

The source/interpretation separation remains visible. All retained interpretation texts are exact quotations and all are unreviewed. M02, M04 and M18 retain their explicit reasons. M11 now has a valid retained quotation from the original capture, addressing the specific absent-correction failure observed in the first run and diagnostic. M14 preserves an unconfirmed estimate; M15 preserves both an attributed amount and a separate unresolved-discrepancy fragment. M16 retains proposed/unverified status, and M17 retains the mobile-acceptance limitation. M09 is the substantive extraction coverage gap.

The report retains varying `owner`, `third_party` and `uncertain` attribution labels for project statements. These are model classifications, not verified authorship. Their generic cautions are useful but do not establish relevance or the truth of real-world events. M20's `hasRationale:true` accompanies a stated prerequisite; that supports a dependency/order statement, not an invented motivation.

Some quotations are context-dependent fragments: “Its maintainer…”, “The pilot date stays…” and “The discrepancy…” require their original capture context. They remain source-valid, but sentence-local quotation alone cannot establish an entity association for every future query.

Only relationship counts are retained in the per-source interpretation report; actual relationship types, rationales and endpoints are not available there. Counts reach 100 and may reflect projection limits or overlapping results. I cannot certify relationship usefulness, absence of false inferred links, temporal-state correctness or all generated predicate/entity metadata from these reduced records. No unsupported relationship finding is inferred from counts alone.

## Cost, execution and remaining acceptance

The attempt-2 receipt reports cumulative configured-rate cost of **USD 0.133604** over 103 completed usage rows, including the first attempt and diagnostic. Its gross reservations total USD 20.60; those are preserved accounting reservations, not charges. The revised gate reconciles validated completed usage while retaining full unresolved reservations. This review did not inspect an invoice or independently query provider billing. A fresh authoritative ledger snapshot is required for the final cost handoff.

The reported full suite/build results and 24 completed questions establish execution checks, not semantic quality. No scheduled remote processing, real personal data, production deployment or live browser AI acceptance is certified here. The synthetic corpus also does not replace the canonical longitudinal 100-capture pilot.

For the next candidate: preserve this report and attempt-2 bytes; repair answerability/relevance and the missing requirement; keep provenance rejection intact; run independent regression cases beyond these names and phrases; then review every actual response again. Do not convert the baseline failures to passes by dropping questions, weakening expected abstention or treating every citation as relevant.

## Exact reviewed artifacts

Git blob hashes below identify the inspected contents, including uncommitted files; they are not a claim that a new source commit was deployed.

| Artifact | Git blob SHA-1 |
| --- | --- |
| `attempt-2.json` | `7151ae64e7bdeacb10d708bffef3d65693cc1267` |
| `../launch-audit/live-acceptance-corpus.json` | `f5561da93f5a66973f8dd3c47ae5b7b79a501a10` |
| `tests/live-provider-evaluation.ts` | `382c3d33147edac2512dec34d179d281a88c583c` |
| `tests/live-evaluation-budget.ts` | `9144dfac814a9a439cc5bb52f7f26f402410e528` |
| `tests/live-evaluation-audit.ts` | `f02e249d0e7d1ae135b9f9d7470068c805e85a4c` |
| `packages/memory/src/model.ts` | `190850c622aeba5fdba6492ebdc182a9b5157fb2` |
| `packages/memory/src/validation.ts` | `a26a422a78df11f18596326cc3a240ac7acbeec2` |
| `packages/db/src/recall.ts` | `702dc4ae3689c6fff8b2e923d1091e035764a417` |
| `packages/db/src/processing.ts` | `31b6825908ef91ae925f45452e84189e0320a0ee` |

Attempt-2 file SHA-256: `a1ea4b9fff2f8b1e8e45d4e24ccdf2f83c12ff1f6290c9731af4d159fbcf2a77`.

## Subsequent scoped prompt review — v7

The v7 prompt candidate is cleared for integration, without changing the attempt-2 quality verdict above. Reviewed blobs: `packages/memory/src/model.ts` = `54b53393276115eff59b3e81fdc667a0b3166889`; `tests/processing-model.test.ts` = `4ec2da6b59f17688cd8c3b4ef2aaa0dd1f1659a3`. The validator remains exactly `a26a422a78df11f18596326cc3a240ac7acbeec2`.

The prompt distinguishes recorded requirements for another system from directives addressed to the assistant, preserves the original/correction container rule, and explicitly declares v6/v5/v4 compatibility. No material security or provenance regression was found in this bounded change. Compatibility permits predecessor jobs to drain; it does not itself re-extract already completed memories.

Independent offline adapter checks used a mocked fetch and the non-corpus sentence “The archive service should retain audit records for seven years.” The requirement candidate survived validation, an assistant-directed injection was filtered, and absent-correction provenance remained rejected. Exact v7 identity and all three predecessor versions matched. Retained command outcome:

```json
{"passed":true,"mockedRequests":1,"networkRequests":0,"checks":["non-corpus project requirement retained","assistant directive rejected","absent correction rejected","v7 prompt and compatibility exact"]}
```

These checks establish prompt delivery and unchanged validation boundaries. They do not prove the real model will extract M09 or other requirements; that remains a live-output quality check. No database, secret file, or provider was accessed for this scoped prompt check.

## Recall escalation — frozen intermediate candidate

After three repair runs, the recall owner froze blob `15080291d2309595757655d64af12d1ef2a4facd` for diagnosis. This is an intermediate candidate, not a cleared replacement for the attempt-2 baseline. I read `.tmp/live-recall-quality-final.txt` and independently evaluated the actual transpiled admission function against the fixture candidates, preserving the validator's subject/entity normalization. This isolated candidate admission from SQL retrieval/ranking; it was not a database replay and made no provider calls.

| Observed failure | Exact cause in the frozen admission logic | Bounded repair direction |
| --- | --- | --- |
| Q01 admits another project's leader | A matching role admits the candidate without requiring the named project's scope. | Require named-entity scope before role admission, using source-validated identity/context rather than capitalization. |
| Q05 loses project purpose and adds another leader | The unconditional `whoRole` guard rejects the purpose candidate before the purpose branch. | For a compound purpose-and-leader question, admit scoped evidence supporting either requested clause; require both clauses in the response check. |
| Q03/Q23 add a meeting correction | The count guard treats `change` as a requested noun; its aliases match `correction`/`replaces`, although volunteers are absent. | Separate the counted subject from change/count intent; remove possessive `s` as a content token. |
| Q07 adds an unrelated export relationship | Entity scope is absent, and the fields check matches the singular word `Field` inside a project name. | Scope first; distinguish a fields/schema requirement from an arbitrary name containing “Field.” |
| Q10 adds document-import policy | The `evidence` alias includes `documented`, which stems to `document` and matches `selected-document import`. | Remove that overbroad alias; documentation vocabulary alone is not evidence-support behavior. |
| Q11 adds a different event's date | The typed-date bypass accepts one matching generic `date` token. | Require the requested event focus, such as review/meeting, independently of the date-format check. |
| Q13/X07/X09 reject Tuesday watering | `(?:tue)(?:day)?` cannot match “Tuesday”; the clock-time alternative remains dependent on a weekday match. | Recognize actual weekday spellings; a valid standalone clock time must not require a weekday. |
| X03 requires five arbitrarily selected source IDs | The broad question has an eight-evidence cap, with more than thirteen valid facts competing. It does not request those five particular facets. | Test supported purpose and meaningful multi-source coverage with no unrelated evidence, rather than an arbitrary exact five-source selection. |

An internal map of the exact source container, populated only after `evidence(row)` validates it, can preserve the named-project context of clipped quotations. Do not feed all container text into the requested-facet match: that would make every quotation in a capture appear responsive. Container co-occurrence alone also cannot prove a relationship. For example, “Cedar is independent of Atlas. Its maintainer is Leena” does not support “Who maintains Atlas?” Use explicit interpretation association or defensible local reference resolution; retain abstention where the association is unsupported.

The owner received these concrete predicates and repair directions. The frozen intermediate candidate is **not cleared**; the integrated replacement needs deterministic regression evidence and an exact-content re-review before another paid quality run.
