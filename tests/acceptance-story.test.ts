/**
 * PRD section 6, the deterministic parts: steps 1, 2 and 5 and the checks that
 * nothing is duplicated and that a shared first name proves nothing. Steps 3 and
 * 4 judge written answers and are run by the owner against a live model.
 */
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Capture } from "@monolith/contracts";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { riversideSources } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { testPool } from "./db";

const pool = testPool();
const owner = "acceptance-story";
const origin = "http://localhost:5173";
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: owner,
  APP_ORIGIN: origin,
  DATABASE_URL: "postgresql://unused/db",
});
const services = createIntelligence(pool, {
  MEMORY_MODE: "fixture",
  NODE_ENV: "test",
});
/** A new application over the same stored data, as after closing and reopening. */
const open = (intelligence: boolean) =>
  createApp(
    new CaptureRepository(pool, {
      processingVersion: services.model!.version,
    }),
    config,
    undefined,
    intelligence ? services : undefined,
  );
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

type App = ReturnType<typeof open>;
async function call(app: App, path: string, body?: unknown, method = "POST") {
  const response = await app.request(
    path,
    body === undefined
      ? method === "DELETE"
        ? { method, headers: { Origin: origin } }
        : undefined
      : {
          method,
          headers: { Origin: origin, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  expect(response.ok, `${method} ${path}`).toBe(true);
  return response.json();
}
async function save(app: App, originalText: string, day: string) {
  return (
    await call(app, "/api/captures", {
      originalText,
      capturedAt: `${day}T12:00:00.000Z`,
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture as Capture;
}
const recents = async (app: App, q = "") =>
  (await call(app, "/api/captures?" + new URLSearchParams({ q })))
    .captures as Capture[];

test("the delayed utility job story holds where no model judgement is involved", async () => {
  // Step 1
  let app = open(false);
  const march3 = await save(app, riversideSources.call, "2026-03-03");
  const march18 = await save(app, riversideSources.update, "2026-03-18");
  const april2 = await save(app, riversideSources.garden, "2026-04-02");
  app = open(false);
  expect((await recents(app)).map((c) => c.id).sort()).toEqual(
    [march3.id, march18.id, april2.id].sort(),
  );
  const edit = {
    text: riversideSources.revisedUpdate,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  };
  await call(app, `/api/captures/${march18.id}/revisions`, edit);
  await call(app, `/api/captures/${march18.id}/revisions`, edit);
  const listed = await recents(app);
  expect(listed).toHaveLength(3);
  expect(listed.find((c) => c.id === march18.id)).toMatchObject({
    currentText: riversideSources.revisedUpdate,
    originalText: riversideSources.update,
    noteVersion: 1,
    capturedAt: "2026-03-18T12:00:00.000Z",
  });
  const history = await call(app, `/api/captures/${march18.id}/revisions`);
  expect(history.revisions).toHaveLength(1);
  const first = await call(app, `/api/captures/${march18.id}/revisions/0`);
  expect(first.revision).toMatchObject({
    text: riversideSources.update,
    createdAt: march18.createdAt,
  });

  // Step 2
  const found = await recents(app, "Riverside");
  expect(found.map((c) => c.currentText).sort()).toEqual(
    [riversideSources.call, riversideSources.revisedUpdate].sort(),
  );
  while (await services.processing!.runBatch(owner));
  app = open(true);
  const collections = (await call(app, "/api/collections"))
    .collections as Array<{
    id: string;
    label: string;
    kind: string;
  }>;
  const project = collections.filter(
    (c) => c.kind === "project" && c.label === "Riverside",
  );
  expect(project).toHaveLength(1);
  const members = (
    await call(app, `/api/captures?collection=${project[0]!.id}`)
  ).captures as Capture[];
  expect(members.map((c) => c.id).sort()).toEqual(
    [march3.id, march18.id].sort(),
  );
  const links = async (id: string) =>
    (await call(app, `/api/captures/${id}/relationships`)).relationships;
  const [link, ...rest] = await links(march3.id);
  expect(rest).toEqual([]);
  expect(link.status).toBe("suggested");
  expect([link.from.captureId, link.to.captureId].sort()).toEqual(
    [march3.id, march18.id].sort(),
  );
  // A shared first name is not an identity.
  expect(await links(april2.id)).toEqual([]);

  // Step 5
  const question = { question: "What happened with that delayed utility job?" };
  const ask = () => call(app, "/api/recall", question);
  const graph = () => call(app, "/api/graph");
  const review = (decision: string, version: number, basis: string) =>
    call(
      app,
      `/api/captures/${march3.id}/relationships/${link.id}`,
      {
        decision,
        noteVersion: 0,
        version,
        basis,
        operationId: crypto.randomUUID(),
      },
      "PATCH",
    );
  expect((await graph()).edges.length).toBeGreaterThan(0);
  await review("reject", link.version, link.basis);
  expect(await links(march3.id)).toEqual([]);
  expect(await links(march18.id)).toEqual([]);
  expect((await ask()).relationships).toEqual([]);
  expect((await graph()).edges).toEqual([]);
  expect((await recents(app, "Riverside")).map((c) => c.id).sort()).toEqual(
    [march3.id, march18.id].sort(),
  );
  const [rejected] = (
    await call(app, `/api/captures/${march3.id}/relationships/rejected`)
  ).relationships;
  await review("undo", rejected.version, rejected.basis);
  expect(await links(march3.id)).toHaveLength(1);
  expect((await graph()).edges.length).toBeGreaterThan(0);
  await call(app, `/api/captures/${march18.id}`, undefined, "DELETE");
  for (const after of [await ask(), await graph(), await recents(app)])
    expect(JSON.stringify(after)).not.toMatch(/September|August/);
  expect(await links(march3.id)).toEqual([]);
  expect(await recents(app)).toHaveLength(2);
});
