import { expect, test } from "vitest";
import { keywordLocation } from "../apps/web/src/connection-evidence";

const at = (text: string, query: string) => {
  const span = keywordLocation(text, query);
  return span && [...text].slice(span.start, span.end).join("");
};

test("the exact phrase is located by code points, across a line break", () => {
  expect(at("🚀 The delayed\nUtility job.", "delayed utility")).toBe(
    "delayed\nUtility",
  );
});

test("scattered words are located on the line holding most of them", () => {
  const text = "A delayed reply.\nThe utility was badly delayed today.\nDone.";
  expect(at(text, "utility delayed")).toBe("utility was badly delayed");
  expect(at(text, "done missing")).toBe("Done");
});

test("a match only in a title or tag has no location", () => {
  expect(keywordLocation("Call at noon.", "riverside")).toBeUndefined();
  expect(keywordLocation("Call at noon.", "  ")).toBeUndefined();
  expect(at("Cost (total) rose.", "(total)")).toBe("(total)");
});
