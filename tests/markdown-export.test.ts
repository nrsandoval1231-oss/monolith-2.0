import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, expect, test } from "vitest";
import { CaptureRepository } from "@monolith/db";
import {
  ExportLimitError,
  ExportRepository,
  markdownExportMaxBytes,
} from "@monolith/db/export";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { NoteRelationshipRepository } from "@monolith/db/note-relationships";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel, riversideSources } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { createMarkdownArchive } from "../apps/api/src/markdown-export";
import { parseConfig } from "../packages/config/src/env";
import { testPool } from "./db";

const pool = testPool();
const owner = "markdown-riverside";
const foreignOwner = "markdown-foreign";
const snapshotOwner = "markdown-snapshot";
const incompleteOwner = "markdown-incomplete";
const redactionOwner = "markdown-original-text";
const model = fixtureModel();
const notes = new CaptureRepository(pool, { processingVersion: model.version });
const markdown = "/api/export/markdown";
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: owner,
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});
const app = createApp(notes, config);
const exporter = new ExportRepository(pool);
const lifecycle = new LifecycleRepository(pool);

function create(ownerId: string, text: string, date = "2026-03-03") {
  return notes.create(ownerId, {
    originalText: text,
    capturedAt: `${date}T12:00:00.000Z`,
    idempotencyKey: crypto.randomUUID(),
  });
}

async function downloadArchive(application = app) {
  const response = await application.request(markdown);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toBe("application/zip");
  expect(response.headers.get("content-disposition")).toBe(
    'attachment; filename="monolith-notes.zip"',
  );
  const bytes = new Uint8Array(await response.arrayBuffer());
  expect(response.headers.get("content-length")).toBe(String(bytes.byteLength));
  const entries = Object.entries(unzipSync(bytes));
  return Object.fromEntries(
    entries.map(([path, bytes]) => [path, strFromU8(bytes)]),
  );
}

function pathOf(archive: Record<string, string>, id: string) {
  const paths = Object.keys(archive).filter((name) =>
    name.endsWith(`-${id.slice(0, 8)}.md`),
  );
  expect(paths).toHaveLength(1);
  return paths[0];
}

beforeAll(() => migrate(pool));
afterAll(async () => {
  await pool.query("DELETE FROM users WHERE id=ANY($1::text[])", [
    [owner, foreignOwner, snapshotOwner, incompleteOwner, redactionOwner],
  ]);
  await pool.end();
});

test("ZIP paths remain distinct on a case-insensitive filesystem and links resolve after a move", async () => {
  const id = "c7f71870-67cc-45b6-a998-cd88db3e9510";
  const other = "ce3c2171-5fa9-43cc-a4a3-ad7826c012ac";
  const date = new Date("2026-03-02T19:30:00-05:00");
  const literal =
    '  preserve indents\r\n~~~~~\n<img src="https://example.invalid/not-requested">\n  trailing\t\n';
  const shared = {
    note_version: 0,
    captured_at: date,
    saved_at: date,
    text: literal,
  };
  const snapshot = {
    notes: [
      {
        ...shared,
        id,
        title: "Current [name] & notes",
      },
      {
        ...shared,
        id: other,
        title: "current [NAME] & notes",
      },
    ],
    connections: [{ from: id, to: other, status: "accepted" as const }],
  };
  const zipped = createMarkdownArchive(snapshot);
  expect(createMarkdownArchive(snapshot)).toEqual(zipped);
  const files = unzipSync(zipped);
  const names = Object.keys(files).filter((name) =>
    name.startsWith("Monolith/notes/"),
  );
  expect(names).toHaveLength(2);
  expect(
    new Set(names.map((name) => name.normalize("NFD").toUpperCase())).size,
  ).toBe(2);
  expect(names).toEqual([
    `Monolith/notes/2026-03-03-current-name-notes-c7f71870.md`,
    `Monolith/notes/2026-03-03-current-name-notes-ce3c2171.md`,
  ]);
  expect(strFromU8(files[names[0]])).toContain(`Note ID \`${id}\``);
  expect(strFromU8(files[names[0]])).toContain(
    `~~~~~~text\n${literal}\n~~~~~~\n`,
  );
  expect(strFromU8(files[names[0]])).toContain("Current \\[name\\] \\& notes");

  const temporary = await mkdtemp(join(tmpdir(), "monolith-markdown-"));
  try {
    for (const [path, bytes] of Object.entries(files)) {
      const file = join(temporary, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
    const moved = join(temporary, "Renamed notes");
    await rename(join(temporary, "Monolith"), moved);
    for (const name of Object.keys(files)) {
      const file = join(moved, name.slice("Monolith/".length));
      const source = await readFile(file, "utf8");
      const links = [...source.matchAll(/\]\((\.\/[^)]+)\)/g)];
      expect(links).toHaveLength(name.endsWith("README.md") ? 2 : 1);
      for (const [, link] of links) {
        const destination = join(dirname(file), decodeURIComponent(link));
        expect(await readFile(destination, "utf8")).toContain("Note ID");
      }
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  expect(() =>
    createMarkdownArchive({
      ...snapshot,
      notes: [
        { ...snapshot.notes[0], text: "a".repeat(markdownExportMaxBytes) },
      ],
    }),
  ).toThrow(ExportLimitError);
});

test("the Markdown endpoint requires authentication and shares the export rate gate", async () => {
  const outsideLoopback = await app.request(
    `https://example.invalid${markdown}`,
  );
  expect(outsideLoopback.status).toBe(401);
  expect(outsideLoopback.headers.has("Content-Disposition")).toBe(false);
  const limited = await createApp(notes, config, async () => false).request(
    markdown,
  );
  expect(limited.status).toBe(429);
  expect(limited.headers.has("Content-Disposition")).toBe(false);
});

test("a missing current revision fails the export instead of hiding a saved note", async () => {
  const { capture } = await create(
    incompleteOwner,
    "Note with an interrupted fixture revision.",
  );
  await pool.query(
    "UPDATE captures SET note_version=1 WHERE owner_id=$1 AND id=$2",
    [incompleteOwner, capture.id],
  );
  const isolated = createApp(notes, {
    ...config,
    DEV_USER_ID: incompleteOwner,
  });
  const response = await isolated.request(markdown);
  expect(response.status).toBe(503);
  expect(response.headers.has("Content-Disposition")).toBe(false);
});

test("a superseded original never leaks into current Markdown paths, index, links or prose", async () => {
  const original = "supersededcapturemarker\nOriginal fixture text.";
  const { capture: revised } = await create(
    redactionOwner,
    original,
    "2026-03-18",
  );
  const { capture: related } = await create(
    redactionOwner,
    riversideSources.call,
    "2026-03-18",
  );
  const ownApp = createApp(notes, { ...config, DEV_USER_ID: redactionOwner });
  const initial = await downloadArchive(ownApp);
  let revisedPath = pathOf(initial, revised.id);
  let relatedPath = pathOf(initial, related.id);
  expect(initial[revisedPath]).toContain(original);

  await notes.revise(redactionOwner, revised.id, {
    text: riversideSources.revisedUpdate,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  const checkNoOriginal = (archive: Record<string, string>) => {
    expect(pathOf(archive, revised.id)).toBe(revisedPath);
    expect(pathOf(archive, related.id)).toBe(relatedPath);
    expect(archive[revisedPath]).toContain(riversideSources.revisedUpdate);
    for (const [path, content] of Object.entries(archive)) {
      expect(path).not.toContain("supersededcapturemarker");
      expect(content).not.toContain("supersededcapturemarker");
    }
  };
  // The name follows the current text, never the superseded one.
  const renamedPath = pathOf(await downloadArchive(ownApp), revised.id);
  expect(renamedPath).not.toBe(revisedPath);
  revisedPath = renamedPath;
  checkNoOriginal(await downloadArchive(ownApp));

  await new ProcessingRepository(pool, model).runBatch(redactionOwner);
  const archive = await downloadArchive(ownApp);
  // Processing gives each note a title, and its filename follows.
  revisedPath = pathOf(archive, revised.id);
  relatedPath = pathOf(archive, related.id);
  checkNoOriginal(archive);
  const filename = revisedPath.split("/").at(-1)!;
  expect(filename).toBe(
    `2026-03-18-riverside-update-${revised.id.slice(0, 8)}.md`,
  );
  expect(archive["Monolith/README.md"]).toContain(`./notes/${filename}`);
  expect(archive[relatedPath]).toContain(`./${filename}`);
  const structured = await (await ownApp.request("/api/export")).json();
  expect(structured.captures).toContainEqual(
    expect.objectContaining({ id: revised.id, original_text: original }),
  );
  expect(structured.noteRevisions).toContainEqual(
    expect.objectContaining({
      capture_id: revised.id,
      text: riversideSources.revisedUpdate,
    }),
  );
});

test("Markdown projects current Riverside text and evidence, suppresses rejection and deletion, and preserves JSON history", async () => {
  const { capture: first } = await create(owner, riversideSources.call);
  const { capture: second } = await create(
    owner,
    riversideSources.update,
    "2026-03-18",
  );
  const { capture: foreign } = await create(
    foreignOwner,
    "A foreign private note.",
  );
  const worker = new ProcessingRepository(pool, model);
  expect(await worker.runBatch(owner)).toBe(2);
  const relationships = new NoteRelationshipRepository(pool);
  const [link] = (await relationships.get(owner, first.id))!.relationships;
  expect(link.status).toBe("suggested");
  let archive = await downloadArchive();
  let initialPath = pathOf(archive, second.id);
  const firstPath = pathOf(archive, first.id);
  expect(archive[firstPath]).toContain(
    `./${encodeURIComponent(initialPath.split("/").at(-1)!)}`,
  );
  expect(archive[initialPath]).toContain("(suggested)");
  expect(Object.values(archive).join()).not.toContain(foreign.id);
  const other = await downloadArchive(
    createApp(notes, { ...config, DEV_USER_ID: foreignOwner }),
  );
  expect(Object.values(other).join()).toContain(foreign.id);
  expect(Object.values(other).join()).not.toContain(first.id);

  const override = await app.request(
    `/api/captures/${second.id}/organization`,
    {
      method: "PATCH",
      headers: {
        Origin: config.APP_ORIGIN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        noteVersion: 0,
        operationVersion: 0,
        title: "Owner's Riverside title",
      }),
    },
  );
  expect(override.ok).toBe(true);
  const renamed = await downloadArchive();
  initialPath = pathOf(renamed, second.id);
  expect(initialPath).toContain("owner-s-riverside-title");
  expect(renamed[initialPath]).toContain("# Owner's Riverside title\n");
  expect(renamed[firstPath]).toContain("[Owner's Riverside title](./");

  await relationships.review(owner, first.id, link.id, {
    decision: "reject",
    noteVersion: 0,
    version: link.version,
    basis: link.basis,
    operationId: crypto.randomUUID(),
  });
  archive = await downloadArchive();
  expect(archive[firstPath]).not.toContain("Connected notes");
  const beforeEdit = await app.request("/api/export");
  expect((await beforeEdit.json()).noteRelationships[0].status).toBe(
    "rejected",
  );

  await notes.revise(owner, second.id, {
    text: riversideSources.revisedUpdate,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  archive = await downloadArchive();
  expect(pathOf(archive, second.id)).toBe(initialPath);
  expect(archive[initialPath]).toContain(riversideSources.revisedUpdate);
  expect(archive[initialPath]).not.toContain(riversideSources.update);
  expect(archive[firstPath]).not.toContain("Connected notes");
  expect(await worker.runBatch(owner)).toBe(1);
  const [rejected] = (await relationships.getRejected(owner, second.id))!
    .relationships;
  expect((await downloadArchive())[initialPath]).not.toContain(
    "Connected notes",
  );
  await relationships.review(owner, second.id, rejected.id, {
    decision: "undo",
    noteVersion: 1,
    version: rejected.version,
    basis: rejected.basis,
    operationId: crypto.randomUUID(),
  });
  expect((await downloadArchive())[initialPath]).toContain("Connected notes");

  const structured = await (await app.request("/api/export")).json();
  expect(structured).toMatchObject({
    schemaVersion: "monolith.memory-export.v1",
    complete: true,
  });
  expect(
    structured.captures.find(
      (capture: { id: string }) => capture.id === second.id,
    ).original_text,
  ).toBe(riversideSources.update);
  expect(
    structured.noteRevisions.find(
      (revision: { capture_id: string }) => revision.capture_id === second.id,
    ).text,
  ).toBe(riversideSources.revisedUpdate);
  await lifecycle.delete(owner, second.id);
  archive = await downloadArchive();
  expect(Object.keys(archive)).toHaveLength(2);
  expect(Object.values(archive).join()).not.toContain(second.id);
  expect(archive[firstPath]).not.toContain("Connected notes");
});

test("Markdown filenames stay readable and safe for any title", () => {
  const date = new Date("2026-03-02T12:00:00Z");
  const entry = (id: string, title: string | null, text = "body") => ({
    id,
    title,
    text,
    note_version: 0,
    captured_at: date,
    saved_at: date,
  });
  const files = unzipSync(
    createMarkdownArchive({
      notes: [
        entry("aaaaaaaa-0000-4000-8000-000000000001", "../../etc/passwd"),
        entry("bbbbbbbb-0000-4000-8000-000000000002", "CON"),
        entry("cccccccc-0000-4000-8000-000000000003", "会議の記録 नमस्ते"),
        entry("dddddddd-0000-4000-8000-000000000004", "長".repeat(120)),
        entry("eeeeeeee-0000-4000-8000-000000000005", "?<>:|*", "   "),
        entry("ffffffff-0000-4000-8000-000000000006", null, "First line\nmore"),
        entry("ABABABAB-0000-4000-8000-000000000007", "Same"),
        entry("abababab-0000-4000-8000-000000000008", "same"),
      ],
      connections: [],
    }),
  );
  const names = Object.keys(files)
    .filter((name) => name.startsWith("Monolith/notes/"))
    .map((name) => name.slice("Monolith/notes/".length));
  expect(names).toEqual([
    "2026-03-02-etc-passwd-aaaaaaaa.md",
    "2026-03-02-con-bbbbbbbb.md",
    "2026-03-02-会議の記録-नमस्ते-cccccccc.md",
    expect.stringMatching(/^2026-03-02-長+-dddddddd\.md$/u),
    "2026-03-02-untitled-eeeeeeee.md",
    "2026-03-02-first-line-ffffffff.md",
    "2026-03-02-same-ABABABAB-0000-4000-8000-000000000007.md",
    "2026-03-02-same-abababab-0000-4000-8000-000000000008.md",
  ]);
  for (const name of names)
    expect(Buffer.byteLength(name, "utf8")).toBeLessThanOrEqual(180);
  expect(
    new Set(names.map((name) => name.normalize("NFD").toUpperCase())).size,
  ).toBe(names.length);
});

test("the Markdown snapshots share one read view with concurrent capture writes", async () => {
  await create(snapshotOwner, "Before the Markdown export snapshot.");
  const locker = await pool.connect();
  await locker.query(
    "BEGIN; LOCK TABLE note_relationships IN ACCESS EXCLUSIVE MODE",
  );
  const pending = exporter.markdownSnapshot(snapshotOwner);
  try {
    await expect
      .poll(
        async () => {
          const { rowCount } = await pool.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'DECLARE monolith_export%current_note_relationships%'",
          );
          return rowCount;
        },
        { interval: 20, timeout: 1200 },
      )
      .toBe(1);
    await create(
      snapshotOwner,
      "Committed during the Markdown export snapshot.",
    );
  } finally {
    await locker.query("COMMIT");
    locker.release();
  }
  expect((await pending).notes.map(({ text }) => text)).toEqual([
    "Before the Markdown export snapshot.",
  ]);
  expect((await exporter.markdownSnapshot(snapshotOwner)).notes).toHaveLength(
    2,
  );
});
