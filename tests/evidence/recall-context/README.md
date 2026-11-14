# Recall follow-up context (PR B)

## Problem

The Remember page sent `"Prior question (retrieval context): <prev>\nCurrent question: <q>"` as one
`question`. `RecallRepository.recall` used the whole string for the OR'd keyword query, entity matching,
the recency regex, the decide/personal/verification checks and the embedding. Scaffold words and the
previous question's keywords became search terms, and `/current/` matched the scaffold (recency boost).
The page also auto-enabled context after every answer.

## What changed

- `apps/api/src/memory-routes.ts`: `/api/recall` accepts an optional `context`
  (`z.string().trim().min(1).max(350)`, strict object). `question` (max 500) and plain-question
  requests are unchanged.
- `packages/db/src/recall.ts`: `recall(owner, question, limit, repositoryIds, context?)`.
  - Keyword tsquery, entity matching, specificity and every intent regex (recency, decide, personal
    pronoun, verification, first-name ambiguity, why) use only the current question.
  - Context keywords are a separate tsquery (`$7`): weight 0.05 in the score, a 0.2 term in the SQL
    pre-sort, and an admission signal only when the current question has no searchable terms
    (`numnode(websearch_to_tsquery(...)) = 0`, e.g. "why?").
  - Embedding: one `embed` call with `[context + " " + question, question]`. The combined vector
    ranks (0.55 semantic weight, unchanged). Admission by semantic >= 0.55 uses the current-question-only
    vector unless the question has no terms of its own, in which case the combined vector may admit.
  - Owner filtering, eligibility, rejection filtering and limits are untouched.
- `apps/web/src/RememberPage.tsx`: posts `{question, context}`; no scaffold text; removed the
  automatic `setContext(true)`. The checkbox starts off; once the user turns it on it stays on for
  the session (reset on revision change as before). "Retrieval context used" now lists prior and current question
  separately. The 350-character rule when context is on is unchanged.
- Tests: `tests/recall-context.test.ts` (new), `tests/browser/canonical-ui.spec.ts` (expects the new
  request shape and an unchecked-by-default checkbox), `tests/private-pilot-acceptance.ts` (request
  shape).

## Receipts

- `red.txt`: new tests on unmodified recall/route code: 4 of 7 fail (context rejected with 400, repository does
  not use or validate context). The keyword-only "does not retrieve prior topic" and scaffold/recency unit tests
  pass on main by construction (the extra argument is ignored; the old bug lived in the client-built string),
  so the red evidence for those is the API 400s. The eighth test (combined-embedding leakage) was added after
  the fix, from a probe showing the fixture model admitted Cedar memories at semantic 0.65-0.73 for unrelated
  questions when a single combined vector was used for admission.
- `green.txt`: `tests/recall-context.test.ts` after the fix, 8/8.
- `full-suite.txt`: `npx vitest run --testTimeout=60000 --hookTimeout=60000`, 28 files, 201 tests passed.
- Retrieval evaluation (`npm run test:retrieval`) before and after: identical, macroRecallAt8 1,
  macroPrecisionAt8 1, sourceAttributionAccuracy 1, passed; `retrieval-quality.json` had no diff.
- Browser: standard 76 passed, intelligence 10 passed, canonical 4 passed (includes the follow-up
  request-shape assertion). `npm run typecheck` and `npm run build` pass.

## Not verified

- Live-provider semantic behavior. Only the deterministic fixture model was exercised; real embeddings
  of "context + question" may behave differently, and the 0.55 threshold is unchanged.
- Quota/cost: a follow-up with context now sends two inputs to one `embed` call instead of one.
  Per-input metering was not inspected.
- `pilot` and `csp` Playwright configs were not run (they do not exercise follow-up context).
