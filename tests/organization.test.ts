import { readFileSync } from "node:fs";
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
import { notePhrases } from "../packages/memory/src/organization-choice";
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

const spent = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const outstanding = async (id: string) =>
  (
    await pool.query(
      "SELECT filing_job_id IS NOT NULL AS due,filing_attempts FROM note_organization WHERE capture_id=$1",
      [id],
    )
  ).rows[0];

/**
 * A local model for notes about a slab: extraction always files them under a project "Theo", and the
 * later choice reads "Theo says" as a person. `fail` makes the choice fail.
 */
function slabModel() {
  const state = { fail: false, asked: 0 };
  const chosen = (kind: string) => ({
    collections: [
      { kind, label: "Theo" },
      { kind: "topic", label: "slab pour" },
    ],
  });
  const repository = new ProcessingRepository(pool, {
    ...model,
    checkPair: async () => ({ p: 0.9, usage: spent }),
    extract: async (_owner, source) => ({
      candidates: [
        {
          kind: "fact" as const,
          source: "capture" as const,
          quote: source.originalText,
          start: 0,
          end: source.originalText.length,
          subject: "slab pour",
          predicate: "status",
          value: source.originalText,
          entities: ["Theo"],
          temporal: "current" as const,
          attribution: "owner" as const,
          confidence: 0.9,
          durable: true,
          rationale: false,
        },
      ],
      organization: { title: "Slab", tags: [], ...chosen("project") },
      usage: spent,
    }),
    organize: async (_owner, source) => {
      state.asked++;
      if (state.fail) throw new Error("model_http_error");
      return {
        organization: chosen(
          source.originalText.includes("says") ? "person" : "project",
        ),
        usage: spent,
      };
    },
  });
  return { repository, state };
}
const booked = "Theo slab pour is booked.";
const late = "Theo slab pour is late.";
const says = "Theo says the slab pour is late.";
const stored = async () =>
  (await pool.query("SELECT 1 FROM note_relationships")).rowCount;
const shown = async (id: string) =>
  (
    await json<{ relationships: Array<{ id: string; review: unknown }> }>(
      await enabled.request(`${notePath(id)}/relationships`),
    )
  ).relationships;
const due = () => pool.query("UPDATE note_organization SET filing_after=now()");

test("no link is made from labels the choice then replaces", async () => {
  const { repository } = slabModel();
  await create(enabled, booked);
  await repository.runBatch(owner);
  const second = await create(enabled, says);
  await repository.runBatch(owner);
  expect(
    (await get(enabled, second.id)).collections.map((c) => c.kind),
  ).toContain("person");
  expect(await stored()).toBe(0);
});

test("a link from an earlier reading of a note is not returned once it is relabelled", async () => {
  const { repository } = slabModel();
  await create(enabled, booked);
  await repository.runBatch(owner);
  const second = await create(enabled, late);
  await repository.runBatch(owner);
  expect(await shown(second.id)).toHaveLength(1);
  await revise(enabled, second.id, says, 0);
  await repository.runBatch(owner);
  // The row is kept, but it belongs to the earlier job.
  expect(await stored()).toBe(1);
  expect(await shown(second.id)).toEqual([]);
});

test("neither a neighbour nor the backfill links a note whose filing is outstanding", async () => {
  const { repository, state } = slabModel();
  await create(enabled, booked);
  await repository.runBatch(owner);
  state.fail = true;
  const waiting = await create(enabled, late);
  await repository.runBatch(owner);
  state.fail = false;
  // A neighbour is published and filed, then idle ticks backfill.
  const catchUp = new ProcessingRepository(pool, model, undefined, false, true);
  await create(enabled, "Theo slab pour needs rebar.");
  await repository.runBatch(owner);
  await catchUp.runBatch(owner);
  expect(await shown(waiting.id)).toEqual([]);
  await due();
  await repository.runBatch(owner);
  expect((await shown(waiting.id)).length).toBeGreaterThan(0);
});

test("after the last failed attempt, labels alone link nothing", async () => {
  const { repository, state } = slabModel();
  await create(enabled, booked);
  await repository.runBatch(owner);
  state.fail = true;
  const second = await create(enabled, late);
  for (let i = 0; i < 2; i++) {
    await repository.runBatch(owner);
    await due();
    expect(await stored()).toBe(0);
  }
  await repository.runBatch(owner);
  expect(await outstanding(second.id)).toEqual({
    due: false,
    filing_attempts: 3,
  });
  expect(await shown(second.id)).toEqual([]);
});

test("a link the owner rejected stays rejected while the note waits to be filed", async () => {
  const { repository, state } = slabModel();
  await create(enabled, booked);
  await repository.runBatch(owner);
  const second = await create(enabled, late);
  await repository.runBatch(owner);
  const path = `${notePath(second.id)}/relationships`;
  const before = await json<{
    noteVersion: number;
    relationships: Array<{ id: string; version: number; basis: string }>;
  }>(await enabled.request(path));
  const [edge] = before.relationships;
  await json(
    await request(enabled, `${path}/${edge!.id}`, "PATCH", {
      decision: "reject",
      noteVersion: before.noteVersion,
      version: edge!.version,
      basis: edge!.basis,
      operationId: crypto.randomUUID(),
    }),
  );
  state.fail = true;
  await revise(enabled, second.id, `${late} Rain.`, 0);
  await repository.runBatch(owner);
  const rejected = async () =>
    (
      await json<{ relationships: Array<{ id: string }> }>(
        await enabled.request(`${path}/rejected`),
      )
    ).relationships.map((r) => r.id);
  // While outstanding, and after it is filed, as during any reprocessing.
  expect(await rejected()).toEqual([edge!.id]);
  expect(await shown(second.id)).toEqual([]);
  state.fail = false;
  await due();
  await repository.runBatch(owner);
  expect(await rejected()).toEqual([edge!.id]);
  expect(await shown(second.id)).toEqual([]);
});

test("a failed filing is tried again from an idle tick, at most three times", async () => {
  let fail = true;
  let calls = 0;
  const choosing = new ProcessingRepository(pool, {
    ...model,
    organize: async () => {
      calls++;
      if (fail) throw new Error("model_http_error");
      return { organization: { collections: [] }, usage: spent };
    },
  });
  const note = await create(enabled, riversideSources.call);
  await choosing.runBatch(owner);
  expect(await outstanding(note.id)).toEqual({ due: true, filing_attempts: 1 });
  const later = () =>
    pool.query("UPDATE note_organization SET filing_after=now()");
  await later();
  await choosing.runBatch(owner);
  fail = false;
  await later();
  await choosing.runBatch(owner);
  expect(await outstanding(note.id)).toEqual({
    due: false,
    filing_attempts: 3,
  });
  expect(calls).toBe(3);

  fail = true;
  const other = await create(enabled, riversideSources.revisedUpdate);
  for (let i = 0; i < 5; i++) {
    await choosing.runBatch(owner);
    await later();
  }
  expect(await outstanding(other.id)).toEqual({
    due: false,
    filing_attempts: 3,
  });
  expect(calls).toBe(6);
});

test("a shared phrase links two notes only after a yes from the pair check", async () => {
  let p = 0.1;
  const asked: Array<{ left: string; right: string }> = [];
  const choosing = new ProcessingRepository(pool, {
    ...model,
    // One project, and topics of their own, so that only the passages' words are shared.
    organize: async (_owner, source) => ({
      organization: {
        collections: [
          { kind: "project", label: "Riverside" },
          {
            kind: "topic",
            label: source.originalText.includes("September")
              ? "September"
              : "slipped",
          },
        ],
      },
      usage: spent,
    }),
    checkPair: async (_owner, input) => {
      asked.push(input);
      return { p, usage: spent };
    },
  });
  const links = async () =>
    (await pool.query("SELECT 1 FROM note_relationships")).rowCount;
  await create(enabled, riversideSources.call);
  await choosing.runBatch(owner);
  const second = await create(enabled, riversideSources.revisedUpdate);
  await choosing.runBatch(owner);
  expect(asked.length).toBe(1);
  expect(await links()).toBe(0);
  p = 0.9;
  await pool.query(
    "UPDATE note_organization SET filing_job_id=job_id,filing_after=now() WHERE capture_id=$1",
    [second.id],
  );
  await choosing.runBatch(owner);
  expect(await links()).toBe(1);
});

test("an edited note gets its pair-checked link again", async () => {
  const { repository } = slabModel();
  await create(enabled, booked);
  await repository.runBatch(owner);
  const second = await create(enabled, late);
  await repository.runBatch(owner);
  await revise(enabled, second.id, `${late} Rain.`, 0);
  await repository.runBatch(owner);
  expect(await shown(second.id)).toHaveLength(1);
});

test("a stalled worker cannot overwrite a finished filing", async () => {
  let release = () => {};
  let started = () => {};
  const waiting = new Promise<void>((resolve) => (started = resolve));
  const gate = new Promise<void>((resolve) => (release = resolve));
  const choose = (label: string, hold: boolean) =>
    new ProcessingRepository(pool, {
      ...model,
      organize: async () => {
        if (hold) {
          started();
          await gate;
        }
        return {
          organization: { collections: [{ kind: "project", label }] },
          usage: spent,
        };
      },
    });
  const note = await create(enabled, riversideSources.call);
  const stalled = choose("Utility", true).runBatch(owner);
  await waiting;
  await pool.query("UPDATE note_organization SET filing_after=now()");
  await choose("Riverside", false).runBatch(owner);
  release();
  await stalled;
  expect(
    (await get(enabled, note.id)).collections
      .filter((c) => c.kind === "project")
      .map((c) => c.label),
  ).toEqual(["Riverside"]);
});

test("a name chosen as a person is no project, so nothing links through it", async () => {
  const late = "Theo is late with the kitchen tiles.";
  const mum = "Theo picked up kitchen tiles for his mum.";
  const repository = linking(
    [
      { kind: "project", label: "Theo" },
      { kind: "topic", label: "kitchen tiles" },
    ],
    [{ kind: "person", label: "Theo" }],
    0.9,
  );
  await create(enabled, late);
  await repository.runBatch(owner);
  await create(enabled, mum);
  await repository.runBatch(owner);
  expect(await stored()).toBe(0);
});

// Worst case: both notes carry the project and every phrase they share as a topic. The probabilities
// were measured once with the local 8B model.
test("through publication, no unsupported pair links and the supported ones do", async () => {
  const pairs = readFileSync(
    "tests/recall-benchmark/completion-development/pairs.jsonl",
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const linked = { false: 0, true: 0 };
  for (const pair of pairs) {
    await pool.query("TRUNCATE users CASCADE");
    const topics = notePhrases(pair.left, 2)
      .filter((phrase) =>
        pair.right.toLowerCase().includes(phrase.toLowerCase()),
      )
      .slice(0, 2);
    const repository = linking(
      [
        { kind: "project", label: pair.project },
        ...topics.map((label) => ({ kind: "topic", label })),
      ],
      [],
      pair.p,
    );
    await create(enabled, pair.left);
    await repository.runBatch(owner);
    await create(enabled, pair.right, "2026-03-04");
    await repository.runBatch(owner);
    if (await stored()) linked[`${pair.supported as boolean}`]++;
  }
  expect(linked).toEqual({ false: 0, true: 17 });
}, 60_000);

/** Every passage is extracted whole under `labels`; the choice gives `chosen` and the pair check `p`. */
function linking(
  labels: Array<{ kind: string; label: string }>,
  chosen: Array<{ kind: string; label: string }>,
  p: number,
) {
  return new ProcessingRepository(pool, {
    ...model,
    extract: async (_owner, source) => ({
      candidates: [
        {
          kind: "fact" as const,
          source: "capture" as const,
          quote: source.originalText,
          start: 0,
          end: source.originalText.length,
          subject: "note",
          predicate: "says",
          value: source.originalText,
          entities: [],
          temporal: "current" as const,
          attribution: "owner" as const,
          confidence: 0.9,
          durable: true,
          rationale: false,
        },
      ],
      organization: { title: "Note", tags: [], collections: labels },
      usage: spent,
    }),
    organize: async () => ({
      organization: { collections: chosen },
      usage: spent,
    }),
    checkPair: async () => ({ p, usage: spent }),
  });
}

test("the pair check is asked about the note with a shared topic first, then the newest", async () => {
  const asked: string[] = [];
  const filed = async (text: string, day: string, topic: string[]) => {
    const { model: scripted } = linking(
      [
        { kind: "project", label: "Riverside" },
        ...topic.map((label) => ({ kind: "topic", label })),
      ],
      [],
      0,
    );
    await create(enabled, text, day);
    await new ProcessingRepository(pool, {
      ...scripted,
      checkPair: async (_owner, pair) => {
        asked.push(pair.left);
        return { p: 0, usage: spent };
      },
    }).runBatch(owner);
  };
  const oldest = "Riverside kitchen tiles are grey.";
  await filed(oldest, "2026-01-01", ["tiles"]);
  for (let n = 2; n <= 10; n++)
    await filed(
      `Riverside note ${n} on the kitchen tiles.`,
      `2026-01-${String(n).padStart(2, "0")}`,
      [],
    );
  asked.length = 0;
  await filed("Riverside needs more kitchen tiles.", "2026-02-01", ["tiles"]);
  expect(asked).toHaveLength(8);
  expect(asked[0]).toBe(oldest);
  expect(asked[1]).toBe("Riverside note 10 on the kitchen tiles.");
});
