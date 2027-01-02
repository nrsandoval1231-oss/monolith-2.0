import { expect, test } from "vitest";
import { captures, type Reference } from "./corpus";
import { Measurement } from "./metrics";
import { belongs, parseShard, questionCount, verifyCases } from "./proof";

const timestamp = "2026-01-01T00:00:00.000Z";
const message = "The plant is a spotted orchid 🌿.";
const [source] = captures(
  [
    {
      capturedAt: timestamp,
      turns: [{ role: "assistant", content: message }],
    },
  ],
  0,
);
const ref: Reference = {
  questionId: "synthetic",
  kind: "single-session-assistant",
  answer: "a spotted orchid",
  abstention: false,
  sessions: new Set([0]),
  turns: [{ session: 0, turn: 0 }],
};

test("conversation coverage requires turn content and intactness requires the exact Unicode source", () => {
  const monitor = new Measurement([source!]);
  const span = source!.turns[0]!;
  const result = (start: number, end: number) =>
    monitor.historical(
      ref,
      [source!.id],
      [
        {
          captureId: source!.id,
          capturedAt: timestamp,
          noteVersion: 0,
          quote: Array.from(source!.text).slice(start, end).join(""),
          spanStart: start,
          spanEnd: end,
        },
      ],
    );
  expect(result(0, span.start)).toMatchObject({
    rankedConversations: true,
    deliveredConversations: false,
    representedMessages: false,
    intactMessages: false,
  });
  expect(result(span.start, span.end - 1)).toMatchObject({
    deliveredConversations: true,
    representedMessages: true,
    intactMessages: false,
  });
  expect(result(span.start, span.end)).toMatchObject({ intactMessages: true });
});

test("shards require complete, unique and in-range case/configuration coordinates", () => {
  const shard = parseShard("2/3");
  expect(questionCount(8, shard)).toBe(3);
  expect(
    Array.from({ length: 8 }, (_, index) => index).filter((index) =>
      belongs(index, shard),
    ),
  ).toEqual([1, 4, 7]);
  const cases = [1, 4, 7].flatMap((questionIndex) =>
    ["A", "B"].map((config) => ({
      config,
      questionIndex,
      questionId: String(questionIndex),
      kind: "temporal",
    })),
  );
  expect(() => verifyCases(cases, ["A", "B"], 8, shard, true)).not.toThrow();
  expect(() =>
    verifyCases(cases, ["A", "B"], 8, { index: 1, count: 1 }, true, [1, 4, 7]),
  ).not.toThrow();
  expect(() =>
    verifyCases(cases, ["A", "B"], 8, { index: 1, count: 1 }, true, [1, 4, 6]),
  ).toThrow(/out-of-shard/i);
  expect(() => verifyCases(cases.slice(1), ["A", "B"], 8, shard, true)).toThrow(
    /missing/i,
  );
  expect(() =>
    verifyCases([...cases, cases[0]!], ["A", "B"], 8, shard, true),
  ).toThrow(/duplicate/i);
  expect(() =>
    verifyCases(
      [{ ...cases[0]!, questionIndex: 0 }],
      ["A", "B"],
      8,
      shard,
      false,
    ),
  ).toThrow(/out-of-shard/i);
});
