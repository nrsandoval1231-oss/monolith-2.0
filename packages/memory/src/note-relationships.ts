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
  statements: Array<{
    pattern: string;
    orientation: "from_to" | "to_from" | "undirected";
  }>;
  rationale: string;
  symmetric?: boolean;
};

const explicitRules: readonly ExplicitRule[] = [
  {
    type: "independent_verification",
    statements: [
      {
        pattern:
          "{from} (?:independently )?(?:verifies|validates|reviews|checks) (?:the )?(?:(?:engineering )?(?:work|changes|results|implementation) (?:of|from|by|delivered by) {to}|{to}['’]s (?:work|changes|results|implementation))",
        orientation: "from_to",
      },
      {
        pattern:
          "{to}['’]s (?:work|changes|results|implementation) (?:is|was) independently (?:verified|validated|reviewed|checked) by {from}",
        orientation: "to_from",
      },
    ],
    rationale:
      "The passages describe one project independently verifying the other project's work.",
  },
  {
    type: "delegation",
    statements: [
      {
        pattern:
          "{from} delegat(?:es|ed) (?:authorized )?(?:engineering )?(?:work|missions?|tasks?) to {to}",
        orientation: "from_to",
      },
      {
        pattern:
          "{to} (?:takes on|executes|receives|carries out) (?:authorized )?(?:engineering )?(?:work|missions?|tasks?) delegated by {from}",
        orientation: "to_from",
      },
    ],
    rationale:
      "The passages describe who delegates the work and who executes it.",
  },
  {
    type: "dependency",
    statements: [
      {
        pattern: "{from} (?:depends on|requires|is blocked by) {to}",
        orientation: "from_to",
      },
      {
        pattern: "{to} (?:is a prerequisite for|must finish before) {from}",
        orientation: "to_from",
      },
    ],
    rationale: "The passages state that one project depends on the other.",
  },
  {
    type: "supersession",
    statements: [
      {
        pattern: "{from} (?:supersedes|replaces) {to}",
        orientation: "from_to",
      },
      {
        pattern: "{to} (?:is|was) (?:superseded|replaced) by {from}",
        orientation: "to_from",
      },
    ],
    rationale:
      "The passages describe a replacement of a prior record or process.",
  },
  {
    type: "contradiction",
    statements: [
      {
        pattern:
          "{from}['’]s (?:result|report|statement|finding) (?:contradicts|conflicts with) {to}['’]s (?:result|report|statement|finding)",
        orientation: "undirected",
      },
    ],
    rationale: "The passages identify conflicting statements.",
    symmetric: true,
  },
  {
    type: "supporting_evidence",
    statements: [
      {
        pattern:
          "{from} (?:preserves|records|provides) (?:engineering )?evidence (?:for|from) {to}",
        orientation: "from_to",
      },
      {
        pattern:
          "{from}['’]s (?:records|results|findings) (?:support|corroborate) {to}['’]s (?:records|results|findings)",
        orientation: "from_to",
      },
      {
        pattern:
          "{to}['’]s (?:records|results|findings) (?:are|were) (?:supported|corroborated) by {from}['’]s (?:records|results|findings)",
        orientation: "to_from",
      },
    ],
    rationale:
      "The passages identify one project as a source of evidence for the other.",
  },
  {
    type: "complementary_responsibilities",
    statements: [
      {
        pattern: "{from} and {to} have complementary responsibilities",
        orientation: "undirected",
      },
      {
        pattern: "{from}['’]s responsibilities complement {to}['’]s",
        orientation: "undirected",
      },
    ],
    rationale:
      "The passages explicitly describe complementary responsibilities.",
    symmetric: true,
  },
  {
    type: "conceptual_similarity",
    statements: [
      {
        pattern: "{from} and {to} use a similar approach",
        orientation: "undirected",
      },
      {
        pattern: "{from} takes an approach similar to {to}",
        orientation: "undirected",
      },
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

function hasPassageQualification(quote: string) {
  return /\b(?:allegedly|alleged|reportedly|supposedly|purportedly|uncertain(?:ly)?|unverified|unconfirmed|disputed|hypothetical(?:ly)?|might|may|could|would|possibly|perhaps|apparently|seems?|appears?|claimed|claims|claiming|qualifies|qualification|retracts?|retracted|withdraws?|withdrawn|corrects?|correction)\b/iu.test(
    quote,
  );
}

/** True when a complete evidence passage cannot safely support a relation. */
export function isRelationshipPassageEligible(quote: string) {
  const normalized = normalize(quote);
  return (
    !/\b(?:allegedly|alleged|reportedly|supposedly|purportedly|unverified|unconfirmed|retracted|withdrawn|denied|contradicts?|disputes?)\b/u.test(
      normalized,
    ) &&
    !/\b(?:not|never|no longer|no more|stopped|ceased|doesn't|didn't|cannot|can't|without|might|may|could|would|possibly|perhaps|apparently|seems?|appears?|claimed|claims|claiming)\b[^.!?;]*\b(?:govern|governs|governed|execute|executes|executed|delegate|delegates|delegated|verify|verifies|verified|provide|provides|provided)\b/u.test(
      normalized,
    )
  );
}

function namedStatement(
  rule: ExplicitRule,
  statement: string,
  from: string,
  to: string,
) {
  return rule.statements.find((ruleStatement) => {
    const expression = ruleStatement.pattern
      .replaceAll("{from}", () => literalPattern(from))
      .replaceAll("{to}", () => literalPattern(to));
    // Bind both subjects to the complete clause, excluding names that merely
    // appear elsewhere in the quotation or in an unrelated trailing fragment.
    return new RegExp(`^(?:[-*] )?(?:${expression})$`, "u").test(
      normalize(statement),
    );
  });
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
  if (
    hasPassageQualification(left.quote) ||
    hasPassageQualification(right.quote)
  )
    return null;
  const names = [...explicitProjectNames(left), ...explicitProjectNames(right)];
  const withdrawal =
    /\b(?:no longer|no more|stopped|ceased|does not|did not|doesn't|didn't|never)\b[^.!?;]{0,100}\b(?:delegate|delegates|delegated|provide|provides|provided|execute|executes|executed|verify|verifies|verified)\b/u;
  if (
    names.some((name) =>
      [left.quote, right.quote].some(
        (quote) =>
          containsTerm(normalize(quote), normalize(name)) &&
          withdrawal.test(normalize(quote)),
      ),
    )
  )
    return null;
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
        const bind = (clause: string) =>
          namedStatement(rule, clause, from, to) ||
          (rule.symmetric === true
            ? namedStatement(rule, clause, to, from)
            : undefined);
        const supportingA = a.flatMap((clause) => {
          const form = bind(clause);
          return form ? [{ clause, form }] : [];
        });
        const supportingB = b.flatMap((clause) => {
          const form = bind(clause);
          return form ? [{ clause, form }] : [];
        });
        if (!supportingA.length || !supportingB.length) continue;
        if (
          rule.type === "independent_verification" &&
          !supportingA.some(({ clause }) => independent(clause)) &&
          !supportingB.some(({ clause }) => independent(clause))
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
        const left = new Set(supportingA.map(({ form }) => form.orientation));
        const right = new Set(supportingB.map(({ form }) => form.orientation));
        const forward =
          left.size === 1 &&
          left.has("from_to") &&
          right.size === 1 &&
          right.has("to_from");
        const reverse =
          left.size === 1 &&
          left.has("to_from") &&
          right.size === 1 &&
          right.has("from_to");
        if (!forward && !reverse) continue;
        return {
          type: rule.type,
          rationale: rule.rationale,
          confidence: 0.88,
          direction: forward ? "left_to_right" : "right_to_left",
          provenance: "explicit",
        };
      }
    }
  }
  return null;
}

const roleFamilies = [
  {
    name: "governance",
    pattern: /\b(?:governs?|sets? policy|authoriz(?:es|ation)|approves?)\b/u,
  },
  {
    name: "execution",
    pattern: /\b(?:executes?|implements?|builds?|delivers?|operates?)\b/u,
  },
  {
    name: "verification",
    pattern:
      /\b(?:independently verifies?|validates?|audits?|reviews?|checks?)\b/u,
  },
  {
    name: "evidence",
    pattern: /\b(?:records?|preserves?|documents?|provides?)\b/u,
  },
];
const objectiveStopWords = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "their",
  "into",
  "work",
  "task",
  "tasks",
  "responsibility",
  "responsibilities",
  "project",
  "system",
  "process",
  "plan",
  "team",
  "note",
  "notes",
  "support",
  "approved",
  "authorized",
  "engineering",
  "independent",
  "independently",
  "governance",
]);

function roleAndObjectives(evidence: NoteRelationshipEvidence) {
  const quote = normalize(evidence.quote);
  // Automatic inference handles one affirmative statement. Additional
  // sentences or contrast clauses can withdraw a role or change its subject.
  if (
    /[.!?;].*\S/u.test(quote) ||
    /\n\s*\S/u.test(evidence.quote.trim()) ||
    /\b(?:not|never|cannot|can't|incorrect|mistaken|retracted|contradicts?|instead|but|however|although|except)\b/u.test(
      quote,
    )
  )
    return;
  const projects = [...groundedLabels(evidence, "project").keys()]
    .filter((project) => project.length <= 100)
    .sort((a, b) => b.length - a.length);
  const clauses = affirmativeClauses(quote);
  for (const clause of clauses) {
    const subject = projects.find((project) =>
      new RegExp(`^(?:[-*] )?${literalPattern(project)} `, "u").test(clause),
    );
    if (!subject) continue;
    const predicate = clause.replace(
      new RegExp(`^(?:[-*] )?${literalPattern(subject)} `, "u"),
      "",
    );
    for (const { name: role, pattern } of roleFamilies) {
      const verb = pattern.exec(predicate);
      if (!verb || verb.index !== 0) continue;
      const object = predicate
        .slice(verb[0].length)
        .trim()
        .replace(/^(?:(?:the|a|an) )+/u, "")
        .split(/\s+(?:and|through|by|with|while|using)\s+|,/u)[0]!;
      if (/^(?:that|how|whether|who|what)\b/u.test(object)) continue;
      const terms = object.match(/[\p{L}\p{N}]+/gu) ?? [];
      if (
        terms.filter(
          (term) => term.length >= 4 && !objectiveStopWords.has(term),
        ).length < 2
      )
        continue;
      return { subject, role, objective: terms.join(" ") };
    }
  }
}

function inferredComplement(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
): RelationshipSupport | null {
  if (
    hasPassageQualification(left.quote) ||
    hasPassageQualification(right.quote)
  )
    return null;
  const a = roleAndObjectives(left);
  const b = roleAndObjectives(right);
  if (!a || !b || a.subject === b.subject || a.role === b.role) return null;
  // Keep qualifiers and word order. Keyword overlap can shortlist candidates,
  // but cannot establish that two notes describe the same objective.
  if (a.objective !== b.objective) return null;
  const pair = new Set([a.role, b.role]);
  const complementary =
    (pair.has("governance") && pair.has("execution")) ||
    (pair.has("execution") && pair.has("verification")) ||
    (pair.has("evidence") && pair.has("verification")) ||
    (pair.has("governance") && pair.has("verification"));
  if (!complementary) return null;
  return {
    type: "complementary_responsibilities",
    rationale: `${a.subject} and ${b.subject} have distinct ${a.role} and ${b.role} responsibilities for the shared objective: ${a.objective}.`,
    confidence: 0.78,
    direction: "undirected",
    provenance: "inferred",
  };
}

/** Classify an already validated pair of exact owner-text passages. Similarity is only a shortlist signal. */
export function classifyNoteRelationship(
  left: NoteRelationshipEvidence,
  right: NoteRelationshipEvidence,
): RelationshipSupport | null {
  if (
    !isRelationshipPassageEligible(left.quote) ||
    !isRelationshipPassageEligible(right.quote)
  )
    return null;
  const explicit = explicitSupport(left, right);
  if (explicit) return explicit;
  const complementary = inferredComplement(left, right);
  if (complementary) return complementary;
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
