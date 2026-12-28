import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  test,
  vi,
} from "vitest";
import type {
  EvidenceRecord,
  GatherInput,
  OwnerModel,
} from "@monolith/contracts";
import {
  createModel,
  fixtureModel,
  fixtureVector,
  localDay,
  noteAnswerMessage,
} from "@monolith/memory";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import { createOwnerModel } from "@monolith/db/model";
import { NoteIndex } from "@monolith/db/note-index";
import {
  NoteRecall,
  RECORD_CHARS,
  RETRY_CHARS,
} from "@monolith/db/note-recall";
import { covers, type DecidedQuote } from "../packages/db/src/note-sql";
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
const nothing = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
/** The record's sentences, each with the number of its item. */
const lines = (input: EvidenceRecord) =>
  input.items.flatMap((item) =>
    item.passage.map((line) => ({ ...line, n: item.n })),
  );
/** Every sentence of the record, copied: what a reply that reads it all would quote. */
const quoting = (input: EvidenceRecord) =>
  lines(input).map((l) => ({ item: l.n, text: l.text }));
/** Answers by quoting every supplied line containing `find`; `during` runs inside the model call. */
function stub(
  find = "pump",
  during: (call: number) => Promise<unknown> = async () => undefined,
) {
  const inputs: EvidenceRecord[] = [];
  const base = fixtureModel();
  const model: OwnerModel = {
    ...base,
    embed: (who, texts) => base.embed(who, texts),
    answerFromNotes: async (_owner, input) => {
      inputs.push(input);
      await during(inputs.length);
      const matching = lines(input).filter((l) => l.text.includes(find));
      return {
        output: {
          quotes: matching.map((l) => ({ item: l.n, text: l.text })),
          claims: matching.map((l) => ({
            text: l.text,
            cites: [l.n],
            calc: "",
          })),
          missing: [],
          disposition: matching.length ? "answered" : "unknown",
        },
        usage: nothing,
      };
    },
  };
  return { model, inputs };
}

test("an edit or deletion while embedding publishes nothing, and failures leave notes alone", async () => {
  const id = await note("The pump is red.");
  const gone = await note("The pump is old.");
  const base = fixtureModel();
  let calls = 0;
  const racing: OwnerModel = {
    ...base,
    embed: async (who, texts) => {
      if (texts[0] === "The pump is red.")
        await captures.revise(owner, id, {
          text: "The pump is blue.",
          expectedVersion: 0,
          operationId: crypto.randomUUID(),
        });
      else await lifecycle.delete(owner, gone);
      calls++;
      return base.embed(who, texts);
    },
  };
  expect(await new NoteIndex(pool, racing).indexPending(owner)).toBe(0);
  expect(calls).toBe(2);
  expect((await pool.query("SELECT 1 FROM note_passages")).rowCount).toBe(0);
  const failing = vi.fn(async () => {
    throw new Error("model_quota_exceeded");
  });
  const quota = new NoteIndex(pool, { ...base, embed: failing });
  // The pause after a failure is per owner; keep it away from the other tests.
  await note("A note.", "2026-03-05", "quota-owner");
  expect(await quota.indexPending("quota-owner")).toBe(0);
  expect(await quota.indexPending("quota-owner")).toBe(0);
  expect(failing).toHaveBeenCalledTimes(1);
  expect((await captures.get(owner, id))?.currentText).toBe(
    "The pump is blue.",
  );
});

test("answers cite exact offsets in current text, merging adjacent sentences", async () => {
  const text =
    "🚀 Kickoff notes.\r\nThe pump is rated 40 kW. The pump ships Friday.\r\nLunch.\r\nThe spare pump is blue.";
  const id = await note(text);
  const { model } = stub();
  await new NoteIndex(pool, model).indexPending(owner);
  const result = await new NoteRecall(pool, model).recall(owner, "pump?");
  expect(result).toMatchObject({
    answerSource: "notes",
    disposition: "answered",
    missingEvidence: false,
    evidence: [],
    uncertainties: [],
  });
  const points = Array.from(text);
  expect(result.directPassages!.map((p) => p.quote)).toEqual([
    "The pump is rated 40 kW. The pump ships Friday.",
    "The spare pump is blue.",
  ]);
  for (const p of result.directPassages!) {
    expect(p.captureId).toBe(id);
    expect(points.slice(p.spanStart, p.spanEnd).join("")).toBe(p.quote);
  }
  expect(result.parts!.map((p) => p.passages)).toEqual([[1], [1], [2]]);
  expect(result.answer.split("\n")).toHaveLength(3);
});

test("recall works lexically without index rows and orders notes oldest first", async () => {
  await note("The pump moved to bay 4.", "2026-04-02");
  await note("The pump lives in bay 2.", "2026-03-02");
  await note("Ticket PO-4471 is for gaskets.", "2026-03-03");
  const { model, inputs } = stub();
  const failing = {
    ...model,
    embed: async () => {
      throw new Error("down");
    },
  };
  const result = await new NoteRecall(pool, failing).recall(
    owner,
    "Where is the pump?",
  );
  expect(inputs[0]!.items.map((n) => n.savedAt.slice(0, 10))).toEqual([
    "2026-03-02",
    "2026-04-02",
  ]);
  expect(result.uncertainties[0]).toMatch(/only word matches/);
  await new NoteRecall(pool, failing).recall(owner, "PO-4471 pump");
  expect(lines(inputs[1]!).map((l) => l.text)).toContain(
    "Ticket PO-4471 is for gaskets.",
  );
});

test("whole notes go in while there is room, and are trimmed and reported only past it", async () => {
  const filler = "Unrelated filler sentence about weather. ".repeat(100);
  const log = (i: number) =>
    `Site log ${i}.\n${filler}Before that. The pump serial is ZX${i}. After that.`;
  await note(log(0));
  const { model, inputs } = stub();
  const recall = new NoteRecall(pool, model);
  const evidence = vi.spyOn(recall as any, "evidence");
  await recall.recall(owner, "What is the pump serial?");
  expect(lines(inputs[0]!)).toHaveLength(104);
  expect(((await evidence.mock.results[0]!.value) as any).shortened).toEqual(
    [],
  );

  for (let i = 1; i < 6; i++) await note(log(i));
  await recall.recall(owner, "What is the pump serial?");
  const pass = (await evidence.mock.results.at(-1)!.value) as any;
  expect(pass.left).toEqual([]);
  expect(pass.shortened.length).toBeGreaterThan(0);
  expect(pass.shortened.length).toBeLessThan(6);
  const cut = pass.notes.filter((n: any) => pass.shortened.includes(n.row.id));
  for (const { lines } of cut) {
    const text = lines.map((l: any) => l.text).join(" ");
    expect(text).toMatch(
      /^Site log \d\. .*The pump serial is ZX\d\. After that\./u,
    );
    expect(text.length).toBeLessThan(1300);
  }
});

test("corrections are labelled and owner review decisions shape the input", async () => {
  const { capture } = await new CaptureRepository(pool, {
    processingVersion: fixtureModel().version,
  }).create(owner, {
    originalText: "We decided to keep the interface simple and capture-first.",
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const processing = new ProcessingRepository(pool, fixtureModel());
  await processing.runBatch(owner);
  const recall = new RecallRepository(pool, fixtureModel());
  const [memory] = (await recall.detail(owner, capture.id))!.current;
  expect(memory).toBeDefined();
  const { model, inputs } = stub("interface");
  const notes = new NoteRecall(pool, model);
  const review = (decision: any, expectedVersion: number) =>
    recall.review(owner, memory!.id, {
      decision,
      expectedVersion,
      idempotencyKey: crypto.randomUUID(),
    });
  await review("superseded", 0);
  await notes.recall(owner, "What about the interface?");
  expect(lines(inputs[0]!)[0]!.label).toBe("marked outdated by owner");
  await review("rejected", 1);
  const rejected = await notes.recall(owner, "What about the interface?");
  expect(inputs).toHaveLength(1);
  expect(rejected.disposition).toBe("unknown");
  await lifecycle.correct(owner, capture.id, {
    text: "The interface may show a timeline.",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const corrected = await notes.recall(owner, "What about the interface?");
  expect(lines(inputs[1]!)).toEqual([
    {
      n: 1,
      text: "The interface may show a timeline.",
      label: "owner correction",
    },
  ]);
  expect(corrected.directPassages![0]!.correctionId).toBeDefined();
  // The gathering step is told which sentence is the correction too.
  for (let i = 0; i < 9; i++) await note(`The interface note ${i}.`);
  const seen: string[] = [];
  await new NoteRecall(pool, {
    ...model,
    gatherNotes: async (_owner, input) => {
      seen.push(...input.found, ...input.notes.map((n) => n.text));
      return { output: { notes: [] }, usage: nothing };
    },
  }).recall(owner, "What about the interface?");
  expect(seen.join()).toContain(
    "(owner correction) The interface may show a timeline.",
  );
});

test.each(["delete", "edit", "correct"] as const)(
  "a %s during inference is never answered from the old text",
  async (change) => {
    const id = await note("The pump password is swordfish.");
    await note("The pump manual is in the drawer.");
    const { model, inputs } = stub("pump", async (call) => {
      if (call !== 1) return;
      if (change === "delete") await lifecycle.delete(owner, id);
      else if (change === "edit")
        await captures.revise(owner, id, {
          text: "Redacted.",
          expectedVersion: 0,
          operationId: crypto.randomUUID(),
        });
      else
        await lifecycle.correct(owner, id, {
          text: "Changed.",
          expectedVersion: 0,
          idempotencyKey: crypto.randomUUID(),
        });
    });
    const result = await new NoteRecall(pool, model).recall(owner, "pump");
    expect(inputs).toHaveLength(2);
    if (change === "correct")
      expect(lines(inputs[1]!).map((l) => l.text)).toContain("Changed.");
    else expect(JSON.stringify(result)).not.toContain("swordfish");
  },
);

test("repeated changes end in an abstention that says notes changed", async () => {
  const id = await note("The pump is red.");
  const { model, inputs } = stub("pump", async (call) => {
    await captures.revise(owner, id, {
      text: `The pump is version ${call}.`,
      expectedVersion: call - 1,
      operationId: crypto.randomUUID(),
    });
  });
  const result = await new NoteRecall(pool, model).recall(owner, "pump");
  expect(inputs).toHaveLength(2);
  expect(result.directPassages).toEqual([]);
  const said = "Your notes changed while this was being answered. Ask again.";
  expect(result).toMatchObject({
    answer: said,
    parts: [{ text: said }],
    disposition: "changed",
    uncertainties: [],
  });
});

test("another owner's notes are never retrieved, and no notes means no model call", async () => {
  await note("The pump code is 1111.", "2026-03-05", "other-owner");
  const { model, inputs } = stub();
  const index = new NoteIndex(pool, model);
  await index.indexPending("other-owner");
  const result = await new NoteRecall(pool, model).recall(owner, "pump code");
  expect(inputs).toEqual([]);
  expect(result).toMatchObject({
    answer: "Your notes don't record this.",
    disposition: "unknown",
    parts: [{ kind: "unknown" }],
  });
});

test.each(["model_quota_exceeded", "model_timeout", "bad reply"])(
  "%s falls back to matching passages",
  async (failure) => {
    await note("The pump is red.");
    const { model } = stub();
    const result = await new NoteRecall(pool, {
      ...model,
      answerFromNotes: async () => {
        if (failure !== "bad reply") throw new Error(failure);
        return { output: {}, usage: null as never };
      },
    }).recall(owner, "pump");
    expect(result.answerSource).toBeUndefined();
    expect(result.fallback).toBe("unavailable");
    expect(result.uncertainties).toContain(
      "Written answers are unavailable right now. Showing matching passages instead.",
    );
    expect(result.directPassages![0]!.quote).toBe("The pump is red.");
  },
);

const local = {
  MEMORY_MODE: "remote",
  MODEL_LOCAL: "true",
  RECALL_NOTE_ANSWERS: "true",
  MODEL_BASE_URL: "http://127.0.0.1:1/v1",
  EMBEDDING_BASE_URL: "http://[::1]:2/v1",
  EXTRACTION_MODEL: "local",
  EMBEDDING_MODEL: "mini",
  EMBEDDING_DIMENSIONS: "3",
  MODEL_REASONING_EFFORT: "omit",
  MODEL_TIMEOUT_MS: "120000",
  MODEL_DAILY_TOKENS: "100000",
  MODEL_DAILY_COST_MICROUSD: "1",
  MODEL_INPUT_MICROUSD_PER_MILLION: "0",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "0",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "0",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "0",
};
const question: EvidenceRecord = {
  question: "q",
  items: [{ n: 1, savedAt: "2026-03-05T00:00:00Z", passage: [{ text: "a" }] }],
};

test("local settings are loopback only and the switch is opt-in", () => {
  expect(createModel(local)!.answerFromNotes).toBeDefined();
  for (const off of [undefined, "false"])
    expect(
      createModel({ ...local, RECALL_NOTE_ANSWERS: off })!.answerFromNotes,
    ).toBeUndefined();
  for (const [key, value] of [
    ["RECALL_NOTE_ANSWERS", "yes"],
    ["MODEL_LOCAL", "1"],
    ["MODEL_BASE_URL", "http://192.168.1.2/v1"],
    ["MODEL_BASE_URL", "https://api.example.com/v1"],
    ["EMBEDDING_BASE_URL", "http://example.com/v1"],
    ["MODEL_TIMEOUT_MS", "120001"],
    ["MODEL_TOTAL_COST_MICROUSD", "100"],
    ["MODEL_MONTHLY_COST_MICROUSD", "100"],
    ["ANSWER_REASONING_EFFORT", "huge"],
  ])
    expect(() => createModel({ ...local, [key!]: value })).toThrow();
  const remote = { ...local, MODEL_LOCAL: undefined, MODEL_API_KEY: "k" };
  expect(() => createModel(remote)).toThrow();
});

test("a local answer call is deterministic, unauthenticated, reserved and token capped", async () => {
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          choices: [
            { finish_reason: "stop", message: { content: '{"claims":[]}' } },
          ],
          usage: { prompt_tokens: 5, completion_tokens: 5 },
        }),
      ),
  );
  await pool.query("INSERT INTO users(id) VALUES ($1)", [owner]);
  const model = createOwnerModel(pool, local)!;
  expect((await model.answerFromNotes!(owner, question)).output).toEqual({
    claims: [],
  });
  const [url, init] = fetched.mock.calls[0]!;
  expect(url).toBe("http://127.0.0.1:1/v1/chat/completions");
  expect(init!.headers).not.toHaveProperty("Authorization");
  expect(JSON.parse(String(init!.body))).toMatchObject({
    seed: 42,
    chat_template_kwargs: { enable_thinking: true },
    max_completion_tokens: 2400,
    reasoning_budget: 1300,
    response_format: { type: "json_schema", json_schema: { strict: true } },
  });
  expect(
    (
      await pool.query(
        "SELECT operation,status,reserved_cost::int AS cost FROM model_usage",
      )
    ).rows,
  ).toEqual([{ operation: "answer", status: "completed", cost: 0 }]);
  const capped = createOwnerModel(pool, {
    ...local,
    MODEL_DAILY_TOKENS: "20000",
  })!;
  await expect(capped.answerFromNotes!(owner, question)).rejects.toThrow(
    "model_quota_exceeded",
  );
});

test("the worker indexes notes for answers, and the API answers over HTTP", async () => {
  const services = createIntelligence(pool, {
    MEMORY_MODE: "fixture",
    NODE_ENV: "test",
  });
  expect(services.noteRecall).toBeNull();
  await note("The pump is red.");
  const { model } = stub();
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
    { ...services, noteRecall: new NoteRecall(pool, model) },
  );
  const ask = async (body: object) =>
    (
      await app.request("/api/recall", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      })
    ).json();
  expect(await ask({ question: "pump" })).toMatchObject({
    answerSource: "notes",
  });
  expect(
    (await ask({ question: "pump", repositoryIds: ["1"] })).answerSource,
  ).toBeUndefined();
  await pool.query("DELETE FROM note_passages");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (!String(url).endsWith("/embeddings"))
      return new Response("no", { status: 500 });
    const { input } = JSON.parse(String(init!.body));
    return new Response(
      JSON.stringify({
        data: input.map((text: string, index: number) => ({
          index,
          embedding: fixtureVector(text),
        })),
        usage: { prompt_tokens: 1 },
      }),
    );
  });
  await runOwnerBatch(pool, {
    ...local,
    EMBEDDING_DIMENSIONS: String(fixtureVector("a").length),
    PROCESSOR_OWNER_ID: owner,
  });
  expect((await pool.query("SELECT 1 FROM note_passages")).rowCount).toBe(1);
});

const sent = (input: EvidenceRecord) => lines(input).map((l) => l.text);
type Gather = NonNullable<OwnerModel["gatherNotes"]>;
/** Names every listed note holding `find`. `during` runs inside each call. */
function gatherer(
  find: string,
  during: (input: GatherInput) => Promise<unknown> = async () => undefined,
) {
  const seen: GatherInput[] = [];
  const gatherNotes: Gather = async (_owner, input) => {
    seen.push(input);
    await during(input);
    const notes = input.notes.flatMap((note, i) =>
      note.text.includes(find) ? [i + 1] : [],
    );
    return { output: { notes }, usage: nothing };
  };
  return { seen, gatherNotes };
}
const imagining =
  (...notes: string[]): NonNullable<OwnerModel["imagineNotes"]> =>
  async () => ({ output: { notes }, usage: nothing });
/** `count` notes that match "pump", newest last. */
async function crowd(count = 40) {
  for (let i = 0; i < count; i++) await note(`The pump log entry ${i}.`);
}
const failing = async (): Promise<never> => {
  throw new Error("model_quota_exceeded");
};

/** The notes set out in full, which gathering and the best eight decide. */
const full = (input: EvidenceRecord) => input.items.filter((i) => !i.other);

test("imagined notes add to the pool, every one of which is in the record", async () => {
  await crowd(12);
  await note("The impeller was swapped.");
  const { model, inputs } = stub();
  const { seen, gatherNotes } = gatherer("impeller");
  await new NoteRecall(pool, {
    ...model,
    gatherNotes,
    imagineNotes: imagining("impeller swapped last week"),
  }).recall(owner, "pump");
  expect(seen).toHaveLength(1);
  expect(seen[0]!.found).toHaveLength(8);
  expect(seen[0]!.notes).toHaveLength(5);
  expect(seen[0]!.hint).toEqual(["impeller swapped last week"]);
  expect(inputs[0]!.items).toHaveLength(13);
  expect(
    full(inputs[0]!).flatMap((i) => i.passage.map((l) => l.text)),
  ).toContain("The impeller was swapped.");
  // Note ids stay on the server.
  expect(JSON.stringify(inputs[0])).not.toContain("noteId");
});

test("notes sharing a name join the pool, never another owner's", async () => {
  await note("The pump at Ridgeline is red.");
  await note("Ridgeline gate code is 4411.");
  await note("Ridgeline spare key is 9981.", "2026-03-05", "other-owner");
  const { model, inputs } = stub();
  await new NoteRecall(pool, model).recall(owner, "pump");
  expect(sent(inputs[0]!).sort()).toEqual([
    "Ridgeline gate code is 4411.",
    "The pump at Ridgeline is red.",
  ]);
});

test("a failed imagining or linking leaves the question's own ranking", async () => {
  await note("The pump at Ridgeline is red.");
  await note("Ridgeline gate code is 4411.");
  const { model, inputs } = stub();
  const recall = new NoteRecall(pool, { ...model, imagineNotes: failing });
  vi.spyOn(recall as any, "linked").mockRejectedValue(new Error("db"));
  const result = await recall.recall(owner, "pump");
  expect(result.answerSource).toBe("notes");
  expect(sent(inputs[0]!)).toEqual(["The pump at Ridgeline is red."]);
});

test("gathering only chooses which part a note is in, and a failed batch starts no further one", async () => {
  await crowd();
  const { model, inputs } = stub();
  const { seen, gatherNotes } = gatherer("entry");
  await new NoteRecall(pool, {
    ...model,
    gatherNotes,
    gatherConcurrency: 1,
  }).recall(owner, "pump");
  expect(seen.map((input) => input.notes.length)).toEqual([28, 4]);
  expect(inputs[0]!.items).toHaveLength(40);
  // Eight kept and three from each batch.
  expect(full(inputs[0]!)).toHaveLength(14);

  const broken = vi.fn<Gather>(failing);
  await new NoteRecall(pool, {
    ...model,
    gatherNotes: broken,
    gatherConcurrency: 1,
  }).recall(owner, "pump");
  expect(broken).toHaveBeenCalledTimes(1);
  expect(inputs.at(-1)!.items).toHaveLength(40);
  expect(full(inputs.at(-1)!)).toHaveLength(8);
});

test("a hundred short notes all fit the record", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 100; i++)
    ids.push(await note(`The pump log entry ${i}.`));
  const recall = new NoteRecall(pool, stub().model);
  const pass = await (recall as any).evidence(
    owner,
    { question: "pump" },
    null,
    ids,
    new Set(ids.slice(0, 8)),
  );
  expect(pass.record.items).toHaveLength(100);
  expect(pass.left).toEqual([]);
  expect(pass.shortened).toEqual([]);
  expect(noteAnswerMessage(pass.record).length).toBeLessThan(RECORD_CHARS);
});

test("only past the budget are the lowest-ranked notes shortened, then left out, and both are reported", async () => {
  for (let i = 0; i < 30; i++)
    await note(
      `The pump entry ${i}. ${"Filler words about the weather today. ".repeat(20)}`,
    );
  const { model, inputs } = stub();
  const recall = new NoteRecall(pool, model);
  const evidence = vi.spyOn(recall as any, "evidence");
  await recall.recall(owner, "pump entry");
  const pass = (await evidence.mock.results[0]!.value) as any;
  expect(pass.shortened.length).toBeGreaterThan(0);
  expect(inputs[0]!.items.length + pass.left.length).toBe(30);
  expect(noteAnswerMessage(inputs[0]!).length).toBeLessThan(RECORD_CHARS + 500);
});

test("a note deleted or rejected between batches is not sent", async () => {
  await crowd();
  const gone = (
    await pool.query(
      "SELECT id,original_text AS text FROM captures ORDER BY id DESC",
    )
  ).rows as Array<{ id: string; text: string }>;
  const { model } = stub();
  const listed: string[] = [];
  const { seen, gatherNotes } = gatherer("nothing", async (input) => {
    listed.push(...input.notes.map((n) => n.text));
    if (seen.length !== 1) return;
    for (const { id, text } of gone)
      if (!input.found.includes(text) && !listed.includes(text))
        await lifecycle.delete(owner, id);
  });
  await new NoteRecall(pool, {
    ...model,
    gatherNotes,
    gatherConcurrency: 1,
  }).recall(owner, "pump");
  expect(seen).toHaveLength(1);
  expect(listed).toHaveLength(28);
});

test("a cut-off or unreadable reply is retried once without reasoning", async () => {
  await note("The pump is red.");
  for (const failure of ["model_output_truncated", "model_answer_invalid"]) {
    const { model } = stub();
    const reasoning: unknown[] = [];
    const answerFromNotes: NonNullable<OwnerModel["answerFromNotes"]> = (
      who,
      input,
      options,
    ) => {
      reasoning.push(options?.reasoning);
      if (reasoning.length === 1) throw new Error(failure);
      return model.answerFromNotes!(who, input);
    };
    const result = await new NoteRecall(pool, {
      ...model,
      answerFromNotes,
    }).recall(owner, "pump");
    expect(result.answerSource).toBe("notes");
    expect(reasoning).toEqual([true, false]);
  }
});

test("the deadline and the caller's abort both reach the model call", async () => {
  await note("The pump is red.");
  const { model } = stub();
  const hanging: NonNullable<OwnerModel["answerFromNotes"]> = (
    _who,
    _input,
    options,
  ) =>
    new Promise((_, reject) =>
      options!.signal!.addEventListener("abort", () =>
        reject(options!.signal!.reason),
      ),
    );
  const slow = { ...model, answerFromNotes: hanging };
  const result = await new NoteRecall(pool, slow, { deadlineMs: 2000 }).recall(
    owner,
    "pump",
  );
  expect(result.uncertainties.at(-1)).toMatch(
    /Written answers are unavailable/,
  );
  const request = new AbortController();
  setTimeout(() => request.abort(new Error("client gone")), 500);
  await expect(
    new NoteRecall(pool, slow).recall(owner, "pump", undefined, request.signal),
  ).rejects.toThrow("client gone");
});

test("the short calls have their own limits, and embedding prefixes change the model identity", async () => {
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(
    async (url) =>
      new Response(
        JSON.stringify(
          String(url).endsWith("/embeddings")
            ? {
                data: [{ index: 0, embedding: [1, 0, 0] }],
                usage: { prompt_tokens: 2 },
              }
            : {
                choices: [
                  {
                    finish_reason: "stop",
                    message: { content: '{"notes":[]}' },
                  },
                ],
                usage: { prompt_tokens: 5, completion_tokens: 5 },
              },
        ),
      ),
  );
  await pool.query("INSERT INTO users(id) VALUES ($1)", [owner]);
  const sentBody = () =>
    JSON.parse(String(fetched.mock.calls.at(-1)![1]!.body));
  const plain = createOwnerModel(pool, local)!;
  expect(plain.embeddingModel).toBe("mini");
  await plain.embed(owner, ["a"], "query");
  expect(sentBody()).toEqual({ model: "mini", input: ["a"], dimensions: 3 });
  await plain.imagineNotes!(owner, { question: "q" });
  expect(sentBody()).toMatchObject({
    max_completion_tokens: 160,
    chat_template_kwargs: { enable_thinking: false },
  });
  await plain.gatherNotes!(owner, { question: "q", found: [], notes: [] });
  expect(sentBody()).toMatchObject({ max_completion_tokens: 60 });
  const prefixed = createOwnerModel(pool, {
    ...local,
    EMBEDDING_QUERY_PREFIX: "search_query: ",
    EMBEDDING_DOCUMENT_PREFIX: "search_document: ",
  })!;
  expect(prefixed.embeddingModel).toMatch(/^mini~p[0-9a-f]{8}$/);
  expect(prefixed.version).toContain(prefixed.embeddingModel);
  for (const role of ["query", "document"] as const) {
    await prefixed.embed(owner, ["a"], role);
    expect(sentBody()).toMatchObject({
      model: "mini",
      input: [`search_${role}: a`],
    });
  }
  expect(
    (
      await pool.query(
        "SELECT DISTINCT operation FROM model_usage ORDER BY operation",
      )
    ).rows,
  ).toEqual([
    { operation: "embed" },
    { operation: "gather" },
    { operation: "imagine" },
  ]);
});

test("an unwritten value and a missing citation are warned about, never removed", async () => {
  await note("The pump is red.");
  const { model } = stub();
  const reply: OwnerModel = {
    ...model,
    answerFromNotes: async (_owner, input) => ({
      output: {
        quotes: quoting(input),
        claims: [
          { text: "The pump is red.", cites: [1], calc: "" },
          { text: "The pump is 9 kW.", cites: [1], calc: "" },
          { text: "It is loud.", cites: [], calc: "" },
        ],
        missing: [],
        disposition: "answered",
      },
      usage: nothing,
    }),
  };
  const result = await new NoteRecall(pool, reply).recall(owner, "pump");
  expect(result.disposition).toBe("answered");
  expect(result.answer.split("\n")).toHaveLength(3);
  expect(result.parts).toMatchObject([
    { supported: true, passages: [1] },
    { supported: false, unverified: ["9"], passages: [1] },
    { supported: false, warnings: ["uncited"], passages: [] },
  ]);
});

test("text deleted during a failed reasoning call is not sent again", async () => {
  const gone = await note("The pump is secret.");
  await note("The pump is red.");
  const { model, inputs } = stub();
  const failsOnce: OwnerModel = {
    ...model,
    answerFromNotes: async (who, input, options) => {
      if (!inputs.length) {
        inputs.push(input);
        await lifecycle.delete(owner, gone);
        throw new Error("model_output_truncated");
      }
      return model.answerFromNotes!(who, input, options);
    },
  };
  await new NoteRecall(pool, failsOnce).recall(owner, "pump");
  expect(inputs).toHaveLength(2);
  expect(sent(inputs[1]!)).toEqual(["The pump is red."]);
});

test("a slow or unaffordable reasoning answer gives way to one without", async () => {
  await note("The pump is red.");
  const { model } = stub();
  const asked: boolean[] = [];
  const slow: OwnerModel = {
    ...model,
    answerFromNotes: (who, input, options) => {
      asked.push(options!.reasoning!);
      if (!options!.reasoning)
        return model.answerFromNotes!(who, input, options);
      return new Promise((_, reject) =>
        options!.signal!.addEventListener("abort", () =>
          reject(options!.signal!.reason),
        ),
      );
    },
  };
  const result = await new NoteRecall(pool, slow, { deadlineMs: 2000 }).recall(
    owner,
    "pump",
  );
  expect(result.answer).toBe("The pump is red.");
  expect(asked).toEqual([true, false]);
  // Earlier steps used the time: only the quick call is made.
  asked.length = 0;
  const late = await new NoteRecall(
    pool,
    {
      ...slow,
      // Ignores its signal and leaves less than the reserve.
      imagineNotes: () => new Promise((resolve) => setTimeout(resolve, 1300)),
    },
    { deadlineMs: 1600 },
  ).recall(owner, "pump");
  expect(asked).toEqual([false]);
  expect(late.answer).toBe("The pump is red.");
});

test("a ranking or loading failure falls back to the earlier recall", async () => {
  await note("The pump is red.");
  const { model } = stub();
  const recall = new NoteRecall(pool, model);
  vi.spyOn(recall as any, "search").mockRejectedValue(new Error("db"));
  const result = await recall.recall(owner, "pump");
  expect(result.directPassages![0]!.quote).toBe("The pump is red.");
  expect(result.uncertainties.at(-1)).toMatch(
    /Written answers are unavailable/,
  );
});

test("a rejected quote covers a sentence only when it is most of it", () => {
  const sentence = (text: string, start = 0) => ({
    text,
    start,
    end: start + text.length,
  });
  const where = { source: "capture" as const, noteVersion: 1 };
  const quote = (
    text: string,
    start = 500,
    noteVersion: number | null = 1,
  ): DecidedQuote => ({
    text,
    source: "capture",
    start,
    end: start + text.length,
    noteVersion,
    correctionId: null,
  });
  const is = (text: string, q: DecidedQuote) =>
    covers(sentence(text), where, [q]);
  // Containing the rejected statement, or lying inside it.
  expect(is("Yes, the pump is red.", quote("the pump is red"))).toBe(true);
  expect(is("The pump is red.", quote("I think the pump is red now"))).toBe(
    true,
  );
  // Whole words only.
  expect(is("No.", quote("Not today"))).toBe(false);
  // A fragment does not silence a long sentence.
  expect(
    is(
      "Sam moved the budget review to Tuesday and booked the large room.",
      quote("large room"),
    ),
  ).toBe(false);
  // Stored offsets decide on the same text, whatever the words.
  expect(is("The pump is red.", quote("pump is red", 4))).toBe(true);
  expect(
    is("The pump is red and Ana ordered two gaskets.", quote("The pump", 0)),
  ).toBe(false);
});

test("relative words use the revision's own day in the owner's zone", async () => {
  const id = await note("Nothing yet.", "2026-01-05");
  await captures.revise(owner, id, {
    // A sentence added, not one written over another.
    text: "Nothing yet.\nThe pump ships tomorrow.",
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  const { rows } = await pool.query(
    "SELECT created_at FROM note_revisions WHERE capture_id=$1",
    [id],
  );
  const { model, inputs } = stub();
  const recall = new NoteRecall(pool, model);
  const zone = "Pacific/Kiritimati";
  await recall.recall(owner, "pump", undefined, undefined, zone);
  await recall.recall(owner, "pump");
  expect(inputs[0]!.items[0]!.savedDay).toBe(
    localDay(rows[0].created_at, zone),
  );
  expect(noteAnswerMessage(inputs[0]!)).toContain("tomorrow =");
  expect(inputs[1]!.items[0]!.savedDay).toBeUndefined();
  expect(noteAnswerMessage(inputs[1]!)).not.toContain("tomorrow =");
});

test("the recall request takes a valid time zone and nothing else", async () => {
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
    createIntelligence(pool, { MEMORY_MODE: "fixture", NODE_ENV: "test" }),
  );
  const status = async (timeZone: string) =>
    (
      await app.request("/api/recall", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ question: "pump", timeZone }),
      })
    ).status;
  expect(await status("America/Phoenix")).toBe(200);
  // Unknown to this server is as good as absent, never a failed question.
  expect(await status("Mars/Olympus")).toBe(200);
  expect(await status("Etc/Unknown")).toBe(200);
  const said = await (await app.request("/api/intelligence/status")).json();
  expect(said.noteAnswers).toBeUndefined();
});

test("the model key is not sent to another origin's embedding server", async () => {
  const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          data: [{ index: 0, embedding: [1, 0, 0] }],
          usage: { prompt_tokens: 1 },
        }),
      ),
  );
  const keyed = { ...local, MODEL_API_KEY: "model-key" };
  for (const extra of [
    { EMBEDDING_BASE_URL: undefined },
    { EMBEDDING_BASE_URL: "http://127.0.0.1:1/other" },
    { EMBEDDING_BASE_URL: "http://[::1]:2/v1" },
    {
      EMBEDDING_BASE_URL: "http://[::1]:2/v1",
      EMBEDDING_API_KEY: "embedding-key",
    },
  ])
    await createModel({ ...keyed, ...extra })!.embed(owner, ["a"]);
  expect(
    fetched.mock.calls.map(
      ([, init]) => (init!.headers as Record<string, string>).Authorization,
    ),
  ).toEqual([
    "Bearer model-key",
    "Bearer model-key",
    undefined,
    "Bearer embedding-key",
  ]);
});

test("a rejected statement inside a longer sentence is neither restated nor shown", async () => {
  const sentence =
    "I heard that Sam is allergic to walnuts from his sister while we were planning the spring picnic at Dana's house.";
  const quote = "Sam is allergic to walnuts";
  const start = sentence.indexOf(quote);
  const extraction: OwnerModel = {
    ...fixtureModel(),
    async extract() {
      return {
        usage: null as never,
        organization: { collections: [] },
        candidates: [
          {
            kind: "fact",
            source: "capture",
            start,
            end: start + quote.length,
            subject: "Sam",
            predicate: "allergy",
            value: "walnuts",
            entities: [],
            temporal: "current",
            attribution: "owner",
            confidence: 0.9,
            durable: true,
          },
        ],
      };
    },
  };
  const { capture } = await new CaptureRepository(pool, {
    processingVersion: extraction.version,
  }).create(owner, {
    originalText: sentence,
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, extraction).runBatch(owner);
  const recall = new RecallRepository(pool, fixtureModel());
  const [memory] = (await recall.detail(owner, capture.id))!.current;
  expect(memory!.quote).toBe(quote);
  await recall.review(owner, memory!.id, {
    decision: "rejected",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const saying = (...texts: string[]) => {
    const { model, inputs } = stub();
    model.answerFromNotes = async (_owner, input) => {
      inputs.push(input);
      return {
        output: {
          quotes: quoting(input),
          claims: texts.map((text) => ({ text, cites: [1], calc: "" })),
          missing: [],
          disposition: "answered",
        },
        usage: null as never,
      };
    };
    return new NoteRecall(pool, model);
  };
  const question = "Is Sam allergic to walnuts?";
  const restated = await saying("Sam is allergic to walnuts.").recall(
    owner,
    question,
  );
  expect(restated.parts).toMatchObject([
    { supported: false, warnings: ["rejected"] },
  ]);
  const other = await saying(
    "You were planning the spring picnic at Dana's house.",
    "Sam is allergic to walnuts.",
  ).recall(owner, question);
  expect(other.parts![0]!.warnings).toBeUndefined();
  expect(other.parts![1]!.warnings).toEqual(["rejected"]);
});

/** A note whose rejected statement is part of a longer sentence, and a model that claims what it is told to. */
async function rejectedParking() {
  const quote = "Sam pays $40 a month for parking";
  const sentence = `${quote} and keeps the gate remote in the blue bowl.`;
  const extraction: OwnerModel = {
    ...fixtureModel(),
    async extract() {
      return {
        usage: null as never,
        organization: { collections: [] },
        candidates: [
          {
            kind: "fact",
            source: "capture",
            start: 0,
            end: quote.length,
            subject: "Sam",
            predicate: "parking",
            value: "$40",
            entities: [],
            temporal: "current",
            attribution: "owner",
            confidence: 0.9,
            durable: true,
          },
        ],
      };
    },
  };
  const { capture } = await new CaptureRepository(pool, {
    processingVersion: extraction.version,
  }).create(owner, {
    originalText: sentence,
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await new ProcessingRepository(pool, extraction).runBatch(owner);
  const recall = new RecallRepository(pool, fixtureModel());
  const [memory] = (await recall.detail(owner, capture.id))!.current;
  await recall.review(owner, memory!.id, {
    decision: "rejected",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const claiming = (text: string, find: string) => {
    const { model } = stub();
    model.answerFromNotes = async (_owner, input) => ({
      output: {
        quotes: quoting(input),
        claims: [
          {
            text,
            cites: lines(input)
              .filter((line) => line.text.includes(find))
              .map((line) => line.n)
              .slice(-1),
            calc: "",
          },
        ],
        missing: [],
        disposition: "answered",
      },
      usage: null as never,
    });
    return new NoteRecall(pool, model).recall(owner, "What does Sam pay?");
  };
  return { id: capture.id, quote, claiming };
}
const fifty = "Sam pays $50 a month for parking.";

test("an edit that replaces a rejected figure can be answered", async () => {
  const { id, claiming } = await rejectedParking();
  await captures.revise(owner, id, {
    text: fifty,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  const result = await claiming(fifty, "$50");
  expect(result.answer).toBe(fifty);
  expect(result.disposition).toBe("answered");
});

test("a correction that replaces a rejected figure can be answered", async () => {
  const { id, quote, claiming } = await rejectedParking();
  await lifecycle.correct(owner, id, {
    text: fifty,
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  expect((await claiming(fifty, "$50")).answer).toBe(fifty);
  // The original sentence is still supplied, and the rejected figure is warned about.
  expect((await claiming(`${quote}.`, "$40")).parts![0]!.warnings).toContain(
    "rejected",
  );
});

test("a rejection still applies when a new version states the same fact again", async () => {
  const { id, quote, claiming } = await rejectedParking();
  await captures.revise(owner, id, {
    text: `Still true: ${quote} and the gate code changed.`,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  const result = await claiming(`${quote}.`, "$40");
  expect(result.parts![0]!.warnings).toContain("rejected");
});

test("a sum may not use a figure more often than the note states it", async () => {
  await note("Ben paid $40 for paint.");
  const { model } = stub();
  const result = await new NoteRecall(pool, {
    ...model,
    answerFromNotes: async () => ({
      output: {
        claims: [
          { text: "Ben paid $80 for paint.", cites: [1], calc: "40 + 40 = 80" },
        ],
        missing: [],
        disposition: "answered",
      },
      usage: nothing,
    }),
  }).recall(owner, "paint");
  expect(result.disposition).toBe("unknown");
});

const editZone = "America/Los_Angeles";
/** Saves `text` as the next version; the revision table is immutable, so its day is set around that. */
async function revisedAt(
  id: string,
  version: number,
  text: string,
  at: string,
) {
  await captures.revise(owner, id, {
    text,
    expectedVersion: version,
    operationId: crypto.randomUUID(),
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "ALTER TABLE note_revisions DISABLE TRIGGER note_revisions_immutable",
    );
    await client.query(
      "UPDATE note_revisions SET created_at=$3 WHERE capture_id=$1 AND version=$2",
      [id, version + 1, at],
    );
    await client.query(
      "ALTER TABLE note_revisions ENABLE TRIGGER note_revisions_immutable",
    );
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}
/** Recall over an edited note with a model that states `claims`, citing the sentence that has `cite`. */
async function asked(claims: Array<[string, string]>) {
  const base = stub("");
  const inputs: EvidenceRecord[] = [];
  const model: OwnerModel = {
    ...base.model,
    answerFromNotes: async (_owner, input) => {
      inputs.push(input);
      return {
        output: {
          quotes: quoting(input),
          // A plain sentence leads, so that every claim under test comes after one.
          claims: [["Here it is.", claims[0]![1]] as const, ...claims].map(
            ([text, cite]) => ({
              text,
              cites: [lines(input).find((l) => l.text.includes(cite!))!.n],
              calc: "",
            }),
          ),
          missing: [],
          disposition: "answered",
        },
        usage: nothing,
      };
    },
  };
  const result = await new NoteRecall(pool, model).recall(
    owner,
    "what happened at the flat?",
    undefined,
    undefined,
    editZone,
  );
  return {
    released: (result.parts ?? [])
      .slice(1)
      .filter((part) => part.supported)
      .map((part) => part.text),
    input: inputs[0]!,
  };
}

test("a sentence added by an edit was noted that day, the rest on the note's", async () => {
  const id = await note("Toured the Alder Street flat.", "2026-03-03");
  await revisedAt(
    id,
    0,
    "Toured the Alder Street flat.\nSigned the lease.",
    "2026-04-10T19:00:00Z",
  );
  const { released, input } = await asked([
    ["You noted on March 3, 2026 that you signed the lease.", "Signed"],
    ["You noted on April 10, 2026 that you signed the lease.", "Signed"],
    ["You noted on March 3, 2026 that you toured the flat.", "Toured"],
    ["You signed the lease on April 10, 2026.", "Signed"],
  ]);
  expect(released).toEqual([
    "You noted on April 10, 2026 that you signed the lease.",
    "You noted on March 3, 2026 that you toured the flat.",
    "You signed the lease on April 10, 2026.",
  ]);
  const header =
    'Item 1, saved 2026-03-03 (Tuesday), edited 2026-04-10 (a sentence marked "added"';
  const prompt = noteAnswerMessage(input);
  expect(prompt).toContain(header);
  expect(prompt).toContain("(added 2026-04-10) Signed the lease.");
});

test.each([
  ["Sent teh flat deposit.", "Sent the flat deposit."],
  ["Ate Ramen at the flat.", "Ate Raman at the flat."],
  ["Toured the flat.", "Toured the flat with Jo."],
  ["The flat fee was $320.", "The flat fee was $230."],
  ["Flat boiler fixed?", "Flat boiler fixed."],
  ["- [ ] Paint the flat.", "- [x] Paint the flat."],
  ["Flat rent paid by Jo next week.", "Flat rent paid."],
  ["The flat deposit is not paid.", "The flat deposit is paid."],
])(
  "a sentence changed in place has no known day: %s",
  async (before, after) => {
    const id = await note(before, "2026-03-03");
    await revisedAt(id, 0, after, "2026-04-10T19:00:00Z");
    const fact = after.replace("- [x] ", "");
    const dated = (day: string) => `${fact.slice(0, -1)} on ${day}, 2026.`;
    const { released, input } = await asked(
      [fact, dated("March 3"), dated("April 10")].map((claim) => [
        claim,
        "lat",
      ]),
    );
    expect(released).toEqual([fact]);
    const changed = "(first written 2026-03-03, changed 2026-04-10)";
    expect(noteAnswerMessage(input)).toContain(`${changed} ${after}`);
  },
);

test("a date written in a changed sentence still dates it", async () => {
  const id = await note("Flat keys come April 2.", "2026-03-03");
  await revisedAt(
    id,
    0,
    "Flat keys come April 2 with Jo.",
    "2026-04-10T19:00:00Z",
  );
  const { released } = await asked([["Flat keys come April 2.", "keys"]]);
  expect(released).toEqual(["Flat keys come April 2."]);
});

test("a calculation from a corrected figure is shown as unverified", async () => {
  const id = await note("You lent Ana $300 for the flat. Ana paid back $100.");
  await lifecycle.correct(owner, id, {
    text: "It was $250 I lent Ana, not $300.",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const base = stub("");
  const result = await new NoteRecall(pool, {
    ...base.model,
    answerFromNotes: async (_owner, input) => ({
      output: {
        quotes: quoting(input),
        claims: [
          {
            text: "Ana still owes you $200.",
            cites: lines(input).map((line) => line.n),
            calc: "300 - 100 = 200",
          },
        ],
        missing: [],
        disposition: "answered",
      },
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
    }),
  }).recall(owner, "what does Ana owe for the flat?");
  expect(result.parts).toMatchObject([
    { text: "Ana still owes you $200.", supported: false },
  ]);
});

test("the day an edit's words were added is the owner's day, not the UTC one", async () => {
  // May 4 22:30 in Los Angeles is May 5 in UTC, as is the next morning's edit.
  const { capture } = await captures.create(owner, {
    originalText: "Flat viewing booked.",
    capturedAt: "2026-05-04T20:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await revisedAt(
    capture.id,
    0,
    "Flat viewing booked.\nKeys come tomorrow.",
    "2026-05-05T05:30:00Z",
  );
  await revisedAt(
    capture.id,
    1,
    "Flat viewing booked.\nKeys come tomorrow.\nPack boxes.",
    "2026-05-05T17:00:00Z",
  );
  const { input } = await asked([["Keys come May 5.", "Keys"]]);
  expect(noteAnswerMessage(input)).toContain("{tomorrow = Tue May 5, 2026}");
});

test.each([
  ["Alder Street flat\nToured it, liked it.", "Signed the lease."],
  ["Flat boiler repair by Ferris.", "Leak fixed."],
])(
  "an old title or sentence does not date one added later: %s",
  async (before, more) => {
    const id = await note(before, "2026-03-03");
    await revisedAt(id, 0, `${before}\n${more}`, "2026-04-10T19:00:00Z");
    const fact = more.slice(0, -1);
    const { released } = await asked([
      [`${fact} on March 3, 2026.`, more],
      [`${fact} on April 10, 2026.`, more],
      [`${fact}.`, more],
    ]);
    expect(released).toContain(`${fact}.`);
    expect(released.join()).not.toContain("March 3");
  },
);

test("a changed sentence is not dated by its title, or by naming the month", async () => {
  const id = await note("Alder flat deposit\nNot paid yet.", "2026-03-03");
  await revisedAt(
    id,
    0,
    "Alder flat deposit\nPaid by card.",
    "2026-04-10T19:00:00Z",
  );
  const { released } = await asked(
    [
      "You paid the Alder deposit by card on March 3, 2026.",
      "You paid the Alder deposit by card in early March.",
      "You paid the Alder deposit by card mid-April.",
      "You paid the Alder deposit by card around March.",
      "You paid the Alder deposit by card today.",
      "You paid the Alder deposit by card yesterday.",
      "You paid the Alder deposit by card.",
    ].map((claim) => [claim, "Paid"]),
  );
  // A day or month the changed sentence was never dated by is refused; "today" is left to the check.
  expect(released).toContain("You paid the Alder deposit by card.");
  expect(released.join()).not.toContain("March");
});

test("a rewrite beyond recognition has no known day either", async () => {
  const id = await note("Flat boiler broken.", "2026-03-03");
  await revisedAt(id, 0, "Ferris fixed the flat.", "2026-04-10T19:00:00Z");
  const { input } = await asked([["x", "Ferris"]]);
  expect(noteAnswerMessage(input)).toContain(
    "(first written 2026-03-03, changed 2026-04-10) Ferris fixed the flat.",
  );
});

test('"3/3" written in a note allows March 3', async () => {
  const id = await note("Flat deposit due.", "2026-03-03");
  await revisedAt(id, 0, "Flat deposit paid on 3/3.", "2026-04-10T19:00:00Z");
  const { released } = await asked([
    ["You paid the flat deposit on March 3.", "paid"],
  ]);
  expect(released).toEqual(["You paid the flat deposit on March 3."]);
});

test("only the day of what is cited dates a claim, never that of a changed sentence", async () => {
  const id = await note("Alder flat deposit\nNot paid yet.", "2026-03-03");
  await revisedAt(
    id,
    0,
    "Alder flat deposit\nPaid by card.",
    "2026-04-10T19:00:00Z",
  );
  const { released } = await asked([
    ["You noted the Alder flat deposit on March 3, 2026.", "Alder"],
    ["You noted the Alder flat deposit on April 10, 2026.", "Alder"],
  ]);
  // The title was written on March 3; whether it dates the payment is the check's question.
  expect(released).toEqual([
    "You noted the Alder flat deposit on March 3, 2026.",
  ]);
});

/**
 * Two notes, only one of which the question finds. `replies` is what the model returns on each call, its
 * quotes and claims citing the record item that holds the same words.
 */
const SUPPLIED = "Halvorsen invoice arrived.";
const RED = "The pump is red, invoice pending.";
type Reply = { quotes?: string[]; claims?: string[]; missing?: string[] };
async function retrying(
  replies: Reply[],
  options: {
    during?: (call: number) => Promise<unknown>;
    quoteFirst?: boolean;
  } = {},
) {
  const first = await note(RED);
  const other = await note(SUPPLIED, "2026-03-04");
  const inputs: EvidenceRecord[] = [];
  const { seen, gatherNotes } = gatherer("Halvorsen");
  const model: OwnerModel = {
    ...stub().model,
    gatherNotes,
    answerFromNotes: async (_owner, input) => {
      inputs.push(input);
      await options.during?.(inputs.length);
      const reply = replies[inputs.length - 1] ?? replies.at(-1)!;
      const item = (text: string) =>
        lines(input).find((l) => l.text === text)?.n ?? 99;
      return {
        output: {
          quotes: (reply.quotes ?? []).map((text) => ({
            item: item(text),
            text,
          })),
          claims: (reply.claims ?? []).map((text) => ({
            text,
            cites: [item(text)],
            calc: "",
          })),
          missing: reply.missing ?? [],
          disposition: reply.claims?.length ? "answered" : "unknown",
        },
        usage: nothing,
      };
    },
  };
  const ask = () =>
    new NoteRecall(pool, model, { quoteFirst: options.quoteFirst }).recall(
      owner,
      "pump",
    );
  return { ask, inputs, seen, first, other, model };
}
const answered = { quotes: [SUPPLIED], claims: [SUPPLIED] };

test("an unknown is searched for once, and the second record holds all of the first", async () => {
  const { ask, inputs, seen } = await retrying([
    { missing: ["the Halvorsen invoice"] },
    answered,
  ]);
  const result = await ask();
  expect(result.answer).toBe(SUPPLIED);
  expect(seen[0]!.hint).toEqual(["the Halvorsen invoice"]);
  expect(inputs).toHaveLength(2);
  expect(sent(inputs[1]!)).toEqual(expect.arrayContaining(sent(inputs[0]!)));
});

test("the retry adds notes and keeps every note of the first record", async () => {
  await crowd(20);
  const added = await note("Gasket supplier is Orrin.", "2026-03-06");
  const { model } = stub();
  const recall = new NoteRecall(pool, {
    ...model,
    answerFromNotes: async () => ({
      output: {
        quotes: [],
        claims: [],
        missing: ["the gasket supplier"],
        disposition: "unknown",
      },
      usage: nothing,
    }),
  });
  const real = (recall as any).search.bind(recall);
  vi.spyOn(recall as any, "search").mockImplementation(async (...args) => {
    const found = await real(...args);
    return { ...found, pool: found.pool.filter((id: string) => id !== added) };
  });
  const evidence = vi.spyOn(recall as any, "evidence");
  await recall.recall(owner, "pump");
  const [first, second] = (await Promise.all(
    evidence.mock.results.map((r) => r.value),
  )) as any[];
  const ids = (pass: any) => pass.notes.map((n: any) => n.row.id);
  expect(ids(first)).not.toContain(added);
  expect(ids(second)).toContain(added);
  expect(ids(second)).toEqual(expect.arrayContaining(ids(first)));
  expect(second.record.items.length).toBe(first.record.items.length + 1);
});

test("a retry that says unknown beside a quote the record holds answers with that sentence, cited", async () => {
  const { ask, inputs } = await retrying([
    { missing: ["the invoice"] },
    { quotes: [SUPPLIED] },
  ]);
  const result = await ask();
  expect(inputs).toHaveLength(2);
  expect(result).toMatchObject({ disposition: "answered", answer: SUPPLIED });
  expect(result.directPassages).toMatchObject([{ quote: SUPPLIED }]);
  expect(result.parts).toMatchObject([{ passages: [1], supported: true }]);
});

test("a first unknown beside a quote stays unknown unless the retry quotes too", async () => {
  const { ask, inputs } = await retrying([{ quotes: [RED] }, {}]);
  expect((await ask()).disposition).toBe("unknown");
  expect(inputs).toHaveLength(2);
});

test("claims with no confirmed quote are searched again, and then not in the notes with the nearest", async () => {
  const { ask, inputs } = await retrying([
    { claims: [RED], quotes: ["The pump came from Mars."] },
    { claims: [RED] },
  ]);
  const result = await ask();
  expect(inputs).toHaveLength(2);
  expect(result).toMatchObject({
    answer: "Your notes don't record this.",
    disposition: "unknown",
    parts: [{ kind: "unknown" }],
  });
  expect(result.directPassages!.map((p) => p.quote)).toContain(RED);
  expect(result.fallback).toBeUndefined();
});

test("without quote first, claims are enough and only unknown is searched again", async () => {
  const run = await retrying([{ claims: [RED] }], { quoteFirst: false });
  expect((await run.ask()).answer).toBe(RED);
  expect(run.inputs).toHaveLength(1);
});

test("a full answer is not searched again, warned or not, and no notes at all means no call", async () => {
  const full = await retrying([
    { quotes: [RED], claims: [RED, "It cost $912."] },
  ]);
  expect((await full.ask()).parts).toHaveLength(2);
  expect(full.seen).toEqual([]);
  expect(full.inputs).toHaveLength(1);
  await pool.query("TRUNCATE users CASCADE");
  const none = await retrying([answered]);
  await lifecycle.delete(owner, none.first);
  await lifecycle.delete(owner, none.other);
  expect((await none.ask()).disposition).toBe("unknown");
  expect(none.inputs).toEqual([]);
  expect(none.seen).toEqual([]);
});

test("one retry to a question, though a note changes under it", async () => {
  let edited = "";
  const run = await retrying([{}], {
    during: async (call) => {
      if (call === 2)
        await captures.revise(owner, edited, {
          text: "The pump is red, invoice still pending.",
          expectedVersion: 0,
          operationId: crypto.randomUUID(),
        });
    },
  });
  edited = run.first;
  await run.ask();
  // The first answer and its retry, then the fresh answer for the changed notes.
  expect(run.inputs).toHaveLength(3);
});

test("a retry over the usage limit leaves the first reply standing", async () => {
  const { ask } = await retrying([{}, answered], {
    during: async (call) => {
      if (call === 2) throw new Error("model_budget_exceeded");
    },
  });
  const result = await ask();
  expect(result.disposition).toBe("unknown");
  expect(result.fallback).toBeUndefined();
});

test("no retry when too little of the request is left", async () => {
  const { model, seen } = await retrying([{}]);
  const now = performance.now.bind(performance);
  let passed = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now() + passed);
  const recall = new NoteRecall(pool, model);
  const write = (NoteRecall.prototype as any).write;
  vi.spyOn(recall as any, "write").mockImplementation(async (...args) => {
    const written = await write.apply(recall, args);
    passed = 70_000;
    return written;
  });
  await recall.recall(owner, "pump");
  expect(seen).toEqual([]);
});

test("a note deleted or edited during the retry is not answered from", async () => {
  for (const change of ["delete", "edit"] as const) {
    await pool.query("TRUNCATE users CASCADE");
    let other = "";
    const run = await retrying([{}, answered], {
      during: async (call) => {
        if (call !== 2) return;
        if (change === "delete") await lifecycle.delete(owner, other);
        else
          await captures.revise(owner, other, {
            text: "Redacted.",
            expectedVersion: 0,
            operationId: crypto.randomUUID(),
          });
      },
    });
    other = run.other;
    const result = await run.ask();
    expect(JSON.stringify(result), change).not.toContain("invoice arrived");
  }
});

test("a note changed after it was answered from is answered again, and every citation opens", async () => {
  const id = await note("The pump is red.");
  const { model, inputs } = stub();
  const recall = new NoteRecall(pool, model);
  const respond = (NoteRecall.prototype as any).respond;
  let changed = false;
  vi.spyOn(recall as any, "respond").mockImplementation(async (...args) => {
    const response = await respond.apply(recall, args);
    if (!changed) {
      changed = true;
      await captures.revise(owner, id, {
        text: "The pump is blue.",
        expectedVersion: 0,
        operationId: crypto.randomUUID(),
      });
    }
    return response;
  });
  const result = await recall.recall(owner, "pump");
  expect(inputs).toHaveLength(2);
  expect(result.directPassages).toMatchObject([
    { quote: "The pump is blue.", noteVersion: 1 },
  ]);
});

test("a note cut down in the first record is whole again once the retry picks it", async () => {
  for (let i = 0; i < 30; i++)
    await note(
      `The pump entry ${i}. ${"Filler words about the weather today. ".repeat(20)}`,
    );
  const recall = new NoteRecall(pool, stub().model) as any;
  const ids = (
    await pool.query("SELECT id FROM captures ORDER BY id")
  ).rows.map((row) => row.id as string);
  const asked = { question: "pump entry" };
  const first = await recall.evidence(owner, asked, null, ids, new Set());
  const cut = first.shortened[0] as string;
  const linesOf = (pass: any) =>
    pass.notes.find((n: any) => n.row.id === cut).lines.length;
  // The retry also finds more than the room left can hold.
  for (let i = 30; i < 50; i++)
    ids.push(
      await note(
        `The pump entry ${i}. ${"Filler words about the weather today. ".repeat(20)}`,
      ),
    );
  expect(linesOf(first)).toBe(1);
  const second = await recall.evidence(
    owner,
    asked,
    null,
    ids,
    new Set([cut]),
    {
      keep: first.notes,
    },
  );
  expect(linesOf(second)).toBe(21);
  expect(second.shortened).not.toContain(cut);
  expect(second.shortened.length).toBeGreaterThan(0);
  expect(noteAnswerMessage(second.record).length).toBeLessThan(
    RETRY_CHARS + 500,
  );
});

test("a note deleted while the retry gathers is not sent again", async () => {
  await crowd(20);
  const id = await note("The pump password is swordfish.");
  let deleted = false;
  const after: string[] = [];
  const answers: EvidenceRecord[] = [];
  const { gatherNotes } = gatherer("nothing");
  const model: OwnerModel = {
    ...stub().model,
    gatherNotes: async (who, input, options) => {
      if (deleted) after.push(JSON.stringify(input));
      else if (answers.length) {
        deleted = true;
        await lifecycle.delete(owner, id);
      }
      return gatherNotes(who, input, options);
    },
    answerFromNotes: async (_owner, input) => {
      if (deleted) after.push(JSON.stringify(input));
      answers.push(input);
      return {
        output: {
          quotes: [],
          claims: [],
          missing: ["the warranty"],
          disposition: "unknown",
        },
        usage: nothing,
      };
    },
  };
  await new NoteRecall(pool, model).recall(owner, "pump password");
  expect(deleted).toBe(true);
  expect(after.length).toBeGreaterThan(0);
  expect(after.join()).not.toContain("swordfish");
});

test("a correction saved just before the response is answered again with it", async () => {
  const id = await note("The pump is red.");
  const { model, inputs } = stub();
  const recall = new NoteRecall(pool, model);
  const verify = (NoteRecall.prototype as any).verify;
  let corrected = false;
  vi.spyOn(recall as any, "verify").mockImplementation(async (...args) => {
    if (!corrected) {
      corrected = true;
      await lifecycle.correct(owner, id, {
        text: "The pump is blue.",
        expectedVersion: 0,
        idempotencyKey: crypto.randomUUID(),
      });
    }
    return verify.apply(recall, args);
  });
  await recall.recall(owner, "pump");
  expect(inputs).toHaveLength(2);
  expect(sent(inputs[1]!)).toContain("The pump is blue.");
});

test("the fallback reads GitHub documents only when they are approved", async () => {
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
  await new NoteIndex(pool, fixtureModel()).indexPending(owner);
  const model: OwnerModel = {
    ...stub().model,
    answerFromNotes: async () => {
      throw new Error("model_timeout");
    },
  };
  const result = async (githubApproved: boolean) =>
    JSON.stringify(
      await new NoteRecall(pool, model, { githubApproved }).recall(
        owner,
        "valve brass",
      ),
    );
  expect(await result(true)).toContain("brass");
  expect(await result(false)).not.toContain("brass");
});

test("gathering stops at the first sign that the notes changed", async () => {
  await crowd(90);
  const { seen, gatherNotes } = gatherer("nothing");
  const recall = new NoteRecall(pool, {
    ...stub().model,
    gatherNotes,
    gatherConcurrency: 1,
  }) as any;
  const ids = (await pool.query("SELECT id FROM captures")).rows.map(
    (row) => row.id as string,
  );
  const current = vi.fn(async () => false);
  await recall.gather(
    owner,
    { question: "pump" },
    [],
    ids,
    [],
    null,
    new AbortController().signal,
    current,
  );
  expect(seen).toEqual([]);
  expect(current).toHaveBeenCalledTimes(1);
});
