import type { NoteRelationshipType } from "@monolith/contracts";
import { explicitContact } from "./organization";

export interface NoteRelationshipEvidence {
  quote: string;
  capturedAt: string;
  kind?: string;
  entities?: readonly string[];
  collections: ReadonlyArray<{ kind: string; label: string }>;
}

export interface RelationshipSupport {
  type: NoteRelationshipType;
  rationale: string;
  confidence: number;
  direction: "undirected" | "left_to_right" | "right_to_left";
  provenance: "explicit" | "inferred";
}

const wordCharacter = "[\\p{L}\\p{M}\\p{N}\\p{Pc}]";
const genericContext = new Set([
  "agenda",
  "call",
  "discussion",
  "follow",
  "meeting",
  "note",
  "notes",
  "plan",
  "project",
  "status",
  "team",
  "up",
  "update",
]);
const calendarWord =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|today|tomorrow|yesterday|week|month|year)$/u;

function normalize(text: string) {
  return text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

const literalPattern = (term: string) =>
  term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function containsTerm(text: string, term: string) {
  return new RegExp(
    `(?<!${wordCharacter})${literalPattern(term)}(?!${wordCharacter})`,
    "u",
  ).test(text);
}

function groundedLabels(evidence: NoteRelationshipEvidence, kind: string) {
  const quote = normalize(evidence.quote);
  return new Map(
    evidence.collections.flatMap((collection) => {
      const normalized = normalize(collection.label);
      return collection.kind === kind &&
        /[\p{L}\p{N}]/u.test(normalized) &&
        containsTerm(quote, normalized)
        ? [[normalized, collection.label] as const]
        : [];
    }),
  );
}

function commonProjectContext(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
) {
  const rightProjects = groundedLabels(right, "project");
  const projects = [...groundedLabels(left, "project").keys()].filter((label) =>
    rightProjects.has(label),
  );
  if (!projects.length) return;
  const rightTopics = groundedLabels(right, "topic");
  const topics = [...groundedLabels(left, "topic").keys()].filter((label) => {
    const words = label.match(/[\p{L}\p{N}]+/gu) ?? [];
    return (
      rightTopics.has(label) &&
      words.length >= 2 &&
      words.some(
        (word) =>
          /\p{L}/u.test(word) &&
          !genericContext.has(word) &&
          !calendarWord.test(word),
      ) &&
      !projects.some(
        (project) =>
          containsTerm(label, project) || containsTerm(project, label),
      )
    );
  });
  if (topics.length) return { projects, topics };
}

function explicitlyFollowsUp(
  quote: string,
  { projects, topics }: NonNullable<ReturnType<typeof commonProjectContext>>,
) {
  return quote.split(/(?<=[.!?;])\s+|\n/u).some((clause) => {
    const text = normalize(clause);
    if (text.endsWith("?")) return false;
    const namesTopic = topics.some((topic) => containsTerm(text, topic));
    const namesProject = projects.some((project) =>
      containsTerm(text, project),
    );
    const heading = text.split(":", 1)[0];
    const followUpHeading =
      text.includes(":") &&
      /\bfollow[- ]up\b/u.test(heading) &&
      !/\b(?:draft|planned|possible|proposed|requested|needed)\b/u.test(
        heading,
      );
    const updateOnTopic = topics.some((topic) =>
      new RegExp(
        `(?<!${wordCharacter})${literalPattern(topic)} (?:is |was |has been )?(?:now (?:expected|planned|scheduled|estimated|due)|(?:moved|changed|shifted|rescheduled) (?:from|to))\\b`,
        "u",
      ).test(text),
    );
    return updateOnTopic || ((namesTopic || namesProject) && followUpHeading);
  });
}

function hasSharedContact(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
) {
  const rightPeople = groundedLabels(right, "person");
  for (const [name, label] of groundedLabels(left, "person")) {
    const matchingLabel = rightPeople.get(name);
    if (!matchingLabel) continue;
    const leftContact = explicitContact(left.quote, label);
    if (
      leftContact &&
      leftContact === explicitContact(right.quote, matchingLabel)
    )
      return true;
  }
  return false;
}

type ExplicitRule = {
  type: NoteRelationshipType;
  statements: string[];
  rationale: string;
  symmetric?: boolean;
};

const explicitRules: readonly ExplicitRule[] = [
  {
    type: "independent_verification",
    statements: [
      "{from} (?:independently )?(?:verifies|validates|reviews|checks) (?:the )?(?:(?:engineering )?(?:work|changes|results|implementation) (?:of|from|by|delivered by) {to}|{to}['’]s (?:work|changes|results|implementation))",
      "{to}['’]s (?:work|changes|results|implementation) (?:is|was) independently (?:verified|validated|reviewed|checked) by {from}",
    ],
    rationale:
      "The passages describe one project independently verifying the other project's work.",
  },
  {
    type: "delegation",
    statements: [
      "{from} delegat(?:es|ed) (?:authorized )?(?:engineering )?(?:work|missions?|tasks?) to {to}",
      "{to} (?:takes on|executes|receives|carries out) (?:authorized )?(?:engineering )?(?:work|missions?|tasks?) delegated by {from}",
    ],
    rationale:
      "The passages describe who delegates the work and who executes it.",
  },
  {
    type: "dependency",
    statements: [
      "{from} (?:depends on|requires|is blocked by) {to}",
      "{to} (?:is a prerequisite for|must finish before) {from}",
    ],
    rationale: "The passages state that one project depends on the other.",
  },
  {
    type: "supersession",
    statements: [
      "{from} (?:supersedes|replaces) {to}",
      "{to} (?:is|was) (?:superseded|replaced) by {from}",
    ],
    rationale:
      "The passages describe a replacement of a prior record or process.",
  },
  {
    type: "contradiction",
    statements: [
      "{from}['’]s (?:result|report|statement|finding) (?:contradicts|conflicts with) {to}['’]s (?:result|report|statement|finding)",
    ],
    rationale: "The passages identify conflicting statements.",
    symmetric: true,
  },
  {
    type: "supporting_evidence",
    statements: [
      "{from} (?:preserves|records|provides) (?:engineering )?evidence (?:for|from) {to}",
      "{from}['’]s (?:records|results|findings) (?:support|corroborate) {to}['’]s (?:records|results|findings)",
    ],
    rationale:
      "The passages identify one project as a source of evidence for the other.",
  },
  {
    type: "complementary_responsibilities",
    statements: [
      "{from} and {to} have complementary responsibilities",
      "{from}['’]s responsibilities complement {to}['’]s",
    ],
    rationale:
      "The passages explicitly describe complementary responsibilities.",
    symmetric: true,
  },
  {
    type: "conceptual_similarity",
    statements: [
      "{from} and {to} use a similar approach",
      "{from} takes an approach similar to {to}",
    ],
    rationale:
      "The passages explicitly compare the approaches and do not establish a dependency.",
    symmetric: true,
  },
];

function affirmativeClauses(quote: string) {
  return (quote.match(/[^\n.!?;]+(?:[.!?;]|$)/gu) ?? [])
    .map(normalize)
    .filter(
      (clause) =>
        !clause.endsWith("?") &&
        !/\b(?:not|never|no|cannot|can't|possible|proposed|planned|might|may|would|if|whether)\b/u.test(
          clause,
        ),
    )
    .map((clause) => clause.replace(/[.!;]$/u, ""));
}

function namedStatement(
  rule: ExplicitRule,
  statement: string,
  from: string,
  to: string,
) {
  const expression = rule.statements
    .map((pattern) =>
      pattern
        .replaceAll("{from}", () => literalPattern(from))
        .replaceAll("{to}", () => literalPattern(to)),
    )
    .join("|");
  // Bind both subjects to the complete clause, excluding names that merely
  // appear elsewhere in the quotation or in an unrelated trailing fragment.
  return new RegExp(`^(?:[-*] )?(?:${expression})$`, "u").test(
    normalize(statement),
  );
}

function explicitProjectNames(evidence: NoteRelationshipEvidence) {
  const names = new Set(groundedLabels(evidence, "project").keys());
  if (evidence.kind === "project" || evidence.kind === "relationship") {
    const quote = normalize(evidence.quote);
    for (const entity of evidence.entities ?? []) {
      const name = normalize(entity);
      if (name && containsTerm(quote, name)) names.add(name);
    }
  }
  return names;
}

function explicitSupport(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
): RelationshipSupport | null {
  const leftNames = explicitProjectNames(left);
  const rightNames = explicitProjectNames(right);
  const shared = [...leftNames.keys()]
    .filter((name) => name.length <= 160 && rightNames.has(name))
    .slice(0, 8);
  const a = affirmativeClauses(left.quote);
  const b = affirmativeClauses(right.quote);
  const independent = (text: string) =>
    /\bindependently\b/u.test(normalize(text));
  for (const rule of explicitRules) {
    for (const from of shared) {
      for (const to of shared) {
        if (from === to) continue;
        const matches = (clause: string) =>
          namedStatement(rule, clause, from, to) ||
          (rule.symmetric === true && namedStatement(rule, clause, to, from));
        const supportingA = a.find(matches);
        const supportingB = b.find(matches);
        if (!supportingA || !supportingB) continue;
        if (
          rule.type === "independent_verification" &&
          !independent(supportingA) &&
          !independent(supportingB)
        )
          continue;
        if (rule.symmetric)
          return {
            type: rule.type,
            rationale: rule.rationale,
            confidence: 0.88,
            direction: "undirected",
            provenance: "explicit",
          };
        const starts = (clause: string) =>
          normalize(clause)
            .replace(/^[-*] /u, "")
            .startsWith(from + " ");
        const forwardA = starts(supportingA);
        const forwardB = starts(supportingB);
        // With two mirror declarations the note that describes the actor comes
        // first. If both passages describe the same actor, direction remains
        // ambiguous at note level and cannot be projected onto the pair.
        if (forwardA === forwardB) continue;
        return {
          type: rule.type,
          rationale: rule.rationale,
          confidence: 0.88,
          direction: forwardA ? "left_to_right" : "right_to_left",
          provenance: "explicit",
        };
      }
    }
  }
  return null;
}

/** Classify an already validated pair of exact owner-text passages. Similarity is only a shortlist signal. */
export function classifyNoteRelationship(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
): RelationshipSupport | null {
  const explicit = explicitSupport(left, right);
  if (explicit) return explicit;
  const context = commonProjectContext(left, right);
  if (context) {
    const leftTime = Date.parse(left.capturedAt);
    const rightTime = Date.parse(right.capturedAt);
    const later =
      leftTime > rightTime ? left : rightTime > leftTime ? right : null;
    if (later && explicitlyFollowsUp(later.quote, context))
      return {
        type: "temporal_follow_up",
        rationale:
          "The later passage records a follow-up on the same project topic.",
        confidence: 0.8,
        direction: later === left ? "left_to_right" : "right_to_left",
        provenance: "inferred",
      };
    return {
      type: "shared_project",
      rationale:
        "Both passages name the same project and discuss the same topic.",
      confidence: 0.75,
      direction: "undirected",
      provenance: "inferred",
    };
  }
  if (hasSharedContact(left, right))
    return {
      type: "shared_entity",
      rationale:
        "Both passages attach the same email address to the same name.",
      confidence: 0.8,
      direction: "undirected",
      provenance: "explicit",
    };
  return null;
}
