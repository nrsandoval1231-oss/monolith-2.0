import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from "vitest";
import type { OwnerModel } from "@monolith/contracts";
import { fixtureModel } from "@monolith/memory";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { NoteIndex, passageWindows } from "@monolith/db/note-index";
import { NoteSearch } from "@monolith/db/note-search";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { runOwnerBatch } from "../apps/worker/src/runner";
import { testPool } from "./db";

const pool = testPool();
const owner = "note-owner";
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterEach(() => vi.restoreAllMocks());
afterAll(() => pool.end());

const captures = new CaptureRepository(pool);
const lifecycle = new LifecycleRepository(pool);
async function note(text: string, day = "2026-03-05", who = owner) {
  const { capture } = await captures.create(who, {
    originalText: text,
    capturedAt: `${day}T12:00:00.000Z`,
    idempotencyKey: crypto.randomUUID(),
  });
  return capture.id;
}
const revise = (id: string, text: string, expectedVersion = 0) =>
  captures.revise(owner, id, {
    text,
    expectedVersion,
    operationId: crypto.randomUUID(),
  });
const index = (model: OwnerModel = fixtureModel(), who = owner) =>
  new NoteIndex(pool, model).indexPending(who, 50);
const find = async (
  question: string,
  model: OwnerModel | null = fixtureModel(),
) => (await new NoteSearch(pool, model).search(owner, question)).passages;
const ids = async (question: string, model?: OwnerModel | null) =>
  (await find(question, model)).map((passage) => passage.captureId);
const slice = (text: string, start: number, end: number) =>
  Array.from(text).slice(start, end).join("");

/** Embeds by the last "@angle" written in a text, so dense ranks are chosen by the test. */
function angled(): OwnerModel {
  const base = fixtureModel();
  return {
    ...base,
    embed: async (_owner, texts) => ({
      vectors: texts.map((text) => {
        const angle = Number(/@(\d+)/u.exec(text)?.[1] ?? 0) / 100;
        const vector = new Array<number>(base.dimensions).fill(0);
        vector[0] = Math.cos(angle);
        vector[1] = Math.sin(angle);
        return vector;
      }),
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
    }),
  };
}

test("windows cover the whole note then sentence pairs, capped at forty", () => {
  const text = "One 🚀. Two. Three.";
  expect(passageWindows(text, "Fix.").map((w) => w.text)).toEqual([
    "Fix.\nOne 🚀. Two. Three.",
    "One 🚀. Two.",
    "Two. Three.",
  ]);
  expect(passageWindows("A sentence. ".repeat(100), null)).toHaveLength(40);
  expect(passageWindows("y".repeat(4000), null)[0]!.text).toHaveLength(1500);
});

test("indexing is idempotent, follows edits and corrections, and deletion removes rows", async () => {
  const rows = async () =>
    (
      await pool.query(
        "SELECT note_version,correction_version,ordinal FROM note_passages ORDER BY ordinal",
      )
    ).rows;
  const id = await note("The pump is red. It was delivered.");
  expect(await index()).toBe(1);
  expect(await index()).toBe(0);
  expect(await rows()).toHaveLength(2);
  await revise(id, "The pump is blue.");
  expect(await index()).toBe(1);
  await lifecycle.correct(owner, id, {
    text: "Actually green.",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(await index()).toBe(1);
  expect(await rows()).toMatchObject([
    { note_version: 1, correction_version: 1, ordinal: 0 },
  ]);
  await lifecycle.delete(owner, id);
  expect(await rows()).toEqual([]);
});

test("identifiers rank first, then word and meaning ranks fused, ties by id", async () => {
  const model = angled();
  const near = await note("Alpha @0.");
  const both = await note("The gasket order @10.");
  const far = await note("Beta @50.");
  const named = await note("Ticket QX-77 closed @150.");
  await index(model);
  expect(await ids("gasket", model)).toEqual([both, near, far, named]);
  expect(await ids("gasket QX-77", model)).toEqual([named, both, near, far]);
  await pool.query("TRUNCATE users CASCADE");
  const twins = [await note("Same gasket."), await note("Same gasket.")];
  expect(await ids("gasket", null)).toEqual(twins.sort());
});

test("snippets are exact slices of the current text, the window that matches", async () => {
  const text =
    "Groceries 🚀 list. Milk and eggs. Later the boiler code is BX-204. Call back.";
  const id = await note(text);
  await index();
  const [passage] = await find("what is BX-204");
  expect(passage).toMatchObject({ captureId: id, noteVersion: 0 });
  expect(passage!.quote).toContain("BX-204");
  expect(slice(text, passage!.spanStart, passage!.spanEnd)).toBe(
    passage!.quote,
  );
  await note("word ".repeat(400) + "zeppelin.");
  for (const found of await find("word zeppelin", null))
    expect(Array.from(found.quote).length).toBeLessThanOrEqual(500);
});

test("another owner's notes and deleted notes are never found", async () => {
  await note("The pump code is 1111.", "2026-03-05", "other-owner");
  await index(fixtureModel(), "other-owner");
  expect(await find("pump code")).toEqual([]);
  const id = await note("The pump code is 2222.");
  await index();
  expect(await ids("pump code")).toEqual([id]);
  await lifecycle.delete(owner, id);
  expect(await find("pump code")).toEqual([]);
});

test("an edited note's old text is neither found nor shown, indexed or not", async () => {
  const id = await note("The walrus lives in the shed.");
  await index();
  await revise(id, "The otter lives in the shed.");
  expect(await find("walrus", null)).toEqual([]);
  // Still the old version's vectors: they are ignored.
  for (const passage of await find("walrus"))
    expect(passage.quote).not.toContain("walrus");
  expect(await find("otter")).toMatchObject([
    { captureId: id, noteVersion: 1, quote: "The otter lives in the shed." },
  ]);
});

test("a corrected note quotes the correction, never the corrected text as current", async () => {
  const id = await note("The gate code is 1234.");
  await lifecycle.correct(owner, id, {
    text: "It is 9876 now.",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  await index();
  const [passage] = await find("gate code");
  expect(passage).toMatchObject({
    quote: "It is 9876 now.",
    spanStart: 0,
    spanEnd: 15,
  });
  expect(passage!.correctionId).toBeDefined();
});

test("quotes the owner rejected are not shown, and a note with nothing else is omitted", async () => {
  const rejected = "We decided to keep the interface simple and capture-first.";
  const processed = new CaptureRepository(pool, {
    processingVersion: fixtureModel().version,
  });
  const { capture } = await processed.create(owner, {
    originalText: rejected,
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, fixtureModel()).runBatch(owner);
  await index();
  const recall = new RecallRepository(pool, fixtureModel());
  const [memory] = (await recall.detail(owner, capture.id))!.current;
  expect(await ids("interface")).toEqual([capture.id]);
  await recall.review(owner, memory!.id, {
    decision: "rejected",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(await find("interface")).toEqual([]);
  expect(
    (await recall.recall(owner, "What about the interface?")).directPassages,
  ).toEqual([]);
});

test("a failed embedding leaves words and identifiers, and says so", async () => {
  const id = await note("Invoice INV-9 is paid.");
  await index();
  const down: OwnerModel = {
    ...fixtureModel(),
    embed: async () => {
      throw new Error("model_http_error");
    },
  };
  const result = await new NoteSearch(pool, down).search(owner, "INV-9 paid");
  expect(result.meaningUnavailable).toBe(true);
  expect(result.passages).toMatchObject([{ captureId: id }]);
  expect(
    (await new RecallRepository(pool, down).recall(owner, "INV-9 paid"))
      .uncertainties,
  ).toEqual([expect.stringContaining("Semantic matching was unavailable")]);
});

test("recall shows matching notes in rank order, cited ones included, one embedding to a request", async () => {
  const base = fixtureModel();
  const embed = vi.fn(base.embed);
  const model = { ...base, embed };
  const processed = new CaptureRepository(pool, {
    processingVersion: base.version,
  });
  const cited = await processed.create(owner, {
    originalText: "We decided to keep the interface simple and capture-first.",
    capturedAt: "2026-03-06T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, base).runBatch(owner);
  const other = await note("The interface mockups are in the blue folder.");
  const recall = new RecallRepository(pool, model);
  const question = "What about the interface?";
  // Nothing indexed yet: the earlier word match, without the cited note.
  const before = await recall.recall(owner, question);
  expect(before.evidence.map((m) => m.captureId)).toEqual([cited.capture.id]);
  expect(before.directPassages!.map((p) => p.captureId)).not.toContain(
    cited.capture.id,
  );
  await index();
  embed.mockClear();
  const result = await recall.recall(owner, question, 8, undefined, "earlier");
  expect(embed).toHaveBeenCalledTimes(1);
  const searched = await new NoteSearch(pool, base).search(owner, question, {
    context: "earlier",
  });
  expect(result.directPassages).toEqual(searched.passages);
  expect(searched.passages.map((p) => p.captureId)).toContain(cited.capture.id);
  expect(result.answer).toBe(before.answer);
  // A compound question is searched as a whole, not request by request.
  const compound =
    "What about the interface? Where are the mockups in the blue folder?";
  embed.mockClear();
  const both = await recall.recall(owner, compound);
  const whole = await new NoteSearch(pool, base).search(owner, compound);
  expect(both.directPassages).toEqual(whole.passages);
  expect(whole.passages.map((p) => p.captureId).sort()).toEqual(
    [cited.capture.id, other].sort(),
  );
});

test("GitHub documents are not searched without approval", async () => {
  await note("Unrelated.");
  // A row no approved connection stands behind is enough: unapproved, none is eligible.
  await pool.query(
    "INSERT INTO captures(id,owner_id,type,original_text,captured_at,source,idempotency_key) VALUES($1,$2,'text','The valve is brass.',now(),'github',$3)",
    [crypto.randomUUID(), owner, crypto.randomUUID()],
  );
  expect(
    (
      await new NoteSearch(pool, fixtureModel(), {
        githubApproved: false,
      }).search(owner, "valve")
    ).passages,
  ).toEqual([]);
});

const down = () =>
  vi.fn(async (): Promise<never> => {
    throw new Error("model_http_error");
  });
const hoursPass = (hours: number) =>
  pool.query(
    "UPDATE note_index_attempts SET retry_after=retry_after-make_interval(hours=>$1),failed_at=failed_at-make_interval(hours=>$1)",
    [hours],
  );

test("a failing note backs off across restarts until it changes or is reprocessed", async () => {
  const id = await note("The pump is red.");
  const embed = down();
  const failing = { ...fixtureModel(), embed };
  const restarted = testPool();
  try {
    for (let tick = 0; tick < 40; tick++) {
      const on = tick < 20 ? pool : restarted;
      await new NoteIndex(on, failing).indexPending(owner);
      if (tick % 5 === 4) await hoursPass(1);
    }
    expect(embed).toHaveBeenCalledTimes(3);
    await revise(id, "The pump is blue.");
    const again = new NoteIndex(restarted, failing);
    await again.indexPending(owner);
    await again.indexPending(owner);
    expect(embed).toHaveBeenCalledTimes(4);
    const services = createIntelligence(pool, {
      MEMORY_MODE: "fixture",
      NODE_ENV: "test",
    });
    const app = createApp(
      captures,
      parseConfig({
        NODE_ENV: "development",
        AUTH_MODE: "development",
        DEV_USER_ID: owner,
        APP_ORIGIN: "http://localhost:5173",
        DATABASE_URL: "postgresql://unused/db",
      }),
      undefined,
      services,
    );
    const response = await app.request(`/api/captures/${id}/reprocess`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
    });
    expect(response.status).toBe(202);
    await again.indexPending(owner);
    expect(embed).toHaveBeenCalledTimes(5);
    await lifecycle.delete(owner, id);
    expect(
      (await pool.query("SELECT 1 FROM note_index_attempts")).rowCount,
    ).toBe(0);
  } finally {
    await restarted.end();
  }
});

test("the worker indexes pending notes, and an indexing failure does not stop it", async () => {
  await note("The pump is red.");
  const env = {
    MEMORY_MODE: "fixture",
    NODE_ENV: "test",
    PROCESSOR_OWNER_ID: owner,
  };
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const spy = vi
    .spyOn(NoteIndex.prototype, "indexPending")
    .mockRejectedValue(new Error("private detail"));
  await expect(runOwnerBatch(pool, env)).resolves.toBeGreaterThanOrEqual(0);
  expect(logged).toHaveBeenCalledWith(
    JSON.stringify({ event: "memory_worker_note_index_failed" }),
  );
  spy.mockRestore();
  await runOwnerBatch(pool, env);
  expect((await pool.query("SELECT 1 FROM note_passages")).rowCount).toBe(1);
});
