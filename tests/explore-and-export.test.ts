import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { CaptureRepository } from "@monolith/db";
import { ExportRepository } from "@monolith/db/export";
import { GraphRepository } from "@monolith/db/graph";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { NoteRelationshipRepository } from "@monolith/db/note-relationships";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel, riversideSources } from "@monolith/memory";
import { testPool } from "./db";

const pool = testPool();
const owner = "explore-export";
const model = fixtureModel();
const queued = new CaptureRepository(pool, {
  processingVersion: model.version,
});
const raw = new CaptureRepository(pool);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

async function note(repository: CaptureRepository, originalText: string) {
  return (
    await repository.create(owner, {
      originalText,
      capturedAt: "2026-03-03T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture.id;
}
async function linkedPair() {
  const first = await note(queued, riversideSources.call);
  const second = await note(queued, riversideSources.update);
  await new ProcessingRepository(pool, model).runBatch(owner);
  return [first, second] as const;
}

test("Explore lists the notes without interpretations beside interpreted ones", async () => {
  const [first, second] = await linkedPair();
  const unprocessed = await note(raw, "An unprocessed thought.");
  const projection = (await new GraphRepository(pool, "fixture").projection(
    owner,
  ))!;
  expect(projection.nodes.length).toBeGreaterThan(0);
  expect(projection.captures.map((c) => c.id)).toEqual([unprocessed]);
  expect(projection.clusters).toContainEqual({
    id: "captures",
    label: "Originals only",
    memoryIds: [],
    captureCount: 1,
  });
  expect(projection.captures.map((c) => c.id)).not.toContain(first);
  expect(projection.captures.map((c) => c.id)).not.toContain(second);
});

test("the structured export includes reviewed links that are no longer current", async () => {
  const [first, second] = await linkedPair();
  const relationships = new NoteRelationshipRepository(pool);
  const [link] = (await relationships.get(owner, first))!.relationships;
  await relationships.review(owner, first, link!.id, {
    decision: "confirm",
    noteVersion: 0,
    version: link!.version,
    basis: link!.basis,
    operationId: crypto.randomUUID(),
  });
  const exporter = new ExportRepository(pool);
  const before = JSON.parse(await exporter.snapshot(owner));
  expect(before.noteRelationships).toHaveLength(1);
  expect(before.noteRelationships[0].current).not.toBe(false);
  await queued.revise(owner, second, {
    text: "Nothing related any more.",
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  const after = JSON.parse(await exporter.snapshot(owner));
  expect(after.noteRelationshipReviews).toHaveLength(1);
  expect(after.noteRelationships).toEqual([
    expect.objectContaining({ id: link!.id, current: false }),
  ]);
  expect(JSON.stringify(after.noteRelationships)).not.toContain("August");
  expect(after.noteRelationships[0]).not.toHaveProperty("rationale");
  // Deleting a note removes the link and its history altogether.
  await new LifecycleRepository(pool).delete(owner, second);
  const gone = JSON.parse(await exporter.snapshot(owner));
  expect(gone.noteRelationships).toEqual([]);
  expect(gone.noteRelationshipReviews).toEqual([]);
});
