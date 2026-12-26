import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  Capture,
  CaptureList,
  MemoryExportDocument,
  NoteCollection,
  NoteOrganization,
  OwnerModel,
} from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { ProcessingRepository } from "@monolith/db/processing";
import { parseConfig } from "@monolith/config";
import { fixtureModel, riversideSources } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { runOwnerBatch } from "../apps/worker/src/runner";
import { testPool } from "./db";

const pool = testPool();
const owner = "riverside-owner";
const origin = "http://localhost:5173";
const headers = { Origin: origin, "Content-Type": "application/json" };
const model = fixtureModel();
const jobs = new ProcessingRepository(pool, model);
const captures = new CaptureRepository(pool, {
  processingVersion: model.version,
});
const lifecycle = new LifecycleRepository(pool, {
  processingVersion: model.version,
});

function api(enabled = true, subject = owner) {
  return createApp(
    enabled ? captures : new CaptureRepository(pool),
    parseConfig({
      NODE_ENV: "development",
      AUTH_MODE: "development",
      DEV_USER_ID: subject,
      APP_ORIGIN: origin,
      DATABASE_URL: "postgresql://unused/db",
    }),
    undefined,
    createIntelligence(pool, {
      NODE_ENV: "development",
      MEMORY_MODE: enabled ? "fixture" : "disabled",
    }),
  );
}
const enabled = api();
const disabled = api(false);
const foreign = api(true, "someone-else");
type Api = ReturnType<typeof api>;
const notePath = (id: string) => `/api/captures/${id}`;
const orgPath = (id: string) => `${notePath(id)}/organization`;
const request = (app: Api, path: string, method: string, body?: unknown) =>
  app.request(path, { method, headers, body: JSON.stringify(body) });

async function json<T>(response: Response, status = 200): Promise<T> {
  expect(response.status, await response.clone().text()).toBe(status);
  return response.json() as Promise<T>;
}

async function create(app: Api, originalText: string, day = "2026-03-03") {
  const { capture } = await json<{ capture: Capture }>(
    await request(app, "/api/captures", "POST", {
      originalText,
      capturedAt: `${day}T12:00:00.000Z`,
      idempotencyKey: crypto.randomUUID(),
    }),
    201,
  );
  return capture;
}
const get = async (app: Api, id: string) =>
  (
    await json<{ organization: NoteOrganization }>(
      await app.request(orgPath(id)),
    )
  ).organization;
const listed = async (app = enabled) =>
  (
    await json<{ collections: Array<NoteCollection & { noteCount: number }> }>(
      await app.request("/api/collections"),
    )
  ).collections;
const notes = async (params: Record<string, string>, app = enabled) =>
  (
    await json<CaptureList>(
      await app.request(`/api/captures?${new URLSearchParams(params)}`),
    )
  ).captures;

async function update(
  id: string,
  from: NoteOrganization,
  changes: Partial<NoteOrganization["overrides"]>,
) {
  return (
    await json<{ organization: NoteOrganization }>(
      await request(enabled, orgPath(id), "PATCH", {
        noteVersion: from.noteVersion,
        operationVersion: from.operationVersion,
        ...changes,
      }),
    )
  ).organization;
}

async function revise(
  app: Api,
  id: string,
  text: string,
  expectedVersion: number,
) {
  return json(
    await request(app, `${notePath(id)}/revisions`, "POST", {
      text,
      expectedVersion,
      operationId: crypto.randomUUID(),
    }),
  );
}

function pausedExtraction(extract: OwnerModel["extract"] = model.extract) {
  let release!: () => void;
  let signalStart!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    signalStart = resolve;
  });
  const worker = new ProcessingRepository(pool, {
    ...model,
    async extract(owner, source) {
      signalStart();
      await released;
      return extract(owner, source);
    },
  });
  const running = worker.runBatch(owner, 1);
  return {
    started: Promise.race([
      started,
      running.then(() => {
        throw new Error("Expected the worker to begin extraction");
      }),
    ]),
    release,
    running,
  };
}

beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

test("Riverside notes remain searchable before consent, then organize without merging Jo mentions", async () => {
  const first = await create(disabled, riversideSources.call);
  const second = await create(disabled, riversideSources.update, "2026-03-18");
  const garden = await create(disabled, riversideSources.garden, "2026-04-02");
  await revise(disabled, second.id, riversideSources.revisedUpdate, 0);

  expect(
    (await notes({ q: "Riverside" }, disabled)).map(({ id }) => id),
  ).toEqual([second.id, first.id]);
  expect(await notes({ q: "August" }, disabled)).toEqual([]);
  expect(await notes({ q: "September" }, disabled)).toMatchObject([
    { id: second.id, currentText: riversideSources.revisedUpdate },
  ]);
  expect(
    await json(await disabled.request(`${notePath(second.id)}/revisions/0`)),
  ).toMatchObject({ revision: { text: riversideSources.update } });
  expect(await get(disabled, second.id)).toMatchObject({
    noteVersion: 1,
    status: "disabled",
    title: null,
    tags: [],
  });
  expect(await listed(disabled)).toEqual([]);
  expect((await pool.query("SELECT id FROM processing_jobs")).rowCount).toBe(0);

  const fixture = {
    NODE_ENV: "development",
    DEV_USER_ID: owner,
    MEMORY_MODE: "fixture",
  };
  expect(
    await runOwnerBatch(pool, { ...fixture, MEMORY_MODE: "disabled" }),
  ).toBe(0);
  expect(await runOwnerBatch(pool, fixture)).toBe(2);
  expect(await runOwnerBatch(pool, fixture)).toBe(1);
  expect(await runOwnerBatch(pool, fixture)).toBe(0);

  const project = (await listed()).find(
    ({ kind, label }) => kind === "project" && label === "Riverside",
  );
  expect(project).toMatchObject({ noteCount: 2 });
  expect(
    (await notes({ collection: project!.id })).map(({ id }) => id),
  ).toEqual([second.id, first.id]);
  expect(
    (await notes({ collection: project!.id, q: "September" })).map(
      ({ id }) => id,
    ),
  ).toEqual([second.id]);
  expect(await notes({ collection: project!.id, q: "garden" })).toEqual([]);

  const current = await get(enabled, second.id);
  expect(current).toMatchObject({ noteVersion: 1, status: "ready" });
  expect(current.title).toBeTruthy();
  expect(current.tags.length).toBeGreaterThan(0);
  expect(current.tags.length).toBeLessThanOrEqual(5);
  expect(current.collections.map(({ kind }) => kind)).toEqual(
    expect.arrayContaining(["person", "project", "topic", "date"]),
  );
  expect(current.collections.find(({ kind }) => kind === "date")?.label).toBe(
    "2026-03-18",
  );
  expect((await notes({ q: "September" }))[0]).toMatchObject({
    title: current.title,
    originalText: riversideSources.update,
  });
  expect(await get(disabled, second.id)).toMatchObject({
    status: "disabled",
    title: current.title,
    tags: current.tags,
  });
  const gardenOrganization = await get(enabled, garden.id);
  const gardenJo = gardenOrganization.collections.find(
    ({ kind, label }) => kind === "person" && label === "Jo",
  );
  expect(gardenJo).toBeDefined();
  expect(
    current.collections.find(
      ({ kind, label }) => kind === "person" && label === "Jo",
    )?.id,
  ).not.toBe(gardenJo!.id);
  expect(
    (await notes({ collection: gardenJo!.id })).map(({ id }) => id),
  ).toEqual([garden.id]);
  expect(gardenOrganization.collections).not.toContainEqual(
    expect.objectContaining({ id: project!.id }),
  );
  expect((await foreign.request(orgPath(second.id))).status).toBe(404);
  expect(await listed(foreign)).toEqual([]);
  expect(await notes({ collection: project!.id }, foreign)).toEqual([]);
  expect(
    (
      await request(foreign, orgPath(second.id), "PATCH", {
        noteVersion: current.noteVersion,
        operationVersion: current.operationVersion,
        title: "Cross-owner",
      })
    ).status,
  ).toBe(404);
});

test("owner overrides survive revision and retry until explicitly restored to automatic", async () => {
  const { id } = await create(enabled, riversideSources.update);
  await jobs.runBatch(owner);
  const automatic = await get(enabled, id);
  const project = automatic.collections.find(({ kind }) => kind === "project")!;
  const override = {
    noteVersion: automatic.noteVersion,
    operationVersion: automatic.operationVersion,
    title: "My utility notes",
    tags: [],
    excludedCollections: [project.id],
  };
  const competing = await Promise.all([
    request(enabled, orgPath(id), "PATCH", override),
    request(enabled, orgPath(id), "PATCH", override),
  ]);
  expect(competing.map(({ status }) => status).sort()).toEqual([200, 409]);
  const changed = await get(enabled, id);
  expect(changed).toMatchObject({
    title: "My utility notes",
    tags: [],
    overrides: { excludedCollections: [project.id] },
  });
  expect(await notes({ collection: project.id })).toEqual([]);
  expect(
    (
      await request(enabled, orgPath(id), "PATCH", {
        noteVersion: automatic.noteVersion,
        operationVersion: automatic.operationVersion,
        title: "Overwriting stale tab",
      })
    ).status,
  ).toBe(409);

  const exported = async () =>
    json<MemoryExportDocument>(await enabled.request("/api/export"));
  expect(await exported()).toMatchObject({
    noteOrganization: [
      { capture_id: id, note_version: 0, title: automatic.title },
    ],
    noteOrganizationOverrides: [
      {
        capture_id: id,
        title: changed.title,
        tags: [],
        excluded_collections: [project.id],
      },
    ],
  });

  await revise(enabled, id, riversideSources.revisedUpdate, 0);
  expect(await get(enabled, id)).toMatchObject({
    noteVersion: 1,
    title: changed.title,
    tags: [],
  });
  expect(await exported()).toMatchObject({
    noteOrganization: [],
    noteOrganizationOverrides: [{ capture_id: id, title: changed.title }],
  });
  expect(
    (
      await request(enabled, orgPath(id), "PATCH", {
        noteVersion: changed.noteVersion,
        operationVersion: changed.operationVersion,
        title: "Overwriting old revision",
      })
    ).status,
  ).toBe(409);
  await jobs.runBatch(owner);
  const key = crypto.randomUUID();
  const job = await jobs.enqueue(owner, id, key);
  expect(await jobs.enqueue(owner, id, key)).toEqual(job);
  expect(await jobs.runBatch(owner)).toBe(1);
  expect(await jobs.runBatch(owner)).toBe(0);
  const reprocessed = await get(enabled, id);
  expect(reprocessed).toMatchObject({
    noteVersion: 1,
    status: "ready",
    title: changed.title,
    tags: [],
    overrides: changed.overrides,
  });
  expect(await notes({ collection: project.id })).toEqual([]);
  const restored = await update(id, reprocessed, {
    title: null,
    tags: null,
    excludedCollections: [],
  });
  expect(restored.title).toBeTruthy();
  expect(restored.title).not.toBe(changed.title);
  expect(restored.tags.length).toBeGreaterThan(0);
  expect(restored.overrides).toEqual({
    title: null,
    tags: null,
    excludedCollections: [],
  });
  expect(
    (await notes({ collection: project.id })).map((note) => note.id),
  ).toEqual([id]);
});

test("a late extraction cannot publish organization for an edited source", async () => {
  const { id } = await create(enabled, riversideSources.update);
  await jobs.runBatch(owner);
  const project = (await get(enabled, id)).collections.find(
    ({ kind }) => kind === "project",
  )!;
  await jobs.enqueue(owner, id, crypto.randomUUID());
  const old = pausedExtraction();
  await old.started;
  try {
    await revise(enabled, id, riversideSources.garden, 0);
    expect(await get(enabled, id)).toMatchObject({
      noteVersion: 1,
      status: "waiting",
      title: null,
      tags: [],
      collections: [],
    });
    expect(await notes({ collection: project.id })).toEqual([]);
  } finally {
    old.release();
    await old.running;
  }
  expect(await get(enabled, id)).toMatchObject({
    noteVersion: 1,
    status: "waiting",
    title: null,
    tags: [],
    collections: [],
  });
  expect(await jobs.runBatch(owner)).toBe(1);
  expect(await get(enabled, id)).toMatchObject({
    noteVersion: 1,
    status: "ready",
  });
  expect(await notes({ collection: project.id })).toEqual([]);
});

test("correction generation fences an in-flight organization result without changing note text", async () => {
  const { id } = await create(enabled, riversideSources.call);
  const old = pausedExtraction();
  await old.started;
  try {
    await lifecycle.correct(owner, id, {
      text: riversideSources.garden,
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    });
  } finally {
    old.release();
    await old.running;
  }
  expect(await get(enabled, id)).toMatchObject({
    noteVersion: 0,
    status: "waiting",
    title: null,
    tags: [],
    collections: [],
  });
  expect(
    (await jobs.status(owner, id))?.find((job) => job.sourceRevision === 0),
  ).toMatchObject({ status: "failed", errorCode: "source_revision_changed" });
  expect(await jobs.runBatch(owner)).toBe(1);
  expect(await get(enabled, id)).toMatchObject({
    noteVersion: 0,
    status: "ready",
  });
  expect(await captures.get(owner, id)).toMatchObject({
    originalText: riversideSources.call,
    currentText: riversideSources.call,
  });
  expect((await lifecycle.history(owner, id))?.corrections).toMatchObject([
    { text: riversideSources.garden },
  ]);
});

test("a reclaimed lease publishes once and ignores the expired worker's different title", async () => {
  const { id } = await create(enabled, riversideSources.update);
  const expired = pausedExtraction(async (owner, source) => ({
    ...(await model.extract(owner, source)),
    organization: { title: "utility service" },
  }));
  await expired.started;
  let winningTitle: string | null;
  try {
    expect(await get(enabled, id)).toMatchObject({ status: "processing" });
    await pool.query(
      "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id=$1 AND capture_id=$2",
      [owner, id],
    );
    expect(await jobs.runBatch(owner, 1)).toBe(1);
    winningTitle = (await get(enabled, id)).title;
    expect(winningTitle).toBeTruthy();
    expect(winningTitle).not.toBe("utility service");
  } finally {
    expired.release();
    await expired.running;
  }
  expect(await get(enabled, id)).toMatchObject({
    status: "ready",
    title: winningTitle,
  });
  expect(await jobs.status(owner, id)).toMatchObject([
    { status: "completed", attempts: 2 },
  ]);
});

test("organization distinguishes a scheduled processing retry from exhausted failure", async () => {
  const { id } = await create(enabled, riversideSources.call);
  const failing = new ProcessingRepository(pool, {
    ...model,
    async extract() {
      throw new Error("model_timeout");
    },
  });
  for (const status of ["retrying", "retrying", "failed"]) {
    expect(await failing.runBatch(owner, 1)).toBe(1);
    expect(await get(enabled, id)).toMatchObject({
      status,
      title: null,
      tags: [],
    });
    await pool.query(
      "UPDATE processing_jobs SET available_at=now() WHERE owner_id=$1 AND capture_id=$2 AND finished_at IS NULL",
      [owner, id],
    );
  }
  expect(await failing.runBatch(owner, 1)).toBe(0);
  expect((await notes({ q: "Riverside" })).map((note) => note.id)).toEqual([
    id,
  ]);
});

test("deletion drops published metadata and overrides and rejects delayed processing", async () => {
  const { id } = await create(enabled, riversideSources.call);
  await jobs.runBatch(owner);
  const before = await get(enabled, id);
  const project = before.collections.find(({ kind }) => kind === "project")!;
  await update(id, before, {
    title: "Delete this organization",
    tags: ["private tag"],
  });
  await jobs.enqueue(owner, id, crypto.randomUUID());
  const late = pausedExtraction();
  await late.started;
  try {
    expect((await request(enabled, notePath(id), "DELETE")).status).toBe(200);
    expect((await enabled.request(orgPath(id))).status).toBe(404);
  } finally {
    late.release();
    await late.running;
  }
  expect(await listed()).toEqual([]);
  expect(await notes({ collection: project.id })).toEqual([]);
  expect(await notes({ q: "Riverside" })).toEqual([]);
  expect(
    (
      await pool.query(
        "SELECT capture_id FROM note_organization WHERE owner_id=$1 UNION ALL SELECT capture_id FROM note_organization_overrides WHERE owner_id=$1",
        [owner],
      )
    ).rowCount,
  ).toBe(0);
  expect(await jobs.status(owner, id)).toBeNull();
  expect(
    await json<MemoryExportDocument>(await enabled.request("/api/export")),
  ).toMatchObject({
    noteOrganization: [],
    noteOrganizationOverrides: [],
  });
});

test("a local model's chosen labels replace the first ones, and its failure loses nothing", async () => {
  let fail = false;
  const choosing = new ProcessingRepository(pool, {
    ...model,
    organize: async () => {
      if (fail) throw new Error("model_http_error");
      return {
        organization: {
          collections: [
            { kind: "project", label: "Riverside" },
            { kind: "project", label: "Invented Infrastructure" },
          ],
        },
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          embeddingTokens: 0,
          costMicrousd: 0,
        },
      };
    },
  });
  const projects = async (id: string) =>
    (await get(enabled, id)).collections
      .filter((c) => c.kind === "project")
      .map((c) => c.label);
  const note = await create(enabled, riversideSources.call);
  await choosing.runBatch(owner);
  expect(await projects(note.id)).toEqual(["Riverside"]);

  fail = true;
  const other = await create(enabled, riversideSources.revisedUpdate);
  await choosing.runBatch(owner);
  expect((await get(enabled, other.id)).status).toBe("ready");
});
