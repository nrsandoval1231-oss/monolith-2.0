import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { OwnerModel } from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { LifecycleRepository } from "@monolith/db/lifecycle";
import { migrate } from "@monolith/db/migrate";
import {
  NoteRecall,
  type NoteEvidenceTrace,
  type NoteRecallOptions,
} from "@monolith/db/note-recall";
import { NoteSearch } from "@monolith/db/note-search";
import {
  fixtureModel,
  judgeNoteAnswer,
  noteAnswerMessage,
  noteAnswerPrompt,
} from "@monolith/memory";
import { testPool } from "./db";

const pool = testPool();
const captures = new CaptureRepository(pool);
const owner = "evidence-owner";
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const unknown = {
  output: { disposition: "unknown", claims: [], missing: [] },
  usage,
};
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

async function save(text: string, date = "2026-01-05", user = owner) {
  const { capture } = await captures.create(user, {
    originalText: text,
    capturedAt: `${date}T12:00:00Z`,
    idempotencyKey: crypto.randomUUID(),
  });
  return capture.id;
}

function search(
  overrides: Partial<OwnerModel> = {},
  options: NoteRecallOptions = {},
) {
  const events: NoteEvidenceTrace[] = [];
  const model: OwnerModel = {
    ...fixtureModel(),
    embed: async () => {
      throw new Error("offline");
    },
    answerFromNotes: async () => unknown,
    ...overrides,
  };
  return {
    events,
    recall: new NoteRecall(pool, model, {
      ...options,
      evidenceDelivery: true,
      trace: (event) => events.push(event),
    }),
  };
}

test("the serialized writer sees complete attributed exchanges while search keeps compact snippets", async () => {
  const assistant = `ChatGPT: The astrolabe has a brass ring.\r\n\r\n${"Measure each ring before fitting it. ".repeat(25)}\r\nThe astrolabe calibration code is VX62.`;
  const exchange = `You: 🧭 What should I check on the astrolabe?\r\n\r\n${assistant}`;
  const text = `ChatGPT · Workshop\r\ncontinued title\r\n\r\n${exchange}`;
  const id = await save(text);
  await save("The astrolabe belonged to the archive.", "2026-01-02");
  await save(
    "The astrolabe calibration code is SECRET.",
    "2026-01-01",
    "other-owner",
  );
  const { events, recall } = search(
    {
      answerFromNotes: async (_owner, input, options) => {
        expect(input.items.every((item) => item.noteId === undefined)).toBe(
          true,
        );
        expect(options?.intelligentReading).toBe(true);
        const item = input.items.find(({ source }) => source === "ChatGPT")!;
        expect(noteAnswerMessage(input)).toContain(exchange);
        return {
          output: {
            disposition: "answered",
            missing: [],
            claims: [
              {
                text: "The astrolabe calibration code is VX62.",
                cites: [item.n],
                calc: "",
              },
            ],
          },
          usage,
        };
      },
    },
    { intelligentReading: true },
  );
  const result = await recall.recall(
    owner,
    "What was the astrolabe calibration code?",
  );
  const [event] = events;
  expect(event!.message).toContain(text);
  expect(event!.message).not.toContain("SECRET");
  expect(event!.message.indexOf("2026-01-02")).toBeLessThan(
    event!.message.indexOf("2026-01-05"),
  );
  expect(event!.omitted).toEqual([]);
  expect(event!.shortened).toEqual([]);
  expect(result.answer).toContain("VX62");
  expect(result.directPassages).toMatchObject([
    { captureId: id, quote: "The astrolabe calibration code is VX62." },
  ]);
  const passage = result.directPassages![0]!;
  expect(
    Array.from(text).slice(passage.spanStart, passage.spanEnd).join(""),
  ).toBe(passage.quote);
  const hits = await new NoteSearch(pool, null).search(
    owner,
    "astrolabe calibration code",
  );
  expect(
    hits.passages.every(({ quote }) => Array.from(quote).length <= 500),
  ).toBe(true);
});

test("every ranked source is delivered, reported partial or reported omitted within the serialized byte budget", async () => {
  const filler = "🔧 Keeping the copper gears away from the mist. ".repeat(25);
  const make = (i: number) =>
    `Claude · Repair ${i}\n\nYou: Is the astrolabe ready?\n\nClaude: The astrolabe sits by the window. ${filler}\n\nYou: Can I move it?\n\nClaude: Yes. ${filler}`;
  for (let i = 0; i < 16; i++) await save(make(i));
  const { events, recall } = search({}, { evidenceBytes: 8_000 });
  const result = await recall.recall(owner, "Where is the astrolabe?");
  expect(events.length).toBeGreaterThan(0);
  for (const [index, event] of events.entries()) {
    expect(Buffer.byteLength(event.message)).toBeLessThanOrEqual(
      index ? 8_000 : 7_200,
    );
    expect(event.candidates).toHaveLength(16);
    const sent = event.items.map(({ captureId }) => captureId);
    expect(new Set([...sent, ...event.omitted])).toEqual(
      new Set(event.candidates),
    );
    expect(sent.every((id) => !event.omitted.includes(id))).toBe(true);
    expect(event.shortened.every((id) => sent.includes(id))).toBe(true);
    for (const item of event.items) {
      // A transcript title alone is not evidence of a conversation.
      expect(
        item.spans.some(({ end }) => end > "Claude · Repair 15".length),
      ).toBe(true);
    }
    expect(event.omitted.length + event.shortened.length).toBeGreaterThan(0);
    expect(event.message).toContain(`Omitted sources: ${event.omitted.length}`);
    expect(event.message).toContain(
      `Partial sources: ${event.shortened.length}`,
    );
  }
  expect(
    result.uncertainties.some((line) => line.includes("candidate sources")),
  ).toBe(true);
});

test("a source deleted at the writer boundary invalidates the old answer before retry", async () => {
  const id = await save("The astrolabe is brass.");
  await save("The astrolabe manual is missing.");
  const lifecycle = new LifecycleRepository(pool);
  const writer = vi.fn<NonNullable<OwnerModel["answerFromNotes"]>>(
    async (_owner, input) => {
      const item = input.items.find(({ passage }) =>
        passage.some(({ text }) => text.includes("brass")),
      );
      if (!item) return unknown;
      await lifecycle.delete(owner, id);
      return {
        output: {
          disposition: "answered",
          missing: [],
          claims: [
            { text: "The astrolabe is brass.", cites: [item.n], calc: "" },
          ],
        },
        usage,
      };
    },
  );
  const { recall, events } = search({ answerFromNotes: writer });
  const response = await recall.recall(owner, "Is the astrolabe brass?");
  expect(events[0]!.message).toContain("is brass");
  expect(events.slice(1).length).toBeGreaterThan(0);
  expect(
    events.slice(1).every((event) => !event.message.includes("is brass")),
  ).toBe(true);
  expect(
    response.directPassages?.some(({ captureId }) => captureId === id),
  ).toBe(false);
  expect(response.answer).not.toContain("is brass");
});

test("multi-hop bridge results feed the same evidence record and verified citations", async () => {
  await save("The astrolabe was renamed the equinox instrument.");
  const bridge = await save(
    "The equinox instrument is kept in the north cabinet.",
  );
  const expandSearch = vi.fn<NonNullable<OwnerModel["expandSearch"]>>(
    async () => ({
      result: {
        needsMore: true,
        queries: ["equinox instrument north cabinet"],
      },
      usage,
    }),
  );
  const { events, recall } = search(
    {
      expandSearch,
      answerFromNotes: async (_owner, input) => {
        const item = input.items.find(({ passage }) =>
          passage.some(({ text }) => text.includes("north cabinet")),
        )!;
        return {
          output: {
            disposition: "answered",
            missing: [],
            claims: [
              {
                text: "The equinox instrument is kept in the north cabinet.",
                cites: [item.n],
                calc: "",
              },
            ],
          },
          usage,
        };
      },
    },
    { intelligentReading: true, multiHop: true },
  );
  const result = await recall.recall(owner, "Where is the astrolabe?");
  expect(expandSearch).toHaveBeenCalledTimes(1);
  expect(events[0]?.candidates).toContain(bridge);
  expect(result.directPassages).toMatchObject([{ captureId: bridge }]);
});

test("strict reading removes claims with invented citation numbers and reuses the calculation checks", () => {
  const record = {
    question: "How many chairs altogether?",
    items: [
      {
        n: 1,
        savedAt: "2026-01-01T00:00:00Z",
        passage: [
          { text: "The office had 12 chairs and the library had 5 chairs." },
        ],
      },
    ],
  };
  const result = judgeNoteAnswer(
    {
      disposition: "answered",
      missing: [],
      claims: [
        {
          text: "There were 17 chairs altogether.",
          cites: [1],
          calc: "12 + 5 = 17",
        },
        { text: "The office had 12 chairs.", cites: [1, 999], calc: "" },
        { text: "The library had 5 chairs.", cites: [], calc: "" },
        {
          text: "Item 999 says the library had 5 chairs.",
          cites: [1],
          calc: "",
        },
      ],
    },
    record,
    [],
    true,
  );
  expect(result.claims).toMatchObject([
    { text: "There were 17 chairs altogether.", lines: [1], unverified: [] },
  ]);
  expect(result.disposition).toBe("partial");
  expect(noteAnswerPrompt(true, true)).toMatch(
    /enumerate distinct matching events/,
  );
});

test("a budget cannot deliver obsolete text without its complete eligible correction", async () => {
  const id = await save(
    `The astrolabe calibration code is VX62. ${"A".repeat(6_850)}`,
  );
  const correction = `The current calibration code is AB53. ${"B".repeat(650)}`;
  const lifecycle = new LifecycleRepository(pool);
  await lifecycle.correct(owner, id, {
    text: correction,
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  const thin = search({}, { evidenceBytes: 8_000 });
  await thin.recall.recall(owner, "What is the astrolabe calibration code?");
  expect(thin.events[0]!.message).toContain(correction);
  expect(thin.events[0]!.shortened).toContain(id);
  for (const event of thin.events)
    expect(
      event.omitted.includes(id) || event.message.includes(correction),
    ).toBe(true);

  const large = `The current calibration code is LM12. ${"Z".repeat(8_100)}`;
  await lifecycle.correct(owner, id, {
    text: large,
    expectedVersion: 1,
    idempotencyKey: crypto.randomUUID(),
  });
  await save("The astrolabe needs calibration.");
  const omitted = search({}, { evidenceBytes: 8_000 });
  await omitted.recall.recall(owner, "What is the astrolabe calibration code?");
  expect(omitted.events.length).toBeGreaterThan(0);
  for (const event of omitted.events) {
    expect(event.omitted).toContain(id);
    expect(event.message).not.toMatch(/VX62|LM12|AB53/u);
  }
});

test("a bridge query does not repeat evidence deleted during expansion", async () => {
  const id = await save("The astrolabe calibration code is VX62.");
  const lifecycle = new LifecycleRepository(pool);
  const embed = vi.fn<OwnerModel["embed"]>(async () => {
    throw new Error("offline");
  });
  const expandSearch = vi.fn<NonNullable<OwnerModel["expandSearch"]>>(
    async () => {
      await lifecycle.delete(owner, id);
      return {
        result: { needsMore: true, queries: ["calibration code VX62"] },
        usage,
      };
    },
  );
  const { events, recall } = search(
    { expandSearch, embed },
    { multiHop: true },
  );
  const result = await recall.recall(
    owner,
    "What is the astrolabe calibration code?",
  );
  expect(expandSearch).toHaveBeenCalledOnce();
  expect(embed.mock.calls.flatMap(([, texts]) => texts)).toEqual([
    "What is the astrolabe calibration code?",
  ]);
  expect(events).toEqual([]);
  expect(result.disposition).toBe("unknown");
});

test("full evidence preserves source whitespace outside citation spans", async () => {
  const raw = "  \r\nThe astrolabe alignment is square.\r\n\u2003 ";
  const id = await save(raw);
  const { events, recall } = search();
  await recall.recall(owner, "What is the astrolabe alignment?");
  expect(events[0]!.message).toContain(raw);
  const [{ start, end }] = events[0]!.items.find(
    (item) => item.captureId === id,
  )!.spans;
  expect(Array.from(raw).slice(start, end).join("")).toBe(
    "The astrolabe alignment is square.",
  );
  expect(events[0]!.shortened).toEqual([]);
});

test("experimental intent sees only current owner text and skips model retrieval", async () => {
  const text =
    "ChatGPT · Imported chat\n\nYou: 🧭 The compass code is Z442.\n\nChatGPT: Thanks.";
  const id = await save(text);
  await save(text.replace("Z442", "PRIVATE"), "2026-01-01", "other-owner");
  const imagineNotes = vi.fn(),
    gatherNotes = vi.fn();
  const { events, recall } = search(
    {
      imagineNotes,
      gatherNotes,
      answerFromNotes: async () => ({
        output: {
          disposition: "answered",
          missing: [],
          claims: [{ text: "The compass code is Z442.", cites: [1], calc: "" }],
        },
        usage,
      }),
    },
    { experimentalIntent: true, intelligentReading: true },
  );
  const result = await recall.recall(owner, "What is my compass code?");
  expect(imagineNotes).not.toHaveBeenCalled();
  expect(gatherNotes).not.toHaveBeenCalled();
  expect(events[0]!.message).toContain(text);
  expect(events[0]!.message).not.toContain("PRIVATE");
  expect(events[0]!.message).not.toContain(id);
  const passage = result.directPassages![0]!;
  expect(passage.captureId).toBe(id);
  expect(
    Array.from(text).slice(passage.spanStart, passage.spanEnd).join(""),
  ).toBe(passage.quote);
});
