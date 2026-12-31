import { expect, test } from "vitest";
import { quantities } from "./quantities";
const rows = (...texts: string[]) =>
  texts.map((text, id) => ({
    text,
    id,
    assistant: text.startsWith("ChatGPT:"),
    day: "2025-04-0" + (id + 1),
  }));
const q = "How many cameras did I count for Deck-17?";
test("separates identifiers, speaker and uncertain numbers from the cited quantity", () => {
  const notes = rows(
    "You: Deck-17B has 9 cameras.",
    "ChatGPT: Deck-17 has 10 cameras.",
    "You: Deck-17 might have 8 cameras.",
    "You: Deck-17 has 23 cameras.",
  );
  const actual = quantities(q, notes);
  expect(actual.answer).toBe("23");
  expect(actual.citations).toEqual([
    { id: 3, start: 0, end: notes[3]!.text.length, quote: notes[3]!.text },
  ]);
});
test("resolves opaque source identifiers and refuses duplicate IDs", () => {
  const notes = rows("You: Deck-17 has 4 cameras.");
  notes[0]!.id = 42;
  expect(quantities(q, notes).citations[0]?.id).toBe(42);
  expect(quantities(q, [...notes, ...notes]).answer).toBeNull();
});
test("requires explicit chronology when two counts disagree", () => {
  const notes = rows(
    "You: I counted 6 cameras for Deck-17.",
    "You: I counted 7 cameras for Deck-17.",
  );
  expect(quantities(q, notes).answer).toBeNull();
  expect(
    quantities("What was my original count of cameras for Deck-17?", notes)
      .answer,
  ).toBe("6");
  expect(
    quantities("What is my latest count of cameras for Deck-17?", notes).answer,
  ).toBe("7");
  notes[1]!.day = notes[0]!.day;
  expect(
    quantities("What is my latest count of cameras for Deck-17?", notes).answer,
  ).toBeNull();
});
test("does not treat an identifier, date, price or unrelated item as a count", () => {
  for (const text of [
    "You: Deck-17 was assigned to me.",
    "You: Deck-17 cost $17.50.",
    "You: The Deck-17 deadline is 2024-08-10.",
    "You: Deck-17 has 8 tripods.",
    "You: The Deck-17 cameras are on shelf 8.",
    "You: I confirmed the Deck-17 cameras are on shelf 8.",
    "You: The Deck-17 inventory count sheet is in drawer 8.",
    "You: I wanted 8 cameras for Deck-17.",
    "You: The replacement cost for Deck-17 cameras came to 8.",
    "You: I recommend 8 cameras for Deck-17.",
    "You: Deck-17 camera discount is 20%.",
    "You: Deck-17 has -5 cameras.",
    "You: Deck-17 and Deck-18 have 20 cameras.",
  ])
    expect(quantities(q, rows(text)).answer).toBeNull();
});
