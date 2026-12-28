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
import { passageOrigin } from "../apps/web/src/recall-sources";
import { createOwnerModel } from "@monolith/db/model";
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
  const long = await note("word ".repeat(400) + "zeppelin.");
  const clipped = await find("word zeppelin", null);
  expect(clipped.map((p) => p.captureId)).toEqual([long]);
  expect(clipped[0]!.quote).toContain("zeppelin");
  expect(Array.from(clipped[0]!.quote).length).toBeLessThanOrEqual(500);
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
  // Still the old version's vectors: they are ignored, so meaning alone finds nothing.
  expect(await find("walrus")).toEqual([]);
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

const down = (status = 503) =>
  vi.fn(async (): Promise<never> => {
    throw Object.assign(new Error("model_http_error"), { status });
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
  await new CaptureRepository(pool, {
    processingVersion: fixtureModel().version,
  }).create(owner, {
    originalText: "The pump is red.",
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const env = {
    MEMORY_MODE: "fixture",
    NODE_ENV: "test",
    PROCESSOR_OWNER_ID: owner,
  };
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const spy = vi
    .spyOn(NoteIndex.prototype, "indexPending")
    .mockRejectedValue(new Error("private detail"));
  // The one job is still processed.
  await expect(runOwnerBatch(pool, env)).resolves.toBe(1);
  expect(logged).toHaveBeenCalledWith(
    JSON.stringify({ event: "memory_worker_note_index_failed" }),
  );
  spy.mockRestore();
  await runOwnerBatch(pool, env);
  expect((await pool.query("SELECT 1 FROM note_passages")).rowCount).toBe(1);
});

/** Every failed call keeps its reservation, so this many notes must not mean this many calls. */
const many = async (count: number) => {
  for (let i = 0; i < count; i++) await note(`Note ${i} about pumps.`);
};

const daysPass = (days: number) =>
  pool.query(
    "UPDATE note_index_attempts SET retry_after=retry_after-make_interval(days=>$1),failed_at=failed_at-make_interval(days=>$1)",
    [days],
  );
/** Hours pass within the same day. */
const laterToday = () =>
  pool.query(
    "UPDATE note_index_attempts SET retry_after=retry_after-interval '2 hours',failed_at=greatest(failed_at-interval '2 hours',date_trunc('day',now()))",
  );

test("an outage costs one call an interval, a used-up note's retry counting once", async () => {
  await many(100);
  await pool.query(
    `INSERT INTO note_index_attempts(owner_id,capture_id,model,note_version,correction_version,attempts,outage,failed_at,retry_after)
     SELECT owner_id,id,$1,0,0,3,true,now()-interval '2 days',now()-interval '1 minute' FROM captures`,
    [fixtureModel().embeddingModel],
  );
  const embed = down();
  const indexer = new NoteIndex(pool, { ...fixtureModel(), embed });
  for (let interval = 1; interval <= 7; interval++) {
    for (let tick = 0; tick < 5; tick++) await indexer.indexPending(owner);
    expect(embed).toHaveBeenCalledTimes(Math.min(interval, 5));
    await laterToday();
  }
});

test("notes the provider rejects do not hold back a good one", async () => {
  await note("Reject one.");
  await note("Reject two.");
  const base = fixtureModel();
  const picky: OwnerModel = {
    ...base,
    embed: async (who, texts, ...rest) => {
      if (texts.some((text) => text.startsWith("Reject")))
        throw Object.assign(new Error("model_http_error"), { status: 400 });
      return base.embed(who, texts, ...rest);
    },
  };
  const indexer = new NoteIndex(pool, picky);
  for (let tick = 0; tick < 6; tick++) {
    await indexer.indexPending(owner);
    await laterToday();
  }
  await note("A good note.");
  expect(await indexer.indexPending(owner)).toBe(1);
  await daysPass(2);
  await note("Another good note.");
  expect(await indexer.indexPending(owner)).toBe(1);
});

// 401: a wrong or expired key fails every note, like an outage.
test.each([503, 401])(
  "%i failures stop an owner's indexing at five a day",
  async (status) => {
    await many(30);
    const embed = down(status);
    const indexer = new NoteIndex(pool, { ...fixtureModel(), embed });
    for (let tick = 0; tick < 40; tick++) {
      await indexer.indexPending(owner);
      await laterToday();
    }
    expect(embed).toHaveBeenCalledTimes(5);
  },
);

test("indexing leaves half the daily budget, and a tick has a time limit", async () => {
  await many(3);
  const base = fixtureModel();
  const embed = vi.fn(base.embed);
  const limits = { dailyTokens: 100000, dailyCost: 1000 };
  const spend = (tokens: number, cost: number) =>
    pool.query(
      "INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost) VALUES($1,$2,'extract','reserved',$3,$4)",
      [crypto.randomUUID(), owner, tokens, cost],
    );
  const indexer = new NoteIndex(pool, { ...base, embed }, false, limits);
  for (const [tokens, cost] of [
    [50001, 0],
    [20000, 501],
  ]) {
    await spend(tokens!, cost!);
    expect(await indexer.indexPending(owner)).toBe(0);
    await pool.query("DELETE FROM model_usage");
  }
  expect(embed).not.toHaveBeenCalled();
  const slow: OwnerModel = {
    ...base,
    embed: async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return base.embed(...args);
    },
  };
  expect(
    await new NoteIndex(pool, slow, false, { tickMs: 10 }).indexPending(owner),
  ).toBe(1);
});

test("the worker extracts before it indexes, and reports what it indexed", async () => {
  await note("The pump is red.");
  const env = {
    MEMORY_MODE: "fixture",
    NODE_ENV: "test",
    PROCESSOR_OWNER_ID: owner,
  };
  const order: string[] = [];
  const run = ProcessingRepository.prototype.runBatch;
  vi.spyOn(ProcessingRepository.prototype, "runBatch").mockImplementation(
    function (this: ProcessingRepository, ...args) {
      order.push("extract");
      return run.apply(this, args);
    },
  );
  const index = NoteIndex.prototype.indexPending;
  vi.spyOn(NoteIndex.prototype, "indexPending").mockImplementation(function (
    this: NoteIndex,
    ...args
  ) {
    order.push("index");
    return index.apply(this, args);
  });
  const indexed: number[] = [];
  await runOwnerBatch(pool, env, undefined, (n) => indexed.push(n));
  await runOwnerBatch(pool, env, undefined, (n) => indexed.push(n));
  expect(order).toEqual(["extract", "index", "extract", "index"]);
  expect(indexed).toEqual([1, 0]);
});

const priced = {
  MEMORY_MODE: "remote",
  NODE_ENV: "test",
  MODEL_API_KEY: "k",
  MODEL_BASE_URL: "https://api.invalid/v1",
  EXTRACTION_MODEL: "m",
  EMBEDDING_MODEL: "e",
  EMBEDDING_DIMENSIONS: "32",
  MODEL_TIMEOUT_MS: "2000",
  MODEL_DAILY_TOKENS: "10000000",
  MODEL_DAILY_COST_MICROUSD: "100000000",
  MODEL_INPUT_MICROUSD_PER_MILLION: "8000000",
  MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "800000",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "10000000",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "40000000",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "20000",
};
const free = {
  ...priced,
  MODEL_LOCAL: "true",
  MODEL_BASE_URL: "http://127.0.0.1:9/v1",
  MODEL_INPUT_MICROUSD_PER_MILLION: "0",
  MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "0",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "0",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "0",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "0",
};

test.each(["MODEL_TOTAL_COST_MICROUSD", "MODEL_MONTHLY_COST_MICROUSD"])(
  "free local usage does not close the %s cap, and a tampered row still does",
  async (cap) => {
    await note("A user to bill."); // the ledger references the owner
    await pool.query("DELETE FROM model_usage");
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            data: [{ index: 0, embedding: new Array(32).fill(1) }],
            usage: { prompt_tokens: 5 },
          }),
        ),
    );
    await createOwnerModel(pool, free)!.embed(owner, ["x"], "query");
    const capped = createOwnerModel(pool, { ...priced, [cap]: "20000000" })!;
    await expect(capped.embed(owner, ["x"], "query")).resolves.toBeDefined();
    for (const tamper of [
      "input_price_microusd_per_million=1",
      "reserved_cost=1",
    ]) {
      await pool.query("DELETE FROM model_usage");
      await createOwnerModel(pool, free)!.embed(owner, ["x"], "query");
      await pool.query(`UPDATE model_usage SET ${tamper}`);
      await expect(capped.embed(owner, ["x"], "query")).rejects.toThrow(
        "model_quota_exceeded",
      );
    }
    await pool.query("DELETE FROM model_usage");
  },
);

test("without the passage table or its grant, recall uses the word match", async () => {
  const id = await note("The interface mockups are blue.");
  await index();
  const denied = {
    query: async () => {
      throw Object.assign(new Error("denied"), { code: "42501" });
    },
  } as unknown as typeof pool;
  expect(await new NoteSearch(denied, fixtureModel()).indexed(owner)).toBe(
    false,
  );
  await pool.query("ALTER TABLE note_passages RENAME TO note_passages_away");
  try {
    const result = await new RecallRepository(pool, fixtureModel()).recall(
      owner,
      "interface mockups",
    );
    expect(result.directPassages!.map((p) => p.captureId)).toEqual([id]);
  } finally {
    await pool.query("ALTER TABLE note_passages_away RENAME TO note_passages");
  }
});

test("a ranking that fails falls back to the word match", async () => {
  const id = await note("The interface mockups are blue.");
  await index();
  vi.spyOn(NoteSearch.prototype, "ranking").mockRejectedValue(
    new Error("read_deadline"),
  );
  const recall = new RecallRepository(pool, fixtureModel());
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  for (const question of [
    "interface mockups",
    "Where are the mockups? What about the interface?",
  ])
    expect(
      (await recall.recall(owner, question)).directPassages!.map(
        (p) => p.captureId,
      ),
    ).toEqual([id]);
  expect(logged.mock.calls).toContainEqual([
    JSON.stringify({ event: "memory_note_ranking_failed" }),
  ]);
});

test("a quote rejected while a later part waits is not listed", async () => {
  const rejected = "We decided to keep the interface simple and capture-first.";
  const processed = new CaptureRepository(pool, {
    processingVersion: fixtureModel().version,
  });
  const { capture } = await processed.create(owner, {
    originalText: rejected,
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await note("The garden shed needs paint.");
  await new ProcessingRepository(pool, fixtureModel()).runBatch(owner);
  await index();
  const plain = new RecallRepository(pool, fixtureModel());
  const [memory] = (await plain.detail(owner, capture.id))!.current;
  const base = fixtureModel();
  let calls = 0;
  const racing: OwnerModel = {
    ...base,
    embed: async (...args) => {
      if (++calls === 2)
        await plain.review(owner, memory!.id, {
          decision: "rejected",
          expectedVersion: 0,
          idempotencyKey: crypto.randomUUID(),
        });
      return base.embed(...args);
    },
  };
  // The second part asks for a named person, so each part keeps its own list.
  const result = await new RecallRepository(pool, racing).recall(
    owner,
    "Where is the garden shed? Which Sam leads the garden?",
  );
  expect(result.evidence).toEqual([]);
  // The first part had already listed the note.
  expect(result.directPassages).toMatchObject([
    { quote: "The garden shed needs paint." },
  ]);
  expect(calls).toBeGreaterThanOrEqual(2);
});

test("asking which project still lists the matching notes, once notes are indexed", async () => {
  const id = await note("Their interface mockups are in the blue folder.");
  const recall = new RecallRepository(pool, fixtureModel());
  const questions = [
    "Where are their mockups?",
    "Where are their mockups? What about the blue folder?",
  ];
  const before = [];
  for (const question of questions) {
    before.push(await recall.recall(owner, question));
    expect(before.at(-1)!.answer).toContain("Please clarify which project");
  }
  expect(before[0]!.directPassages).toEqual([]);
  await index();
  for (const [i, question] of questions.entries()) {
    const { directPassages, ...after } = await recall.recall(owner, question);
    const { directPassages: _, ...earlier } = before[i]!;
    expect(directPassages!.map((p) => p.captureId)).toEqual([id]);
    expect(after).toEqual(earlier);
  }
});

test("a slow question embedding is waited for once, briefly, and words answer", async () => {
  const id = await note("The interface mockups are in the blue folder.");
  await index();
  const embed = vi.fn(() => new Promise<never>(() => {}));
  const recall = new RecallRepository(pool, { ...fixtureModel(), embed });
  const started = Date.now();
  const result = await recall.recall(
    owner,
    "Where are the mockups? What about the blue folder? Is the interface there?",
  );
  expect(Date.now() - started).toBeLessThan(5000);
  expect(embed).toHaveBeenCalledTimes(1);
  expect(result.directPassages!.map((p) => p.captureId)).toEqual([id]);
  expect(result.uncertainties).toContainEqual(
    expect.stringContaining("Semantic matching was unavailable"),
  );
}, 15000);

test("a GitHub document is found only while approved and its repository selected", async () => {
  const [capture, version, observation] = [1, 2, 3].map(() =>
    crypto.randomUUID(),
  );
  await note("Unrelated."); // creates the owner
  await pool.query(
    "INSERT INTO captures(id,owner_id,type,original_text,captured_at,source,idempotency_key) VALUES($1,$2,'text','The valve is brass.',now(),'github',$3)",
    [capture, owner, crypto.randomUUID()],
  );
  for (const sql of [
    "INSERT INTO github_connections(owner_id,installation_id,account_login) VALUES($1,'1','a')",
    "INSERT INTO github_repositories(owner_id,repository_id,installation_id,full_name,default_branch,private) VALUES($1,'2','1','a/b','main',true)",
    "INSERT INTO github_documents(owner_id,repository_id,path) VALUES($1,'2','README.md')",
  ])
    await pool.query(sql, [owner]);
  await pool.query(
    "INSERT INTO github_versions(id,owner_id,repository_id,path,document_type,content_sha256,capture_id) VALUES($1,$2,'2','README.md','overview',repeat('a',64),$3)",
    [version, owner, capture],
  );
  await pool.query(
    "INSERT INTO github_observations(id,owner_id,version_id,commit_sha,blob_sha,source_url) VALUES($1,$2,$3,repeat('a',40),repeat('b',40),'https://github.com/a/b')",
    [observation, owner, version],
  );
  await pool.query("UPDATE github_documents SET current_observation_id=$1", [
    observation,
  ]);
  await index();
  const shown = async (githubApproved: boolean) => {
    const found = await new NoteSearch(pool, fixtureModel(), {
      githubApproved,
    }).search(owner, "valve");
    const reply = await new RecallRepository(pool, fixtureModel(), undefined, {
      githubApproved,
    }).recall(owner, "Where is their valve?");
    expect(reply.answer).toContain("Please clarify which project");
    return [found.passages, reply.directPassages!].map((list) =>
      list.filter((p) => p.captureId === capture),
    );
  };
  const approved = await shown(true);
  for (const list of approved) {
    expect(list).toMatchObject([{ github: true }]);
    expect(passageOrigin(list[0]!)).toBe("GitHub document");
  }
  expect(await shown(false)).toEqual([[], []]);
  await pool.query("UPDATE github_repositories SET selected=false");
  expect(await shown(true)).toEqual([[], []]);
});
