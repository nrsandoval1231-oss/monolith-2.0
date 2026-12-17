import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  CandidateInput,
  OwnerModel,
  ProcessingSource,
} from "@monolith/contracts";
import { CaptureRepository } from "../packages/db/src/captures";
import { ProcessingRepository } from "../packages/db/src/processing";
import { RecallRepository } from "../packages/db/src/recall";
import { migrate } from "../packages/db/src/migrate";
import { testPool } from "./db";

// Extraction may name one project two ways: "Atlas" in one note, "Atlas pilot" in the next.
// The labels on N3, N4, N5 and N7 follow the ones retained from the 2026-12-17 live evaluation.
type Note = {
  id: string;
  text: string;
  kind: CandidateInput["kind"];
  subject: string;
  predicate: string;
  entities: string[];
};
const notes: Note[] = [
  {
    id: "N1",
    text: "Atlas pilot is initially planned for twelve volunteers on November 20, 2026.",
    kind: "event",
    subject: "Atlas pilot",
    predicate: "is planned for",
    entities: ["Atlas"],
  },
  {
    id: "N2",
    text: "Atlas review meeting is scheduled for Thursday, November 12, 2026.",
    kind: "event",
    subject: "Atlas review meeting",
    predicate: "is scheduled for",
    entities: ["Atlas"],
  },
  {
    id: "N3",
    text: "Correction to the Atlas review meeting: Friday, November 13, 2026 replaces Thursday, November 12.",
    kind: "event",
    subject: "Atlas review meeting",
    predicate: "rescheduled to",
    entities: ["Atlas review meeting"],
  },
  {
    id: "N4",
    text: "Mira reports the Atlas pilot budget is 400 dollars. This is her estimate, not a confirmed budget.",
    kind: "project",
    subject: "Atlas pilot",
    predicate: "budget estimate from Mira",
    entities: ["Atlas pilot", "Mira"],
  },
  {
    id: "N5",
    text: "Omar reports the Atlas pilot budget is 650 dollars. The discrepancy with Mira has not been resolved.",
    kind: "project",
    subject: "Atlas pilot",
    predicate: "budget reported by Omar",
    entities: ["Atlas pilot", "Omar", "Mira"],
  },
  {
    id: "N6",
    text: "Atlas maintainer is Leena Moss.",
    kind: "relationship",
    subject: "Atlas",
    predicate: "maintainer",
    entities: ["Atlas", "Leena Moss"],
  },
  {
    id: "N7",
    text: "Atlas milestone: prepare a consent script before the November 20 pilot.",
    kind: "goal",
    subject: "Atlas",
    predicate: "has milestone",
    entities: ["Atlas"],
  },
  // A different product whose proper name merely starts with the same word.
  {
    id: "N8",
    text: "Atlas Air signed a catering contract worth 900 dollars.",
    kind: "fact",
    subject: "Atlas Air",
    predicate: "signed contract",
    entities: ["Atlas Air"],
  },
  {
    id: "N9",
    text: "The Atlas freight desk opens at 07:30 every weekday.",
    kind: "fact",
    subject: "Atlas freight desk",
    predicate: "opening time",
    entities: ["Atlas freight desk"],
  },
];
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const model: OwnerModel = {
  mode: "fixture",
  model: "entity-names-v1",
  embeddingModel: "entity-names-v1",
  dimensions: 2,
  version: "entity-names-v1",
  async extract(_owner: string, source: ProcessingSource) {
    const note = notes.find((item) => item.text === source.originalText)!;
    return {
      candidates: [
        {
          kind: note.kind,
          source: "capture" as const,
          start: 0,
          end: note.text.length,
          subject: note.subject,
          predicate: note.predicate,
          value: note.text,
          entities: note.entities,
          temporal: "current" as const,
          attribution: "owner" as const,
          confidence: 0.99,
          durable: true,
          rationale: false,
        },
      ],
      usage,
    };
  },
  // Orthogonal vectors: only names and keywords may decide these answers.
  async embed(_owner: string, texts: string[]) {
    return {
      vectors: texts.map((text) =>
        notes.some((note) => note.text === text) ? [1, 0] : [0, 1],
      ),
      usage,
    };
  },
};

const pool = testPool();
const owner = "recall-entity-names-owner";
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
  const captures = new CaptureRepository(pool, {
    processingVersion: model.version,
  });
  for (const [index, note] of notes.entries())
    await captures.create(owner, {
      originalText: note.text,
      capturedAt: `2026-10-${String(index + 1).padStart(2, "0")}T12:00:00Z`,
      idempotencyKey: crypto.randomUUID(),
    });
  const processor = new ProcessingRepository(pool, model);
  for (let attempt = 0; attempt < 20; attempt++)
    if (!(await processor.runBatch(owner, 2))) break;
  const stored = await pool.query(
    "SELECT count(*)::int AS n FROM memories WHERE owner_id=$1",
    [owner],
  );
  expect(stored.rows[0].n).toBe(notes.length);
});
afterAll(() => pool.end());

async function ask(question: string) {
  const result = await new RecallRepository(pool, model).recall(
    owner,
    question,
  );
  return {
    result,
    ids: result.evidence
      .map((e) => notes.find((note) => note.text === e.quote)!.id)
      .sort(),
  };
}

test.each([
  // Asked by the short name, stored under the longer one.
  ["What is the confirmed Atlas budget?", ["N4", "N5"]],
  // Asked by the longer name, stored under the short one.
  ["What must happen before the Atlas pilot?", ["N7"]],
  // The longer name is itself the topic of a date question.
  ["What is the latest Atlas review meeting date?", ["N2", "N3"]],
  ["When is the Atlas review meeting?", ["N2", "N3"]],
  ["When is the Atlas pilot?", ["N1", "N7"]],
])("a descriptive name and its short form meet: %s", async (question, ids) => {
  const answer = await ask(question);
  expect(answer.ids).toEqual(ids);
  expect(answer.result.missingEvidence).toBe(
    question.includes("confirmed"), // both amounts are quoted, neither is confirmed
  );
});

test.each([
  // The project has a maintainer; its freight desk does not.
  ["Who maintains the Atlas freight desk?", []],
  ["What colour is the Atlas review meeting room?", []],
  ["What is the Atlas pilot phone number?", []],
  // A longer proper name is a different thing, in both directions.
  ["Who maintains Atlas Air?", []],
  ["What contract did Atlas sign?", []],
  ["What contract did Atlas Air sign?", ["N8"]],
  ["Who maintains Atlas?", ["N6"]],
])("distinct things stay apart: %s", async (question, ids) => {
  expect((await ask(question)).ids).toEqual(ids);
});

test("a descriptive name is not reported as a second entity with the same name", async () => {
  const { result } = await ask("When is the Atlas review meeting?");
  expect(result.uncertainties.join(" ")).not.toContain(
    "may refer to different people or entities",
  );
});
