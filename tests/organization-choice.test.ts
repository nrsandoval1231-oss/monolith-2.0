import { expect, test } from "vitest";
import { classifyNoteRelationship } from "@monolith/memory";
import {
  chosenOrganization,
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

test("a label is one kind, once, and someone speaking is no project", () => {
  expect(
    chosenOrganization(
      {
        projects: ["Riverside", "Jo"],
        people: ["Riverside", "Jo"],
        topics: ["utility service", "service"],
        tags: ["power", "power"],
      },
      "Riverside update. Jo says utility service is late.",
    ),
  ).toEqual({
    tags: ["power"],
    collections: [
      { kind: "project", label: "Riverside" },
      { kind: "person", label: "Jo" },
      { kind: "topic", label: "utility service" },
    ],
  });
});

test("one shared project and a phrase both passages use connect them", () => {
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
  expect(
    classifyNoteRelationship(
      first,
      passage(
        "Riverside update. Utility service is now expected in September.",
        later,
      ),
    ),
  ).toMatchObject({ type: "temporal_follow_up" });
  expect(
    classifyNoteRelationship(
      first,
      passage("Riverside lunch order is in.", later),
    ),
  ).toBeNull();
});
