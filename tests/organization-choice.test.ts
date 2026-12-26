import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { classifyNoteRelationship, needsPairCheck } from "@monolith/memory";
import {
  chosenOrganization,
  mergeOrganization,
  noteNames,
  organizationChoiceSchema,
} from "../packages/memory/src/organization-choice";

test("a capital that only starts a sentence is not a name", () => {
  expect(noteNames("Riverside call with Jo. Utility service slipped.")).toEqual(
    ["Riverside", "Jo"],
  );
  expect(
    noteNames(
      "Dropped the van off. Snow again. Reserved Lake Orrin. We'd go. Told Brandt on Friday.",
    ),
  ).toEqual(["Lake Orrin", "Brandt"]);
});

test("choices are only the note's words", () => {
  const schema = organizationChoiceSchema("Riverside call with Jo.");
  expect(schema.properties.projects).toMatchObject({
    items: { enum: ["Riverside", "Jo"] },
  });
  expect(organizationChoiceSchema("ok").properties.topics).toMatchObject({
    maxItems: 0,
  });
});

test("choices keep the fuller of two labels, once", () => {
  expect(
    chosenOrganization({
      topics: ["utility service", "service"],
      tags: ["power", "power"],
    }),
  ).toEqual({
    tags: ["power"],
    collections: [{ kind: "topic", label: "utility service" }],
  });
});

const labels = (...of: Array<[string, string]>) => ({
  tags: [],
  collections: of.map(([kind, label]) => ({ kind, label })),
});
const merged = (
  chosen: Array<[string, string]>,
  note: string,
  extracted: Array<[string, string]> = [],
  others: string[] = [],
) =>
  mergeOrganization(labels(...extracted), labels(...chosen), note, others)
    .collections;

test("a kind the choice leaves empty keeps the extraction's label", () => {
  expect(
    merged([["topic", "roof leak"]], "Riverside roof leak.", [
      ["project", "Riverside"],
      ["topic", "leak"],
    ]),
  ).toEqual([
    { kind: "project", label: "Riverside" },
    { kind: "topic", label: "roof leak" },
  ]);
});

test.each([
  "Lunch with Theo on Friday.",
  "Sent the plan w/ Theo.",
  "Theo thinks the slab is fine.",
  "Theo pulled the permit.",
  "Theo on phone about the slab.",
  "Paid Theo for the slab.",
])("someone shown as a person is no project: %s", (note) => {
  expect(merged([["project", "Theo"]], note)).toEqual([]);
  // From another note only what Theo says or does counts, not "with" or "met".
  expect(merged([["project", "Theo"]], "Theo slab.", [], [note])).toEqual(
    /^Theo /u.test(note) ? [] : [{ kind: "project", label: "Theo" }],
  );
});

test("a place called something is not a person cue, the is not a name, both is neither", () => {
  expect(
    merged([["project", "Riverside"]], "Riverside called the meeting off."),
  ).toEqual([{ kind: "project", label: "Riverside" }]);
  expect(merged([["person", "Annex"]], "Paint for the Annex.")).toEqual([]);
  expect(
    merged(
      [
        ["project", "Jo"],
        ["person", "Jo"],
      ],
      "Jo slab.",
      [["project", "Jo"]],
    ),
  ).toEqual([]);
});

test('"done with" a job is not company', () => {
  expect(
    merged([["project", "Riverside"]], "Done with Riverside drainage survey.", [
      ["project", "Riverside"],
    ]),
  ).toEqual([{ kind: "project", label: "Riverside" }]);
});

test("a name the choice gave as one kind does not come back as the other", () => {
  expect(
    merged([["person", "Theo"]], "Theo is late.", [["project", "Theo"]]),
  ).toEqual([{ kind: "person", label: "Theo" }]);
  expect(
    merged([["project", "Annex"]], "Annex is late.", [["person", "Annex"]]),
  ).toEqual([{ kind: "project", label: "Annex" }]);
});

test("a phrase both passages use connects them only after the pair check", () => {
  const passage = (quote: string, capturedAt: string, label = "Riverside") => ({
    quote,
    capturedAt,
    collections: [{ kind: "project", label }],
  });
  const first = passage(
    "Riverside call with Jo. Utility service slipped.",
    "2026-03-03T12:00:00.000Z",
  );
  const later = "2026-03-18T12:00:00.000Z";
  const update = passage(
    "Riverside update. Utility service is now expected in September.",
    later,
  );
  expect(classifyNoteRelationship(first, update)).toBeNull();
  expect(needsPairCheck(first, update)).toBe(true);
  expect(classifyNoteRelationship(first, update, true)).toMatchObject({
    type: "temporal_follow_up",
  });
  expect(
    classifyNoteRelationship(
      first,
      passage("Riverside lunch order is in.", later),
    ),
  ).toBeNull();
});

// Probabilities measured once with the local 8B model; half was used to set the threshold of 0.5.
test("a shared phrase links only what the pair check accepted", () => {
  const pairs = readFileSync(
    "tests/recall-benchmark/completion-development/pairs.jsonl",
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const linked = (pair: (typeof pairs)[number]) => {
    const side = (quote: string, day: number) => ({
      quote,
      capturedAt: `2026-03-0${day}T12:00:00.000Z`,
      collections: [{ kind: "project", label: pair.project as string }],
    });
    const [left, right] = [side(pair.left, 1), side(pair.right, 2)];
    // Nothing here links on labels and wording alone.
    expect(classifyNoteRelationship(left, right)).toBeNull();
    return needsPairCheck(left, right) && pair.p >= 0.5;
  };
  const found = pairs.filter(linked);
  expect(pairs.filter((pair) => !pair.supported).length).toBeGreaterThan(29);
  expect(found.filter((pair) => !pair.supported)).toEqual([]);
  expect(found.filter((pair) => pair.supported).length).toBeGreaterThan(15);
});
