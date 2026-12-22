import { afterAll, beforeAll, expect, it } from "vitest";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { RecallRepository } from "../packages/db/src/recall";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { testPool } from "./db";

const pool = testPool();
const capture = new CaptureRepository(pool);
const recall = new RecallRepository(pool, null);
const owner = crypto.randomUUID();
const otherOwner = crypto.randomUUID();

beforeAll(async () => {
  await migrate(pool);
});
afterAll(async () => {
  try {
    await pool.query("DELETE FROM users WHERE id=ANY($1::text[])", [
      [owner, otherOwner],
    ]);
  } finally {
    await pool.end();
  }
});

async function save(id: string, originalText: string) {
  return (
    await capture.create(id, {
      originalText,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture;
}

it("finds exact current Markdown without extraction and fences deletion and owners", async () => {
  const note = await save(
    owner,
    "# Relay memo\n\nPrototype Axiom-74 is awaiting sign-off.",
  );
  await save(
    otherOwner,
    "# Relay memo\n\nAxiom-74 is unrelated private evidence.",
  );
  const original = await recall.recall(owner, "Where is Axiom-74?");
  expect(original.evidence).toEqual([]);
  expect(original.directPassages).toHaveLength(1);
  expect(original.directPassages![0]).toMatchObject({
    captureId: note.id,
    quote: "Prototype Axiom-74 is awaiting sign-off.",
    noteVersion: 0,
  });
  const revision =
    "🧪 Relay memo\n\nPrototype Nimbus-92 superseded the old design.";
  await capture.revise(owner, note.id, {
    text: revision,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect(
    (await recall.recall(owner, "Where is Axiom-74?")).directPassages,
  ).toEqual([]);
  const latest = (await recall.recall(owner, "Where is Nimbus-92?"))
    .directPassages![0]!;
  expect(latest.noteVersion).toBe(1);
  expect([...revision].slice(latest.spanStart, latest.spanEnd).join("")).toBe(
    latest.quote,
  );
  await new LifecycleRepository(pool).delete(owner, note.id);
  expect(
    (await recall.recall(owner, "Where is Nimbus-92?")).directPassages,
  ).toEqual([]);
});

it("retains PostgreSQL English stemming matches in exact source text", async () => {
  const note = await save(
    owner,
    "# Maintenance\n\n🛠️ The turbine needs maintenance before winter.",
  );
  const result = await recall.recall(owner, "Find turbines");
  expect(result.directPassages).toHaveLength(1);
  const passage = result.directPassages![0]!;
  expect(passage.captureId).toBe(note.id);
  expect(
    [...note.originalText].slice(passage.spanStart, passage.spanEnd).join(""),
  ).toBe(passage.quote);
  expect(passage.quote).toContain("The turbine needs maintenance");
});
