import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { RecallRepository } from "@monolith/db/recall";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { testPool } from "./db";

const pool = testPool();
const owner = "owner-correction";
const captures = new CaptureRepository(pool);
const lifecycle = new LifecycleRepository(pool);
const recall = new RecallRepository(pool, null);
const app = createApp(
  captures,
  parseConfig({
    NODE_ENV: "development",
    AUTH_MODE: "development",
    DEV_USER_ID: owner,
    APP_ORIGIN: "http://localhost:5173",
    DATABASE_URL: "postgresql://unused/db",
  }),
);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

const original = "The turbine inspection is booked for Monday.";
async function note(text = original, who = owner) {
  return (
    await captures.create(who, {
      originalText: text,
      capturedAt: "2026-03-03T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture.id;
}
const correct = (id: string, text: string, expectedVersion = 0, who = owner) =>
  lifecycle.correct(who, id, {
    text,
    expectedVersion,
    idempotencyKey: crypto.randomUUID(),
  });
const edit = (id: string, text: string, expectedVersion = 0) =>
  captures.revise(owner, id, {
    text,
    expectedVersion,
    operationId: crypto.randomUUID(),
  });
const post = (id: string, body: unknown) =>
  app.request(`/api/captures/${id}/corrections`, {
    method: "POST",
    headers: {
      Origin: "http://localhost:5173",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
const passages = async (question: string, who = owner) =>
  (await recall.recall(who, question)).directPassages ?? [];

test("history says which note version each correction was made for", async () => {
  const id = await note();
  await correct(id, "It moved to Friday.");
  await edit(id, original + " Bring the ladder.");
  const history = await (
    await app.request(`/api/captures/${id}/corrections`)
  ).json();
  expect(history.noteVersion).toBe(1);
  expect(history.corrections[0].noteVersion).toBe(0);
});

test("an earlier correction is recorded again for the current version, once, and only for the version shown", async () => {
  const id = await note();
  await correct(id, "It moved to Friday.");
  await edit(id, original + " Bring the ladder.");
  // An edit never reapplies the correction by itself.
  expect(
    (await passages("turbine inspection")).map((p) => p.quote),
  ).not.toContain("It moved to Friday.");
  const input = {
    text: "It moved to Friday.",
    expectedVersion: 1,
    noteVersion: 1,
    idempotencyKey: crypto.randomUUID(),
  };
  // The note moved on since it was read.
  expect((await post(id, { ...input, noteVersion: 0 })).status).toBe(409);
  const first = await post(id, input);
  expect(first.status).toBe(201);
  const replay = await post(id, input);
  expect(await replay.json()).toEqual(await first.clone().json());
  const { rows } = await pool.query(
    "SELECT version,note_version,text FROM corrections ORDER BY version",
  );
  expect(rows).toEqual([
    { version: 1, note_version: 0, text: "It moved to Friday." },
    { version: 2, note_version: 1, text: "It moved to Friday." },
  ]);
});

test("a current correction is searchable, labelled, and the superseded passage is marked", async () => {
  const id = await note();
  const written = await correct(id, "Actually the visit moved to Friday.");
  // Found by words only the correction holds.
  const byCorrection = await passages("Friday");
  expect(byCorrection).toEqual([
    expect.objectContaining({
      captureId: id,
      correctionId: written!.id,
      quote: "Actually the visit moved to Friday.",
      spanStart: 0,
    }),
  ]);
  expect(byCorrection[0]!.hasOwnerCorrection).toBeUndefined();
  // Found by words only the note holds: the correction comes with it.
  const byNote = await passages("turbine inspection Monday");
  expect(byNote).toEqual([
    expect.objectContaining({ correctionId: written!.id }),
    expect.objectContaining({
      captureId: id,
      quote: original,
      hasOwnerCorrection: true,
    }),
  ]);
  expect(byNote[1]!.correctionId).toBeUndefined();
});

test("earlier, cleared, deleted and foreign corrections are never returned", async () => {
  const stale = await note();
  await correct(stale, "Actually Friday.");
  await edit(stale, original + " Bring the ladder.");
  const cleared = await note("The compressor service is Tuesday.");
  await correct(cleared, "Actually Friday.");
  await correct(cleared, "", 1);
  const gone = await note("The boiler check is Wednesday.");
  await correct(gone, "Actually Friday.");
  await lifecycle.delete(owner, gone);
  const theirs = await note("A foreign note.", "someone-else");
  await correct(theirs, "Actually Friday.", 0, "someone-else");
  expect(await passages("Friday")).toEqual([]);
  expect((await passages("turbine"))[0]!.hasOwnerCorrection).toBeUndefined();
});

test("passages carry the save date of the cited revision", async () => {
  const id = await note();
  const revision = await edit(id, "The turbine inspection is Friday.");
  const [passage] = await passages("turbine");
  expect(passage).toMatchObject({
    capturedAt: "2026-03-03T12:00:00.000Z",
    savedAt: revision!.createdAt,
  });
});
