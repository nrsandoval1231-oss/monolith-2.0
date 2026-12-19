import { expect, test } from "vitest";
import {
  classifyNoteRelationship,
  fixtureModel,
  riversideSources,
  validateOrganization,
  type NoteRelationshipEvidence,
} from "@monolith/memory";

const project = { kind: "project", label: "Riverside" };
const utility = { kind: "topic", label: "Utility service" };
const person = { kind: "person", label: "Jo" };
const planned = "2026-03-03T12:00:00.000Z";
const later = "2026-03-18T12:00:00.000Z";

function evidence(
  quote: string,
  collections: NoteRelationshipEvidence["collections"],
  capturedAt = planned,
): NoteRelationshipEvidence {
  return { quote, collections, capturedAt };
}

test("uses exact Riverside passages and keeps follow-up direction tied to capture time", async () => {
  const model = fixtureModel();
  const sources = await Promise.all(
    [riversideSources.call, riversideSources.revisedUpdate].map(
      async (originalText, index) => {
        const source = {
          captureId: String(index),
          originalText,
          capturedAt: index ? later : planned,
          correction: null,
          organizeNote: true,
        };
        const extracted = await model.extract("fixture", source);
        const [candidate] = extracted.candidates;
        const quote = Array.from(originalText)
          .slice(candidate.start, candidate.end)
          .join("");
        return evidence(
          quote,
          validateOrganization(source, extracted.organization).collections,
          source.capturedAt,
        );
      },
    ),
  );
  expect(sources.map(({ quote }) => quote)).toEqual([
    "Riverside call with Jo. Utility service slipped.",
    "Riverside update. Jo says utility service is now expected in September.",
  ]);
  expect(classifyNoteRelationship(sources[0], sources[1])).toMatchObject({
    type: "temporal_follow_up",
    direction: "right_to_left",
  });
  expect(classifyNoteRelationship(sources[1], sources[0])).toMatchObject({
    type: "temporal_follow_up",
    direction: "left_to_right",
  });
  expect(
    classifyNoteRelationship(sources[0], {
      ...sources[1],
      capturedAt: planned,
    }),
  ).toMatchObject({ type: "shared_project", direction: "undirected" });
});

test("rejects ambiguous names and same-name project passages without grounded corroboration", () => {
  const first = evidence("Riverside call with Jo. Utility service slipped.", [
    project,
    utility,
    person,
  ]);
  for (const decoy of [
    evidence(riversideSources.garden, [person], later),
    evidence("Riverside garden fundraiser with Jo.", [project, person], later),
    evidence("Riversides: utility service slipped.", [project, utility], later),
    evidence(
      "Riverside: disutility service review.",
      [project, utility],
      later,
    ),
    evidence("Harbor: utility service slipped.", [project, utility], later),
    evidence(
      "Harbor: Utility service for a different project.",
      [{ kind: "project", label: "Harbor" }, utility],
      later,
    ),
  ])
    expect(classifyNoteRelationship(first, decoy)).toBeNull();

  for (const topic of ["Riverside update", "project status", "Monday March"]) {
    expect(
      classifyNoteRelationship(
        evidence(`Riverside: ${topic} listed.`, [
          project,
          { kind: "topic", label: topic },
        ]),
        evidence(`Riverside: ${topic} reviewed.`, [
          project,
          { kind: "topic", label: topic },
        ]),
      ),
    ).toBeNull();
  }
});

test("does not infer that a date or value supersedes earlier evidence", () => {
  const first = evidence(
    "Riverside utility service. August is one possible estimate.",
    [project, utility],
  );
  for (const laterQuote of [
    "Riverside utility service. A vendor gave September as a possibility.",
    "Riverside utility service. Need to follow up with Jo.",
    "Riverside piping moved from Friday to Monday, utility service is uncertain.",
    "Riverside utility service is not now expected to move.",
    "Riverside utility service. Can we confirm utility service is now expected in September?",
  ]) {
    expect(
      classifyNoteRelationship(
        first,
        evidence(laterQuote, [project, utility], later),
      ),
    ).toMatchObject({ type: "shared_project", direction: "undirected" });
  }
});

test("binds person candidates to a matching name and explicitly attached email", () => {
  const first = evidence(
    "Jo <Utility+Jo@contacts.TEST> discussed the utility.",
    [person],
  );
  expect(
    classifyNoteRelationship(
      first,
      evidence(
        "The garden log quotes Jo (Utility+Jo@contacts.test).",
        [person],
        later,
      ),
    ),
  ).toMatchObject({
    type: "shared_entity",
    direction: "undirected",
    rationale: "Both passages attach the same email address to the same name.",
  });
  for (const decoy of [
    "Jo volunteered at the garden.",
    "Jo volunteered. Utility+Jo@contacts.test.",
    "Jo volunteered. MoJo <Utility+Jo@contacts.test> took notes.",
    "Jo <utility+Jo@contacts.test> volunteered.",
    "Jo <Utility+Jo@contacts.test> and Jo <somebody@contacts.test> attended.",
    "Jo\n(Utility+Jo@contacts.test)",
  ])
    expect(
      classifyNoteRelationship(first, evidence(decoy, [person], later)),
    ).toBeNull();
});
