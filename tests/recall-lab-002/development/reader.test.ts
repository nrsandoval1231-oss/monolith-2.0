import { expect, test } from "vitest";
import { answer } from "./reader";

const records = (...texts: string[]) =>
  texts.map((text, i) => ({ id: 20 + i, day: "2025-07-0" + (i + 1), text }));

test("preserves decimal amounts, speaker boundary and UTF-16 offsets", () => {
  const notes = records("ChatGPT: Orion cost $89.\nYou: 📝 Orion cost $19.07.");
  const r = answer("What was the cost of Orion?", notes);
  expect(r.answer).toBe("$19.07");
  const [c] = r.citations;
  expect(c.quote).toBe("You: 📝 Orion cost $19.07.");
  expect(notes[0].text.slice(c.start, c.end)).toBe(c.quote);
});
test("uses the active manager, disallows a stale bridge and quotes both hops", () => {
  const q = "Where is the manager of Orion based?";
  const notes = records(
    "Louis manages Orion.",
    "Louis lives in Vienna.",
    "Kira manages Orion.",
    "Kira lives in Lagos.",
  );
  expect(answer(q, notes.slice(0, 3)).answer).toBeNull();
  const r = answer(q, notes.reverse());
  expect(r.answer).toBe("Lagos");
  expect(r.citations.map((c) => c.id)).toEqual([22, 23]);
});
test("rejects ambiguous references, unsafe voices and unresolved conflicts", () => {
  const q = "What is the venue for Orion?";
  const notes = records("Orion meets in Sydney.", "Orion meets in Perth.");
  expect(answer(q, notes).answer).toBe("Perth");
  expect(answer("What was the first venue for Orion?", notes).answer).toBe(
    "Sydney",
  );
  expect(
    answer(
      q,
      records(
        "ChatGPT: Orion meets in Manila.",
        "Orion meets in New York.",
        "Maybe Orion meets in Cairo.",
      ),
    ).answer,
  ).toBeNull();
  expect(
    answer(
      q,
      notes.map((n) => ({ ...n, day: "2024-01-02" })),
    ).answer,
  ).toBeNull();
  expect(() => answer(q, [notes[0], notes[0]])).toThrow("Ambiguous");
});
