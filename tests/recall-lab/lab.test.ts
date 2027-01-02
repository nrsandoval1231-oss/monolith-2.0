import { test, expect } from "vitest";
import type { EvidenceRecord } from "@monolith/contracts";
import { noteAnswerMessage } from "@monolith/memory";
import { prepare, subset } from "./select";
import { predict, vectors } from "./learn";

const question = "When did I reserve the studio?";
const items: EvidenceRecord["items"] = Array.from({ length: 5 }, (_, i) => ({
  n: i + 1,
  source: "ChatGPT",
  savedAt: "2025-02-12T00:00:00Z",
  savedDay: "2025-02-12",
  passage: [
    { text: "ChatGPT · Imported chat" },
    { text: "You: I reserved the studio. 🪴", gap: "\n\n" },
    { text: "On Friday.", gap: "  " },
    { text: "ChatGPT: " + "text ".repeat(130), gap: "\n\n" },
    { text: "You: Verify this.", gap: "\n\n" },
  ],
}));

test("all deterministic rankings preserve whole turns and report source gaps", () => {
  const run = prepare(question, items);
  for (const name of [
    "rarity",
    "density",
    "diverse",
    "combined",
    "hybrid",
    "owner",
    "dialogue",
    "exchange",
    "timeline",
    "reserve",
    "cover",
    "mmr",
  ]) {
    const chosen = run(name, 850);
    expect(chosen).toEqual(run(name, 850));
    const sent = chosen.flatMap((ids, i) => {
      expect(ids.includes(0)).toBe(ids.includes(1));
      expect(ids.includes(1)).toBe(ids.includes(2));
      return ids.length ? [subset(items[i]!, ids, i + 1)] : [];
    });
    expect(sent.length).toBeGreaterThan(0);
    const text = noteAnswerMessage({
      question,
      items: sent,
      delivery: {
        selected: items.length,
        omitted: items.length - sent.length,
        partial: sent.length,
        unavailable: 0,
      },
    });
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(850);
  }
  const item = subset(items[0]!, [0, 1, 2, 4], 1);
  expect(item.omittedLines).toBe(1);
  expect(item.passage[3]!.separated).toBe(true);
  expect(item.passage[3]!.gap).toBeUndefined();
});

test("learned scorers follow float32 splits, ReLU and binary output conventions", () => {
  const models = {
    champion: "mlp",
    gb: {
      bias: 1,
      trees: [
        [
          [0, 0.5, 1, 2, 0],
          [-1, 0, 0, 0, -1],
          [-1, 0, 0, 0, 1],
        ],
      ],
    },
    mlp: { weights: [[[1]], [[2]]], biases: [[-0.5], [0]] },
  } as const;
  const model = JSON.parse(JSON.stringify(models));
  expect(predict(model, "gb", [0.5 + 1e-10])).toBe(0.5);
  expect(predict(model, "gb", [0.6])).toBeGreaterThan(0.8);
  expect(predict(model, "mlp", [0.1])).toBe(0.5);
  expect(predict(model, "mlp", [1])).toBeCloseTo(0.73106);
  const x = vectors(question, [
    {
      rank: 0,
      position: 0,
      day: "2026-02-01",
      owner: true,
      text: "You: studio",
      chars: 11,
    },
  ]);
  expect(x[0]!.every(Number.isFinite)).toBe(true);
});
