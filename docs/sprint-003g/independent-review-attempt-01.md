# Sprint 003G independent review for candidate 01

Reviewed clean detached commit `5c94445e2943c0ba33eef3f48862343f11c5a52a`
against merged main `813548470c1380e0f94cf2fb3bd869617e3493a9`. The reviewer
did not implement these changes or read the sealed corpus, questions, answer
key, or raw output. Verification used separately authored synthetic cases and
disposable local PostgreSQL.

## Verified checks

- 152 of 152 tests passed across 12 files in the detached candidate on the
  isolated review database. The run covered raw and processed recall,
  context, direct identity, retrieval, review ordering, relationships,
  temporal recall, evidence guards, and synthesis.
- Eight independent probes against the detached candidate passed. They covered
  dates on a separate foreign assertion, dates on a foreign event mentioned
  in a requested entity's sentence, withdrawn dates, missing identifiers in
  a multi-identifier request, one-way denial on an independence request,
  historical third-party relationships, withdrawn dependencies, and an
  unassigned role.
- Pre-freeze PostgreSQL probes found the exact identifier and excluded prefix
  and suffix lookalikes and a foreign-owner match. They checked original and
  revised Unicode citation spans, rejected memory evidence, revision changes
  before and after worker processing, and deletion.
- Pre-freeze PostgreSQL probes returned both grounded edges and all three cited
  notes for an explicitly supported dependency trail. They excluded the
  reverse route and a real projected edge whose sources described two other
  projects. Rejecting a participating relationship removed the trail. Undo
  restored it, and editing the bridge invalidated it before reprocessing.

## Benchmark integrity

The 100-note script, corrected fixture, and historical integration evidence
match main. The live recall companion test now requires both sources already
listed for Q23, including an exact prior-plan quotation. This strengthens the
new regression against omission.

The holdout manifest commitment appears in commit
`11867590c80262231b7cc7c9f9ebaa1043a85419`, before the first production change
`0f5c6a9ae35ab5baeaf5cbfe55303b112ae9795f`. The runner interface reads notes and
questions. It has no answer-key argument and uses pinned local model files.
Its SHA-256 is
`7b88a4708be804c0eb163c6d9c120e81b1add7efd6b96777ac374113dc0f596b`.
The local embedding adapter SHA-256 is
`ae199541d98dfbaa92a7162d07909d78ffa9ddb8f1ce2d6cba2baefc72cc01b2`.
Git diff checks passed. The independent evaluator owns manifest verification,
sealed execution, and scoring.

The candidate runner checks tracked package changes. Clean detached worktrees
and pinned dependencies are also needed to constrain untracked files and
dependency drift. Job attempt and extraction counts do not establish that
every target note has an eligible passage. Node CPU and RSS exclude the
model subprocess and PostgreSQL. The database byte totals cover selected
owner rows and exclude storage for indexes.

## Open factual-support findings on candidate 01

- A budget review mention alone yields a complete response to a budget-value
  request. The note establishes that a review is needed.
- Asking which company acquired a project can yield a complete response from
  a note saying the project launched a company wiki. The lexical gate lets
  one of two meaningful terms admit a source without the requested predicate.
- Asking for a deployment date can yield a complete response from a note
  saying a deployment checklist was written in 2027. The standalone-year
  and event-topic checks do not bind the date to the event.
- Relative schedule wording like “next Monday” is cited verbatim. The answer
  leaves conversion to the calendar date unresolved.

This receipt supports the passed controls and identifies material limits of
candidate 01. Merge readiness requires closed findings and accepted blind
results on an independently verified candidate.
