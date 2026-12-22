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

test("classifies explicitly stated engineering responsibilities with direction and provenance", () => {
  const portfolio = evidence(
    "Obelisk records owner decisions and governs the portfolio. Obelisk delegates authorized engineering missions to Orloom.",
    [
      { kind: "project", label: "Obelisk" },
      { kind: "project", label: "Orloom" },
    ],
  );
  const delivery = evidence(
    "Orloom executes authorized engineering missions delegated by Obelisk.",
    [
      { kind: "project", label: "Orloom" },
      { kind: "project", label: "Obelisk" },
    ],
    later,
  );
  expect(classifyNoteRelationship(portfolio, delivery)).toMatchObject({
    type: "delegation",
    direction: "left_to_right",
    provenance: "explicit",
  });

  const engineer = evidence(
    "Orloom executes the work. Orloom’s work is independently verified by Foxglove.",
    [
      { kind: "project", label: "Orloom" },
      { kind: "project", label: "Foxglove" },
    ],
  );
  const verifier = evidence(
    "Foxglove independently verifies engineering changes delivered by Orloom.",
    [
      { kind: "project", label: "Foxglove" },
      { kind: "project", label: "Orloom" },
    ],
    later,
  );
  expect(classifyNoteRelationship(engineer, verifier)).toMatchObject({
    type: "independent_verification",
    direction: "right_to_left",
    provenance: "explicit",
  });
});

test("uses the matched actor form for evidence and team delegation direction", () => {
  const alpha = evidence(
    "Alpha provides evidence for Beta. Alpha's findings support Beta's findings.",
    [
      { kind: "project", label: "Alpha" },
      { kind: "project", label: "Beta" },
    ],
  );
  const beta = evidence(
    "Alpha's findings support Beta's findings.",
    [
      { kind: "project", label: "Beta" },
      { kind: "project", label: "Alpha" },
    ],
    later,
  );
  expect(classifyNoteRelationship(alpha, beta)).toBeNull();
  expect(
    classifyNoteRelationship(
      alpha,
      evidence(
        "Beta's findings are supported by Alpha's findings.",
        beta.collections,
        later,
      ),
    ),
  ).toMatchObject({
    type: "supporting_evidence",
    direction: "left_to_right",
    provenance: "explicit",
  });

  const lead = evidence(
    "Alpha delegates authorized engineering work to Alpha Team.",
    [
      { kind: "project", label: "Alpha" },
      { kind: "project", label: "Alpha Team" },
    ],
  );
  const team = evidence(
    "Alpha Team executes authorized engineering work delegated by Alpha.",
    [
      { kind: "project", label: "Alpha Team" },
      { kind: "project", label: "Alpha" },
    ],
    later,
  );
  expect(classifyNoteRelationship(lead, team)).toMatchObject({
    type: "delegation",
    direction: "left_to_right",
  });
});

test("infers grounded complementary responsibilities and rejects decoys or contradiction", () => {
  const governance = evidence(
    "Aster governs portfolio resilience and authorizes restoration planning.",
    [{ kind: "project", label: "Aster" }],
  );
  const execution = evidence(
    "Beryl implements portfolio resilience through restoration planning.",
    [{ kind: "project", label: "Beryl" }],
    later,
  );
  expect(classifyNoteRelationship(governance, execution)).toMatchObject({
    type: "complementary_responsibilities",
    direction: "undirected",
    provenance: "inferred",
  });

  const verifier = evidence(
    "Cobalt independently verifies portfolio resilience and restoration planning.",
    [{ kind: "project", label: "Cobalt" }],
    later,
  );
  expect(classifyNoteRelationship(execution, verifier)).toMatchObject({
    type: "complementary_responsibilities",
    provenance: "inferred",
  });
  expect(
    classifyNoteRelationship(
      governance,
      evidence(
        "Dunlin governs a separate orchard, seed inventory, and irrigation program.",
        [{ kind: "project", label: "Dunlin" }],
        later,
      ),
    ),
  ).toBeNull();
  expect(
    classifyNoteRelationship(
      governance,
      evidence(
        "Beryl does not implement portfolio resilience through restoration planning.",
        [{ kind: "project", label: "Beryl" }],
        later,
      ),
    ),
  ).toBeNull();
});

test.each([
  [
    "Aster governs the North Basin bridge repairs.",
    "Beryl executes the South Basin bridge repairs.",
  ],
  [
    "Aster governs North Basin inspections. Aster does not govern North Basin inspections.",
    "Beryl executes North Basin inspections.",
  ],
  [
    "Aster governs North Basin inspections. Correction: Cobalt governs North Basin inspections.",
    "Beryl executes North Basin inspections.",
  ],
  [
    "Aster governs North Basin inspections. That statement is false.",
    "Beryl executes North Basin inspections.",
  ],
  [
    "Aster records that Cobalt executes North Basin inspections.",
    "Beryl independently verifies North Basin inspections.",
  ],
])(
  "does not infer a role or objective from ambiguous evidence: %s",
  (left, right) => {
    expect(
      classifyNoteRelationship(
        evidence(left, [{ kind: "project", label: "Aster" }]),
        evidence(right, [{ kind: "project", label: "Beryl" }], later),
      ),
    ).toBeNull();
  },
);

test.each([
  [
    "Alpha delegates work to Beta. Alpha no longer delegates work to Beta.",
    "Beta executes work delegated by Alpha.",
  ],
  [
    "Alpha governs bridge inspections, allegedly.",
    "Beta executes bridge inspections.",
  ],
  [
    "Alpha governs bridge inspections, possibly.",
    "Beta executes bridge inspections.",
  ],
  [
    "Alpha governs bridge inspections, perhaps.",
    "Beta executes bridge inspections.",
  ],
])(
  "does not publish withdrawn or qualified relationship support: %s",
  (left, right) => {
    const first = evidence(left, [
      { kind: "project", label: "Alpha" },
      { kind: "project", label: "Beta" },
    ]);
    const second = evidence(
      right,
      [
        { kind: "project", label: "Alpha" },
        { kind: "project", label: "Beta" },
      ],
      later,
    );
    expect(classifyNoteRelationship(first, second)).toBeNull();
  },
);

test("affirmative statements that reports conflict support explicit disagreement", () => {
  const labels = [
    { kind: "project" as const, label: "Alpha" },
    { kind: "project" as const, label: "Beta" },
  ];
  expect(
    classifyNoteRelationship(
      evidence("Alpha's report contradicts Beta's report.", labels),
      evidence("Beta's report conflicts with Alpha's report.", labels, later),
    ),
  ).toMatchObject({ type: "contradiction", provenance: "explicit" });
});

test("shared names and semantic overlap alone do not establish a responsibility link", () => {
  const first = evidence("Obelisk and Orloom discuss engineering plans.", [
    { kind: "project", label: "Obelisk" },
    { kind: "project", label: "Orloom" },
    { kind: "topic", label: "engineering plans" },
  ]);
  const second = evidence("Orloom and Obelisk mention engineering plans.", [
    { kind: "project", label: "Obelisk" },
    { kind: "project", label: "Orloom" },
    { kind: "topic", label: "engineering plans" },
  ]);
  expect(classifyNoteRelationship(first, second)).toMatchObject({
    type: "shared_project",
    provenance: "inferred",
  });
  expect(
    classifyNoteRelationship(
      evidence("Aster governs the portfolio and records owner decisions.", [
        { kind: "project", label: "Aster" },
      ]),
      evidence(
        "Beryl executes authorized engineering missions.",
        [{ kind: "project", label: "Beryl" }],
        later,
      ),
    ),
  ).toBeNull();
});

test("does not connect separate same-project claims by shared topic and broad verbs", () => {
  const work = evidence("Alpha independently verifies Beta's bridge work.", [
    { kind: "project", label: "Alpha" },
    { kind: "project", label: "Beta" },
  ]);
  const review = evidence(
    "Alpha reviews Gamma's bridge work.",
    [
      { kind: "project", label: "Alpha" },
      { kind: "project", label: "Gamma" },
    ],
    later,
  );
  expect(classifyNoteRelationship(work, review)).toBeNull();
  expect(
    classifyNoteRelationship(
      evidence("Foxglove does not independently verify Orloom's work.", [
        { kind: "project", label: "Foxglove" },
        { kind: "project", label: "Orloom" },
      ]),
      evidence(
        "Orloom's work is not independently verified by Foxglove.",
        [
          { kind: "project", label: "Foxglove" },
          { kind: "project", label: "Orloom" },
        ],
        later,
      ),
    ),
  ).toBeNull();
});

test("keeps cross-referenced responsibilities in their own clauses", () => {
  const left = evidence(
    "Alpha independently verifies Gamma bridge work. Beta attends Delta meetings.",
    [
      { kind: "project", label: "Alpha" },
      { kind: "project", label: "Beta" },
      { kind: "project", label: "Gamma" },
      { kind: "project", label: "Delta" },
    ],
  );
  const right = evidence(
    "Beta reviews the work of Delta. Alpha attends Gamma meetings.",
    [
      { kind: "project", label: "Alpha" },
      { kind: "project", label: "Beta" },
      { kind: "project", label: "Gamma" },
      { kind: "project", label: "Delta" },
    ],
    later,
  );
  expect(classifyNoteRelationship(left, right)).toBeNull();
});
