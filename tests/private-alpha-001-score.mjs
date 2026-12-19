import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildCorpus } from "./private-alpha-001-corpus.mjs";

const corpus = buildCorpus();
const notes = new Map(corpus.memories.map((note) => [note.id, note]));
const questions = new Map(
  corpus.questions.map((question) => [question.id, question]),
);

function validateCorpus() {
  assert.equal(notes.size, 100);
  assert.equal(
    new Set(corpus.memories.map((note) => note.originalText.trim())).size,
    100,
  );
  assert.equal(questions.size, 40);
  for (const [index, note] of corpus.memories.entries()) {
    assert.equal(note.id, `SYN${String(index + 1).padStart(3, "0")}`);
    assert.ok(
      Number.isFinite(Date.parse(note.capturedAt)) && note.originalText.trim(),
    );
  }
  for (const question of questions.values()) {
    assert.ok(question.question.trim() && question.expectedAnswer.trim());
    assert.ok(
      question.forbiddenSources.every(
        (id) => notes.has(id) && !question.expectedSources.includes(id),
      ),
    );
    assert.deepEqual(
      question.evidence.map(({ sourceId }) => sourceId),
      question.expectedSources,
    );
    for (const { sourceId, quote } of question.evidence)
      assert.ok(notes.get(sourceId)?.originalText.includes(quote));
  }
  const { edit, delete: deletion } = corpus.lifecycle;
  assert.ok(
    notes.get(edit.sourceId).originalText.includes(edit.forbiddenCurrentText),
  );
  assert.ok(!edit.replacement.includes(edit.forbiddenCurrentText));
  assert.deepEqual(
    corpus.memories
      .filter((note) => note.originalText.includes(deletion.marker))
      .map(({ id }) => id),
    [deletion.sourceId],
  );
  assert.ok(
    notes
      .get(deletion.survivingSourceId)
      .originalText.includes(deletion.survivingMarker),
  );
}

function score(observations) {
  assert.ok(
    Array.isArray(observations),
    "Supply an array of reviewed observations.",
  );
  const byId = new Map();
  for (const observation of observations) {
    assert.ok(
      questions.has(observation.id) && !byId.has(observation.id),
      `Unknown or repeated question ${observation.id}`,
    );
    assert.ok(
      ["pass", "partial", "fail", "error"].includes(observation.judgment),
    );
    assert.equal(typeof observation.abstained, "boolean");
    assert.ok(Array.isArray(observation.citations));
    byId.set(observation.id, observation);
  }
  const rows = [...questions.values()].map((question) => {
    const observation = byId.get(question.id);
    const answerable = question.expectedSources.length > 0;
    if (!observation)
      return {
        id: question.id,
        category: question.category,
        answerable,
        result: "missing",
      };
    const badCitations = observation.citations.filter(
      ({ sourceId, quote, revision }) =>
        question.forbiddenSources.includes(sourceId) ||
        revision !== 0 ||
        typeof quote !== "string" ||
        !quote.trim() ||
        !notes.get(sourceId)?.originalText.includes(quote),
    ).length;
    const citedIds = new Set(
      observation.citations.map(({ sourceId }) => sourceId),
    );
    const allRequired = question.expectedSources.every((id) =>
      citedIds.has(id),
    );
    // A qualified answer can cite evidence, and so can an explanation of why a requested value is unknown.
    const ungroundedAbstention =
      answerable && observation.abstained && observation.citations.length === 0;
    const answeredUnsupported = !answerable && !observation.abstained;
    const result =
      observation.judgment === "error"
        ? "error"
        : badCitations || ungroundedAbstention || answeredUnsupported
          ? "fail"
          : observation.judgment === "pass" && !allRequired
            ? "partial"
            : observation.judgment;
    return {
      id: question.id,
      category: question.category,
      answerable,
      result,
      badCitations,
      allRequired,
    };
  });
  const count = (result) => rows.filter((row) => row.result === result).length;
  return {
    expected: questions.size,
    observed: byId.size,
    pass: count("pass"),
    partial: count("partial"),
    fail: count("fail"),
    error: count("error"),
    missing: count("missing"),
    invalidCitations: rows.reduce(
      (sum, row) => sum + (row.badCitations ?? 0),
      0,
    ),
    answerableWithAllRequiredSources: rows.filter(
      (row) =>
        row.answerable &&
        row.allRequired &&
        row.result !== "fail" &&
        row.result !== "error",
    ).length,
    correctAbstentions: rows.filter(
      (row) => !row.answerable && row.result === "pass",
    ).length,
    expectedAbstentions: rows.filter((row) => !row.answerable).length,
    rows,
  };
}

function selfTest() {
  const expected = corpus.questions.map((question) => ({
    id: question.id,
    judgment: "pass",
    abstained: !question.expectedSources.length,
    citations: question.evidence.map((citation) => ({
      ...citation,
      revision: 0,
    })),
  }));
  assert.equal(score(expected).pass, 40);
  assert.equal(score(expected.slice(1)).missing, 1);
  const changedQuote = {
    ...expected[0],
    citations: [
      { ...expected[0].citations[0], quote: "a fact absent from the note" },
    ],
  };
  assert.equal(score([changedQuote]).invalidCitations, 1);
  assert.equal(score([{ ...expected[0], citations: [] }]).partial, 1);
  assert.equal(
    score([{ ...expected[0], abstained: true, citations: [] }]).fail,
    1,
  );
  assert.equal(score([{ ...expected[0], abstained: true }]).pass, 1);
  assert.equal(
    score([
      { ...expected[0], judgment: "error", abstained: true, citations: [] },
    ]).error,
    1,
  );
  const unsupported = expected.find((observation) => observation.abstained);
  assert.equal(score([{ ...unsupported, abstained: false }]).fail, 1);
  const citedAbstention = {
    ...unsupported,
    id: "Q008",
    citations: [
      {
        sourceId: "SYN017",
        revision: 0,
        quote: "No booking number appears in her note.",
      },
    ],
  };
  assert.equal(score([citedAbstention]).correctAbstentions, 1);
  assert.throws(() => score([expected[0], expected[0]]), /repeated/);
}

validateCorpus();
const [mode = "--check", path] = process.argv.slice(2);
if (mode === "--check" || mode === "--self-test") {
  if (mode === "--self-test") selfTest();
  console.log(
    `${notes.size} unique synthetic notes, ${questions.size} reviewed-question labels, ${corpus.questions.filter((question) => !question.expectedSources.length).length} required abstentions; offline ${mode.slice(2)} passed.`,
  );
} else if (mode === "--export") {
  console.log(JSON.stringify(corpus, null, 2));
} else if (mode === "--score" && path) {
  console.log(
    JSON.stringify(score(JSON.parse(await readFile(path, "utf8"))), null, 2),
  );
} else {
  throw new Error(
    "Use --check, --self-test, --export or --score <observations.json>.",
  );
}
