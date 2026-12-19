import type { NoteRelationshipType } from "@monolith/contracts";
import { explicitContact } from "./organization";

export interface NoteRelationshipEvidence {
  quote: string;
  capturedAt: string;
  collections: ReadonlyArray<{ kind: string; label: string }>;
}

export interface RelationshipSupport {
  type: NoteRelationshipType;
  rationale: string;
  confidence: number;
  direction: "undirected" | "left_to_right" | "right_to_left";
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

/** Classify an already validated pair of exact owner-text passages. Similarity is only a shortlist signal. */
export function classifyNoteRelationship(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
): RelationshipSupport | null {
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
      };
    return {
      type: "shared_project",
      rationale:
        "Both passages name the same project and discuss the same topic.",
      confidence: 0.75,
      direction: "undirected",
    };
  }
  if (hasSharedContact(left, right))
    return {
      type: "shared_entity",
      rationale:
        "Both passages attach the same email address to the same name.",
      confidence: 0.8,
      direction: "undirected",
    };
  return null;
}
