import assert from "node:assert/strict";
import test from "node:test";
import {
  createRetriever,
  retrievalArms,
} from "./sprint-004-original-retrieval.mjs";
import { scoreRankings } from "./sprint-004-original-retrieval-score.mjs";

test("original note ranking uses only question text and source text", async () => {
  const notes = [
    { id: "n1", title: "Amber House", body: "A red door." },
    { id: "n2", title: "Amber House", body: "Maps are kept here." },
    { id: "n3", title: "Blue Room", body: "Books are stored here." },
  ];
  const retrieve = createRetriever(notes, [
    [1, 0],
    [1, 0],
    [0, 1],
  ]);
  const result = await retrieve(
    "What maps does Amber House keep?",
    async (queries) => {
      assert.ok(queries.every((q) => typeof q === "string"));
      return queries.map(() => [1, 0]);
    },
  );
  assert.deepEqual(result.lexical, ["n2", "n1"]);
  assert.deepEqual(result.dense, ["n1", "n2", "n3"]);
  assert.deepEqual(result.hybrid, ["n1", "n2", "n3"]);
  assert.throws(
    () => createRetriever(notes, [[], [], []]),
    /Invalid note vectors/u,
  );
  assert.throws(
    () => createRetriever(notes, [[1, 0], [1], [0, 1]]),
    /Invalid note vectors/u,
  );
  await assert.rejects(
    () => retrieve("What maps does Amber House keep?", async () => [[0, 0]]),
    /Invalid query embeddings/u,
  );
});

test("scores complete source sets and multi source questions at fixed depths", () => {
  const notes = Array.from({ length: 6 }, (_, i) => ({ id: "n" + (i + 1) }));
  const questions = [{ id: "q1" }, { id: "q2" }];
  const judgments = [
    { id: "q1", requiredSourceNoteIds: ["n1", "n6"] },
    { id: "q2", requiredSourceNoteIds: ["n2"] },
  ];
  const rankings = {
    schema: "monolith.sprint-004.retrieval.v1",
    arms: retrievalArms,
    rows: retrievalArms.flatMap((config) => [
      { questionId: "q1", config, ranked: notes.map((n) => n.id) },
      { questionId: "q2", config, ranked: ["n2"] },
    ]),
  };
  const result = scoreRankings(rankings, notes, questions, judgments).dense;
  assert.deepEqual(result.all.k5, {
    recovered: 2,
    complete: 1,
    macroRecall: 0.75,
  });
  assert.deepEqual(result.multi.k5, {
    recovered: 1,
    complete: 0,
    macroRecall: 0.5,
  });
  assert.deepEqual(result.all.k10, {
    recovered: 3,
    complete: 2,
    macroRecall: 1,
  });
  assert.throws(
    () => scoreRankings(rankings, notes, questions, judgments.slice(1)),
    /Invalid judgments/,
  );
  assert.throws(
    () => scoreRankings({ ...rankings, rows: [] }, notes, questions, judgments),
    /Incomplete ranking arm/u,
  );
  assert.throws(
    () =>
      scoreRankings(
        {
          ...rankings,
          rows: rankings.rows.filter((row) => row.config === "dense"),
        },
        notes,
        questions,
        judgments,
      ),
    /Incomplete ranking arm/u,
  );
});
