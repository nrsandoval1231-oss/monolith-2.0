import { test, expect } from "vitest";
import type { EvidenceRecord } from "@monolith/contracts";
import { packEvidence } from "../../packages/db/src/note-evidence";
import { select } from "../recall-lab/select";
import { variants } from "../longmemeval/run";

const items: EvidenceRecord["items"] = Array.from({ length: 12 }, (_, i) => ({
  n: i + 1,
  source: "ChatGPT",
  savedAt: "2026-01-01T00:00:00Z",
  passage: [
    { text: "ChatGPT · Imported chat" },
    { gap: "\r\n\r\n", text: "You: My compass points south 🧭." },
    { gap: " ", text: "How can I fix it?" },
    {
      gap: "\r\n\r\n",
      text: "ChatGPT: Try calibration. " + "Check again. ".repeat(i * 11),
    },
    {
      gap: "\n\n",
      text: "You: The compass is fine. " + "Testing. ".repeat(i * 5),
    },
    { gap: "\n\n", text: "ChatGPT: Great!" },
  ],
}));
function pack(question: string, budget: number, enabled: boolean, guard = "") {
  const sources = items.map(({ passage }) => {
    const lines = passage.map(({ text }, index) => ({
      index,
      text,
      start: index * 1000,
      end: index * 1000 + text.length,
      kind: "note",
    }));
    return {
      lines,
      units: [lines],
      smaller: [],
      correction: guard === "correction" ? [lines.at(-1)!] : [],
      kept: guard === "retry" ? [lines[1]] : undefined,
    };
  });
  return packEvidence(
    sources,
    { question },
    question,
    budget,
    (i, _, n) => ({
      ...items[i]!,
      n,
      source: guard === "mixed" && !i ? "notebook" : "ChatGPT",
    }),
    enabled,
  ).map((group) => group.map((l) => l.index));
}
test("experimental packing matches frozen intent including Unicode byte costs, speaker changes and ties", () => {
  for (const q of [
    "My compass?",
    "What did you recommend?",
    "Compare my results and your advice",
    "Could you tell me about testing?",
  ]) {
    for (const limit of [1400, 3201, 8000, 43200])
      expect(pack(q, limit, true)).toEqual(select(q, items, "intent", limit));
  }
  expect(pack("My compass?", 3201, true)).not.toEqual(
    pack("My compass?", 3201, false),
  );
  expect(
    Object.values(variants).filter((v) => "experimentalIntent" in v),
  ).toEqual([variants.E]);
});
test.each(["mixed", "correction", "retry"])(
  "keeps B packing for %s inputs",
  (guard) => {
    expect(pack("My compass?", 3201, true, guard)).toEqual(
      pack("My compass?", 3201, false, guard),
    );
  },
);
