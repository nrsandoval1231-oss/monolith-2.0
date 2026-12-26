import { afterAll, beforeAll, expect, test } from "vitest";
import type { MemoryExportDocument } from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { ExportRepository } from "@monolith/db/export";
import { GraphRepository } from "@monolith/db/graph";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import {
  NoteRelationshipConflictError,
  NoteRelationshipRepository,
} from "@monolith/db/note-relationships";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { fixtureModel, riversideSources } from "@monolith/memory";
import { testPool } from "./db";

const pool = testPool();
const owner = "note-projection-riverside";
const model = fixtureModel();
const captures = new CaptureRepository(pool, {
  processingVersion: model.version,
});
const jobs = new ProcessingRepository(pool, model);
const recall = new RecallRepository(pool, model);
const graph = new GraphRepository(pool, "fixture");
const notes = new NoteRelationshipRepository(pool);
const exporter = new ExportRepository(pool);

beforeAll(async () => {
  await migrate(pool);
  await pool.query("DELETE FROM users WHERE id=$1", [owner]);
});
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id=$1", [owner]);
  await pool.end();
});

test("Remember, Explore and JSON share current grounded links, rejection and deletion", async () => {
  const [{ capture: first }, { capture: second }] = await Promise.all([
    captures.create(owner, {
      originalText: riversideSources.call,
      capturedAt: "2026-03-03T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    }),
    captures.create(owner, {
      originalText: riversideSources.update,
      capturedAt: "2026-03-18T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    }),
  ]);
  expect(await jobs.runBatch(owner)).toBe(2);

  const project = () => recall.recall(owner, "Riverside utility service");
  const readExport = async () =>
    JSON.parse(await exporter.snapshot(owner)) as MemoryExportDocument;
  const [link] = (await notes.get(owner, first.id))!.relationships;
  expect(link).toBeDefined();
  const initial = (await graph.projection(owner))!;
  const edge = initial.edges.find((value) => value.id === link.id)!;
  expect(edge).toMatchObject({ grounded: true, status: "suggested" });
  expect(new Set(edge.evidence.map((passage) => passage.captureId))).toEqual(
    new Set([first.id, second.id]),
  );
  for (const passage of edge.evidence) {
    const text =
      passage.captureId === first.id ? first.originalText : second.originalText;
    expect(passage.noteVersion).toBe(0);
    expect(
      Array.from(text).slice(passage.spanStart, passage.spanEnd).join(""),
    ).toBe(passage.quote);
  }
  expect((await project()).relationships).toContainEqual(edge);
  expect(
    (await graph.projection(owner, { focus: edge.fromMemoryId }))?.edges,
  ).toContainEqual(edge);

  const rejectionOperation = crypto.randomUUID();
  const rejected = await notes.review(owner, first.id, link.id, {
    decision: "reject",
    noteVersion: 0,
    version: link.version,
    basis: link.basis,
    operationId: rejectionOperation,
  });
  expect(rejected).toMatchObject({
    id: link.id,
    status: "rejected",
    version: 1,
  });
  expect((await project()).relationships).toEqual([]);
  expect(
    (await graph.projection(owner, { focus: edge.fromMemoryId }))?.edges,
  ).toEqual([]);
  const rejectedExport = await readExport();
  expect(rejectedExport.noteRelationships).toMatchObject([
    { id: link.id, status: "rejected" },
  ]);
  expect(rejectedExport.noteRelationshipReviews).toMatchObject([
    { relationship_id: link.id, decision: "reject" },
  ]);
  expect(JSON.stringify(rejectedExport)).not.toContain(rejectionOperation);

  await expect(
    notes.review(owner, second.id, link.id, {
      decision: "confirm",
      noteVersion: 0,
      version: 1,
      basis: link.basis,
      operationId: crypto.randomUUID(),
    }),
  ).rejects.toBeInstanceOf(NoteRelationshipConflictError);

  // Before the remediation, confirm could supersede a rejection directly.
  // Its subsequent undo restored a rejection without an available undo action.
  await pool.query(
    `INSERT INTO note_relationship_reviews(owner_id,relationship_id,version,operation_id,capture_id,note_version,requested_basis,decision,status,basis)
     VALUES($1,$2,2,gen_random_uuid(),$3,0,$4,'confirm','accepted',$4),
           ($1,$2,3,gen_random_uuid(),$3,0,$4,'undo','rejected',NULL)`,
    [owner, link.id, first.id, link.basis],
  );
  for (const { id } of [first, second]) {
    expect(await notes.get(owner, id)).toEqual({
      noteVersion: 0,
      relationships: [],
    });
    expect(await notes.getRejected(owner, id)).toMatchObject({
      relationships: [
        { id: link.id, status: "rejected", version: 3, canUndo: true },
      ],
      nextCursor: null,
    });
  }
  expect((await project()).relationships).toEqual([]);
  expect((await graph.projection(owner))?.edges).toEqual([]);
  expect(
    await notes.review(owner, second.id, link.id, {
      decision: "undo",
      noteVersion: 0,
      version: 3,
      basis: link.basis,
      operationId: crypto.randomUUID(),
    }),
  ).toMatchObject({ status: "suggested", version: 4 });
  expect((await project()).relationships).toContainEqual(edge);
  expect((await graph.projection(owner))?.edges).toContainEqual(edge);
  expect((await graph.projection("another-owner"))?.edges).toEqual([]);
  expect(
    (
      JSON.parse(
        await exporter.snapshot("another-owner"),
      ) as MemoryExportDocument
    ).noteRelationshipReviews,
  ).toEqual([]);

  await captures.revise(owner, second.id, {
    text: riversideSources.revisedUpdate,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect((await project()).relationships).toEqual([]);
  expect((await graph.projection(owner))?.edges).toEqual([]);
  // The reviewed link is kept for its history, marked as no longer current.
  expect((await readExport()).noteRelationships).toMatchObject([
    { id: link.id, current: false },
  ]);
  expect(await jobs.runBatch(owner)).toBe(1);
  const [current] = (await notes.get(owner, second.id))!.relationships;
  expect(current.id).toBe(link.id);
  expect((await graph.projection(owner))?.edges[0].evidence).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        captureId: second.id,
        noteVersion: 1,
        quote: expect.stringContaining("September"),
      }),
    ]),
  );

  await new LifecycleRepository(pool).delete(owner, second.id);
  expect((await project()).relationships).toEqual([]);
  expect((await graph.projection(owner))?.edges).toEqual([]);
  const deletedExport = await readExport();
  expect(deletedExport.noteRelationships).toEqual([]);
  expect(deletedExport.noteRelationshipReviews).toEqual([]);
});
