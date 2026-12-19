import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { ExportRepository } from "@monolith/db/export";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { GraphRepository } from "@monolith/db/graph";
import { fixtureModel, fixtureSources } from "@monolith/memory";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { testPool } from "./db";

const pool = testPool();
const repo = new CaptureRepository(pool);
const owner = "sprint-owner";
const origin = "http://localhost:5173";
const app = (id = owner) =>
  createApp(
    repo,
    parseConfig({
      NODE_ENV: "development",
      AUTH_MODE: "development",
      DEV_USER_ID: id,
      APP_ORIGIN: origin,
      DATABASE_URL: "postgresql://unused/db",
    }),
  );
const api = app();
const headers = { Origin: origin, "Content-Type": "application/json" };
const body = (
  originalText: string,
  capturedAt = "2026-03-03T12:00:00.000Z",
) => ({ originalText, capturedAt, idempotencyKey: crypto.randomUUID() });
const edit = (text: string, expectedVersion: number) => ({
  text,
  expectedVersion,
  operationId: crypto.randomUUID(),
});
const post = (path: string, input: unknown) =>
  api.request(path, { method: "POST", headers, body: JSON.stringify(input) });

beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

test("Riverside journeys retain the original and expose only current text in keyword results", async () => {
  const march3 = body(
    "Riverside call with Jo. Utility service slipped. May need 5–10 MW of temporary power by June. No commitment.",
  );
  const march18 = body(
    "Riverside update. Jo says utility service is now expected in August. Temporary power is still an option.",
    "2026-03-18T12:00:00.000Z",
  );
  const april2 = body(
    "Jo at the neighborhood garden wants five volunteers for Saturday.",
    "2026-04-02T12:00:00.000Z",
  );
  const ids: string[] = [];
  for (const input of [march3, march18, april2]) {
    const response = await post("/api/captures", input);
    expect(response.status, await response.clone().text()).toBe(201);
    ids.push((await response.json()).capture.id);
  }
  const path = "/api/captures/" + ids[1];
  const next = edit(march18.originalText.replace("August", "September"), 0);
  const response = await post(path + "/revisions", next);
  expect(response.ok, await response.clone().text()).toBe(true);
  expect(await (await post(path + "/revisions", next)).json()).toEqual(
    await response.json(),
  );
  expect(
    (await post(path + "/revisions", { ...next, text: "Changed retry" }))
      .status,
  ).toBe(409);
  expect((await (await api.request(path)).json()).capture).toMatchObject({
    originalText: march18.originalText,
    currentText: next.text,
    capturedAt: march18.capturedAt,
    noteVersion: 1,
  });
  const list = async (query: string) =>
    (await (await api.request("/api/captures?q=" + query)).json()).captures;
  expect(
    (await list("Riverside")).map((capture: { id: string }) => capture.id),
  ).toEqual([ids[1], ids[0]]);
  expect(await list("August")).toHaveLength(0);
  expect(await list("September")).toHaveLength(1);
  expect(await list("Jo")).toHaveLength(3);
  expect(
    (await (await api.request(path + "/revisions/0")).json()).revision,
  ).toMatchObject({ text: march18.originalText });
  expect(
    (await (await api.request(path + "/revisions")).json()).revisions,
  ).toHaveLength(1);
  expect(
    await (await app("another-owner").request(path + "/revisions")).json(),
  ).toMatchObject({ error: { code: "not_found" } });
  const replay = await post("/api/captures", march18);
  expect(replay.status).toBe(200);
  expect((await replay.json()).capture).toMatchObject({
    noteVersion: 0,
    currentText: march18.originalText,
  });
  expect(
    (
      await post("/api/captures", {
        ...march18,
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(201);

  const snapshot = async () =>
    JSON.parse(await new ExportRepository(pool).snapshot(owner));
  expect((await snapshot()).noteRevisions).toEqual([
    expect.objectContaining({
      capture_id: ids[1],
      text: next.text,
      version: 1,
    }),
  ]);
  expect((await snapshot()).noteRevisions[0]).not.toHaveProperty(
    "operation_id",
  );
  expect((await api.request(path, { method: "DELETE", headers })).status).toBe(
    200,
  );
  expect((await post(path + "/revisions", next)).status).toBe(410);
  expect((await post("/api/captures", march18)).status).toBe(410);
  expect(await list("September")).toHaveLength(0);
  expect((await snapshot()).noteRevisions).toEqual([]);
});

test("competing edits use compare-and-swap and replay returns the exact old acknowledgment", async () => {
  const result = await repo.create(owner, body("Original"));
  const id = result.capture.id;
  const input = edit("First", 0);
  const edits = await Promise.allSettled([
    repo.revise(owner, id, input),
    repo.revise(owner, id, edit("Competing", 0)),
  ]);
  expect(edits.filter((result) => result.status === "fulfilled")).toHaveLength(
    1,
  );
  const saved = (await repo.get(owner, id))!;
  const next = await repo.revise(owner, id, edit("Current", 1));
  const history = await repo.revisions(owner, id, 10);
  expect(history?.revisions).toEqual([
    next,
    expect.objectContaining({ version: 1, text: saved.currentText }),
  ]);
  if (saved.currentText === input.text)
    expect(await repo.revise(owner, id, input)).toEqual(history?.revisions[1]);
  expect((await repo.get(owner, id))?.currentText).toBe("Current");
  await expect(
    pool.query("UPDATE note_revisions SET text='mutable'"),
  ).rejects.toThrow(/immutable/);
});

test("an edited note fences leased work and old evidence while retaining correction history", async () => {
  const model = fixtureModel();
  const captures = new CaptureRepository(pool, {
    processingVersion: model.version,
  });
  const processor = new ProcessingRepository(pool, model);
  const lifecycle = new LifecycleRepository(pool, {
    processingVersion: model.version,
  });
  const recall = new RecallRepository(pool, null);
  const { capture } = await captures.create(owner, body(fixtureSources[0]));
  await processor.runBatch(owner);
  expect(
    (await recall.detail(owner, capture.id))?.current.length,
  ).toBeGreaterThan(0);
  await lifecycle.correct(owner, capture.id, {
    text: fixtureSources[0],
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  let unblock!: () => void;
  let start!: () => void;
  const blocked = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const running = new ProcessingRepository(pool, {
    ...model,
    async extract(owner, source) {
      start();
      await blocked;
      return model.extract(owner, source);
    },
  }).runBatch(owner, 1);
  await started;
  try {
    await captures.revise(owner, capture.id, edit(fixtureSources[1], 0));
  } finally {
    unblock();
    await running;
  }
  expect(
    (await pool.query("SELECT 1 FROM memories WHERE is_current")).rowCount,
  ).toBe(0);
  expect(
    (await new GraphRepository(pool, "disabled").projection(owner))?.nodes,
  ).toHaveLength(0);
  await processor.runBatch(owner);
  const current = (await recall.detail(owner, capture.id))?.current;
  expect(current?.length).toBeGreaterThan(0);
  expect(
    current?.every(
      (memory) => memory.noteVersion === 1 && memory.sourceKind === "capture",
    ),
  ).toBe(true);
  expect(
    (await lifecycle.history(owner, capture.id))?.corrections,
  ).toHaveLength(1);
});
