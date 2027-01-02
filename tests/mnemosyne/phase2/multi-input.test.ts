import { describe, expect, it } from "vitest";
import type { EvidenceRecord } from "@monolith/contracts";
import { multiInput } from "./multi-input";

function record(
  passages: EvidenceRecord["items"][number]["passage"][],
): EvidenceRecord {
  return {
    question: "Where?",
    items: passages.map((passage, i) => ({
      n: 7 + i * 3,
      savedAt: "2026-01-01T12:00:00Z",
      savedDay: "2026-01-02",
      passage,
    })),
  };
}

describe("mixed delivered speaker input", () => {
  it("switches structured voices within an item and preserves source text and numbering", () => {
    const input = multiInput(
      record([
        [
          "Recorded speaker = user.",
          "Blue.",
          "Still blue.",
          "Recorded speaker = assistant.",
          "Green.",
          "Recorded speaker = user.",
          "🙂 Yes.",
        ].map((text) => ({ text })),
        ["Recorded speaker = assistant.", "Done."].map((text) => ({ text })),
      ]),
      true,
    );
    expect(input.lines.map(({ text, speaker }) => [text, speaker])).toEqual([
      ["Blue.", "user"],
      ["Still blue.", "user"],
      ["Green.", "assistant"],
      ["🙂 Yes.", "user"],
      ["Done.", "assistant"],
    ]);
    expect(input.items).toEqual([7, 7, 7, 7, 10]);
    expect(input.lines.every((l) => l.date === "2026-01-02")).toBe(true);
    expect(input.omitted).toBe(0);
    expect(input.payload).toEqual({ question: "Where?", lines: input.lines });
  });

  it("recognizes transcript prefixes at each turn", () => {
    const result = multiInput(
      record([
        [
          { text: "ChatGPT · Imported chat" },
          { text: "You: Hello." },
          { text: "More." },
          { text: "ChatGPT: Reply." },
          { text: "You: Thanks." },
        ],
      ]),
      false,
    );
    expect(result.lines.map(({ text, speaker }) => [text, speaker])).toEqual([
      ["Hello.", "user"],
      ["More.", "user"],
      ["Reply.", "assistant"],
      ["Thanks.", "user"],
    ]);
    expect(result.omitted).toBe(0);
  });

  it.each([true, false])(
    "fails closed on unknown prefixes and separated spans (structured=%s)",
    (structured) => {
      const user = structured ? "Recorded speaker = user." : "You:";
      const assistant = structured
        ? "Recorded speaker = assistant."
        : "ChatGPT: Reply.";
      const result = multiInput(
        record([
          [
            { text: "Unknown prefix.", speaker: "user" },
            { text: user },
            { text: "Known." },
            { text: "Unknown after gap.", separated: true },
            { text: "Still unknown." },
            { text: assistant },
            { text: "Known again." },
          ],
          [{ text: "No marker." }],
        ]),
        structured,
      );
      expect(result.lines.map((l) => l.text)).toEqual(
        structured
          ? ["Known.", "Known again."]
          : ["Known.", "Reply.", "Known again."],
      );
      expect(result.items.every((n) => n === 7)).toBe(true);
      expect(result.omitted).toBe(2);
    },
  );

  it.each([true, false])(
    "omits unmarked items (structured=%s)",
    (structured) => {
      expect(
        multiInput(record([[{ text: "No marker." }]]), structured),
      ).toMatchObject({
        lines: [],
        items: [],
        omitted: 1,
      });
    },
  );
});
