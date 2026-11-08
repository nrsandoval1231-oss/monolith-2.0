import type { Pool } from "pg";
import { RecallRepository } from "../packages/db/src/recall";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { seedRetrieval } from "./retrieval-fixtures";
export const evaluationCases = [
  {
    name: "exact factual recall",
    question: "Who works at Cedar Labs?",
    relevant: [4],
  },
  {
    name: "semantic paraphrase",
    question: "Which visual style do I favor?",
    relevant: [3],
  },
  {
    name: "multi-memory project decisions",
    question: "What did we decide Monolith should become, and why?",
    relevant: [0, 1, 2],
  },
  {
    name: "historical changes",
    question: "What changed about Monolith since the earlier direction?",
    relevant: [0, 1],
  },
  {
    name: "contradictory statements",
    question: "What database did we decide Cedar should use?",
    relevant: [6, 7],
  },
  {
    name: "ambiguous entity names",
    question: "Where does Alex work?",
    relevant: [4, 5],
  },
  {
    name: "missing information",
    question: "What is my favorite dinosaur?",
    relevant: [],
  },
] as const;
export async function evaluateRetrieval(pool: Pool, seed = seedRetrieval) {
  const owner = "evaluation-" + crypto.randomUUID();
  try {
    const { model, captures } = await seed(pool, owner);
    const repo = new RecallRepository(pool, model);
    const cases = [];
    for (const test of evaluationCases) {
      const response = await repo.recall(owner, test.question, 8);
      const expected = new Set(test.relevant.map((i) => captures[i]!.id));
      const retrieved = new Set(response.evidence.map((m) => m.captureId));
      const hit = [...expected].filter((id) => retrieved.has(id)).length;
      let attribution = 0;
      for (const m of response.evidence) {
        const source = captures.find((c) => c.id === m.captureId);
        if (
          source &&
          Array.from(source.originalText)
            .slice(m.spanStart, m.spanEnd)
            .join("") === m.quote
        )
          attribution++;
      }
      cases.push({
        name: test.name,
        question: test.question,
        expected: expected.size,
        returned: retrieved.size,
        hits: hit,
        recallAt8: expected.size ? hit / expected.size : null,
        precisionAt8: retrieved.size
          ? hit / retrieved.size
          : expected.size
            ? 0
            : 1,
        sourceAttribution: response.evidence.length
          ? attribution / response.evidence.length
          : 1,
        missingEvidence: response.missingEvidence,
      });
    }
    const deleted = captures[1]!.id;
    await new LifecycleRepository(pool).delete(owner, deleted);
    const after = await repo.recall(owner, "Monolith");
    const foreign = await repo.recall("foreign-" + owner, "Monolith");
    const recalls = cases.flatMap((c) =>
      c.recallAt8 === null ? [] : [c.recallAt8],
    );
    const recallAt8 = recalls.reduce((a, b) => a + b, 0) / recalls.length;
    const precisionAt8 =
      cases.reduce((a, c) => a + c.precisionAt8, 0) / cases.length;
    const attribution =
      cases.reduce((a, c) => a + c.sourceAttribution, 0) / cases.length;
    return {
      schemaVersion: 1,
      mode: "deterministic-fixture",
      scope:
        "Nine synthetic sources; real durable processing pipeline and persisted hybrid retrieval. Not live-model quality.",
      k: 8,
      cases,
      metrics: {
        macroRecallAt8: recallAt8,
        macroPrecisionAt8: precisionAt8,
        sourceAttributionAccuracy: attribution,
      },
      security: {
        deletedExcluded: !after.evidence.some((m) => m.captureId === deleted),
        ownerIsolated: foreign.evidence.length === 0,
      },
      thresholds: {
        macroRecallAt8: 1,
        macroPrecisionAt8: 0.8,
        sourceAttributionAccuracy: 1,
      },
      passed:
        recallAt8 >= 1 &&
        precisionAt8 >= 0.8 &&
        attribution === 1 &&
        !after.evidence.some((m) => m.captureId === deleted) &&
        foreign.evidence.length === 0,
    };
  } finally {
    await pool.query("DELETE FROM users WHERE id=$1", [owner]);
  }
}
