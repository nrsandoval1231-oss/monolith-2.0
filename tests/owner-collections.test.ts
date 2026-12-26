/** Owner renames and memberships are kept apart from machine organisation and outlast it. */
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  CaptureList,
  CollectionList,
  MemoryExportDocument,
  NoteOrganization,
  OwnerModel,
} from "@monolith/contracts";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { ExportRepository } from "@monolith/db/export";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { testPool } from "./db";

const pool = testPool();
const owner = "owner-collections-owner";
const origin = "http://localhost:5173";
const headers = { Origin: origin, "Content-Type": "application/json" };
const fixture = fixtureModel();
const works = "Utility upgrade at the Riverside substation upgrade site.";
const garden = "The neighborhood garden needs five volunteers.";

/** The topic wording the next extraction of the works note will use. */
let topic = "utility upgrade";

const model: OwnerModel = {
  ...fixture,
  async extract(_owner, source) {
    const text = source.originalText;
    return {
      candidates: [],
      organization: {
        collections: text.includes("garden")
          ? [{ kind: "topic", label: "neighborhood garden" }]
          : [{ kind: "topic", label: topic }],
      },
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
    };
  },
};
const captures = new CaptureRepository(pool, {
  processingVersion: model.version,
});
const processing = new ProcessingRepository(pool, model);

const app = (subject = owner) =>
  createApp(
    captures,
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
      MEMORY_MODE: "fixture",
    }),
  );
const mine = app();
const theirs = app("owner-collections-foreign");

beforeAll(() => migrate(pool));
beforeEach(async () => {
  topic = "utility upgrade";
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());

async function note(text: string) {
  const { capture } = await captures.create(owner, {
    originalText: text,
    capturedAt: "2026-03-03T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  expect(await processing.runBatch(owner, 1)).toBe(1);
  return capture.id;
}
async function reprocess(id: string) {
  await processing.enqueue(owner, id, crypto.randomUUID());
  expect(await processing.runBatch(owner, 1)).toBe(1);
}
const orgPath = (id: string) => `/api/captures/${id}/organization`;
const organization = async (id: string) =>
  (
    (await (await mine.request(orgPath(id))).json()) as {
      organization: NoteOrganization;
    }
  ).organization;
const topics = async (id: string) =>
  (await organization(id)).collections.filter(({ kind }) => kind === "topic");
const catalog = async (subject = mine) =>
  (
    (await (await subject.request("/api/collections")).json()) as CollectionList
  ).collections.filter(({ kind }) => kind === "topic");
const listed = async (collection: string) =>
  (
    (await (
      await mine.request("/api/captures?" + new URLSearchParams({ collection }))
    ).json()) as CaptureList
  ).captures
    .map(({ id }) => id)
    .sort();
const send = (subject: typeof mine, path: string, body: unknown) =>
  subject.request(path, {
    method: "PATCH",
    headers,
    body: JSON.stringify(body),
  });
async function change(id: string, changes: Record<string, unknown>) {
  const current = await organization(id);
  return send(mine, orgPath(id), {
    noteVersion: current.noteVersion,
    operationVersion: current.operationVersion,
    ...changes,
  });
}
const rename = (id: string, name: string | null, subject = mine) =>
  send(subject, `/api/collections/${id}`, { name });

test("a rename survives reprocessing with different machine wording and can be undone", async () => {
  const id = await note(works);
  const [machine] = await topics(id);
  expect(machine).toMatchObject({ label: "utility upgrade" });

  expect((await rename(machine!.id, "Riverside works")).status).toBe(200);
  expect(await topics(id)).toEqual([
    { ...machine, label: "Riverside works", renamed: true },
  ]);
  expect(await catalog()).toMatchObject([
    { id: machine!.id, label: "Riverside works", noteCount: 1 },
  ]);

  topic = "substation upgrade";
  await reprocess(id);
  expect((await topics(id)).map(({ label }) => label).sort()).toEqual([
    "Riverside works",
    "substation upgrade",
  ]);
  expect(await listed(machine!.id)).toEqual([id]);

  // The same wording again is the same collection, not a second copy.
  topic = "utility upgrade";
  await reprocess(id);
  expect(await topics(id)).toEqual([
    { ...machine, label: "Riverside works", renamed: true },
  ]);

  expect((await rename(machine!.id, null)).status).toBe(200);
  expect(await topics(id)).toEqual([machine]);
  topic = "substation upgrade";
  await reprocess(id);
  expect((await topics(id)).map(({ label }) => label)).toEqual([
    "substation upgrade",
  ]);
  expect(await listed(machine!.id)).toEqual([]);
});

test("a note added to a collection stays in it, once, and can be removed and restored", async () => {
  const first = await note(works);
  const second = await note(garden);
  const target = (await topics(first))[0]!;
  const own = (await topics(second))[0]!;

  expect((await change(second, { addCollection: target.id })).status).toBe(200);
  expect((await change(second, { addCollection: target.id })).status).toBe(200);
  expect((await topics(second)).map(({ id }) => id).sort()).toEqual(
    [own.id, target.id].sort(),
  );
  expect(await listed(target.id)).toEqual([first, second].sort());
  expect((await catalog()).find(({ id }) => id === target.id)).toMatchObject({
    noteCount: 2,
  });

  await reprocess(second);
  expect(await listed(target.id)).toEqual([first, second].sort());
  // An edit hides machine organisation until reprocessing, never the owner's choice.
  await captures.revise(owner, second, {
    text: garden + " Bring gloves.",
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect(await listed(target.id)).toEqual([first, second].sort());

  expect(
    (await change(second, { excludedCollections: [target.id] })).status,
  ).toBe(200);
  expect(await listed(target.id)).toEqual([first]);
  expect((await change(second, { excludedCollections: [] })).status).toBe(200);
  expect(await listed(target.id)).toEqual([first, second].sort());

  // Adding a removed collection again restores it.
  await change(second, { excludedCollections: [target.id] });
  expect((await change(second, { addCollection: target.id })).status).toBe(200);
  expect(await listed(target.id)).toEqual([first, second].sort());
});

test("export carries owner memberships and names, and deleting a note removes them", async () => {
  const first = await note(works);
  const second = await note(garden);
  const target = (await topics(first))[0]!;
  await change(second, { addCollection: target.id });
  await rename(target.id, "Riverside works");

  const exported = JSON.parse(
    await new ExportRepository(pool).snapshot(owner),
  ) as MemoryExportDocument;
  expect(
    exported.noteOrganizationOverrides!.find(
      (row) => row.capture_id === second,
    )!.added_collections,
  ).toMatchObject([{ id: target.id, name: "Riverside works" }]);

  await new LifecycleRepository(pool).delete(owner, second);
  expect(
    (
      await pool.query(
        "SELECT 1 FROM note_organization_overrides WHERE capture_id=$1",
        [second],
      )
    ).rowCount,
  ).toBe(0);
  expect(await catalog()).toMatchObject([{ id: target.id, noteCount: 1 }]);
});

test("another owner can neither rename nor borrow a collection, and dates stay factual", async () => {
  const id = await note(works);
  const target = (await topics(id))[0]!;
  expect((await rename(target.id, "Taken", theirs)).status).toBe(404);
  expect(await catalog(theirs)).toEqual([]);
  expect(await topics(id)).toEqual([target]);

  const { capture } = await captures.create("owner-collections-foreign", {
    originalText: garden,
    capturedAt: "2026-03-03T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  expect(
    (
      await send(theirs, orgPath(capture.id), {
        noteVersion: 0,
        operationVersion: 0,
        addCollection: target.id,
      })
    ).status,
  ).toBe(409);
  expect((await rename("date:2026-03-03", "Launch day")).status).toBe(400);
  expect((await change(id, { addCollection: "date:2026-01-01" })).status).toBe(
    409,
  );
});
