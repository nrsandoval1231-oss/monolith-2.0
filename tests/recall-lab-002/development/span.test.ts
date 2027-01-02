import { expect, test } from "vitest";
import { respond } from "./span";
const lines = [
  {
    id: 0,
    day: "2026-04-16",
    assistant: true,
    text: "ChatGPT: For your garden I recommend basil.",
  },
  {
    id: 1,
    day: "2026-04-15",
    assistant: false,
    text: "You: My garden is in Brooklyn.",
  },
  {
    id: 2,
    day: "2026-04-17",
    assistant: false,
    text: "You: Maybe I should start a garden in London.",
  },
];
test("quotes the selected statement with its voice and rejects unsupported locations", () => {
  const r = respond("Where is my garden?", lines, "typed", []);
  expect(r.answer).toBe("Brooklyn");
  expect(r.citations[0].quote).toBe(lines[1].text);
  expect(
    respond("Where is my garden?", lines.slice(2), "typed", []).answer,
  ).toBeNull();
  expect(
    respond("What did you recommend for my garden?", lines, "typed", []).answer,
  ).toBe("basil");
});
