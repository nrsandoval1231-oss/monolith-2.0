import type { MemoryEvidence } from "@monolith/contracts";

type MatchesTerm = (term: string, text: string) => boolean;

const dateControls = new Set([
  "s",
  "date",
  "day",
  "year",
  "time",
  "when",
  "current",
  "currently",
  "latest",
  "last",
  "most",
  "newest",
  "next",
  "recent",
  "original",
  "originally",
  "previous",
  "previously",
  "historical",
  "change",
  "changed",
  "move",
  "moved",
  "shifted",
  "rescheduled",
  "scheduled",
  "should",
  "will",
  "would",
  "could",
  "please",
]);

const withdrawnDate =
  /\b(?:no longer(?:\s+[\p{L}-]+){0,3}\s+(?:scheduled|planned|due|set|expected)|(?:is|was|will be) not (?:scheduled|planned|due|set|expected)|cancel(?:led|ed)|called off|scrapped|withdrawn)\b/iu;

function assertions(quote: string): string[] {
  return quote
    .split(
      /(?:(?<=[!?])|(?<!\b(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.)(?<=\.))\s+|[;\n]|\s+\b(?:whereas|but|while)\b\s+/iu,
    )
    .map((text) => text.trim())
    .filter((text) => text && !text.endsWith("?"));
}

/** A calendar value and its requested topic must occur in the same assertion. */
export function supportsDatedTopic(
  quote: string,
  focusTerms: readonly string[],
  termInClause: MatchesTerm,
  isDated: (clause: string) => boolean,
  options?: {
    assertScope?: (clause: string, previous: string | undefined) => boolean;
    allowWithdrawn?: boolean;
  },
): boolean {
  const topics = focusTerms.filter((term) => !dateControls.has(term));
  return assertions(quote).some(
    (clause, index, clauses) =>
      isDated(clause) &&
      (options?.allowWithdrawn || !withdrawnDate.test(clause)) &&
      topics.every((term) => termInClause(term, clause)) &&
      (!options?.assertScope ||
        options.assertScope(clause, clauses[index - 1])),
  );
}

export function withdrawsDatedTopic(
  quote: string,
  focusTerms: readonly string[],
  termInClause: MatchesTerm,
  assertScope: (clause: string) => boolean,
): boolean {
  const topics = focusTerms.filter((term) => !dateControls.has(term));
  return assertions(quote).some(
    (clause) =>
      withdrawnDate.test(clause) &&
      topics.every((term) => termInClause(term, clause)) &&
      assertScope(clause),
  );
}

const countControls = new Set([
  "s",
  "count",
  "many",
  "number",
  "total",
  "change",
  "changed",
  "changing",
  "move",
  "moved",
  "revised",
  "increase",
  "increased",
  "decrease",
  "decreased",
  "go",
  "went",
]);

const numberWords = new Map(
  [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
    "twenty",
  ].map((word, number) => [word, number]),
);
const quantity = `(?:\\d{1,3}(?:,\\d{3})+|\\d+|${[...numberWords.keys()].join("|")})`;
const quantityStart = String.raw`(?<![\p{L}\p{N}.\p{Sc}-])`;
const quantityEnd = String.raw`(?![\p{L}\p{N}%]|[.-][\p{L}\p{N}]|\s+(?:hundred|thousand|million|billion)\b)`;
const interveningWords = `(?:\\s+[\\p{L}-]+){0,4}`;
const insteadOf = new RegExp(
  `${quantityStart}(${quantity})${quantityEnd}${interveningWords}\\s+(?:instead of|replaces?)\\s+(${quantity})${quantityEnd}`,
  "iu",
);
const fromTo = new RegExp(
  `\\b(?:chang(?:ed|es)|mov(?:ed|es)|rais(?:ed|es)|lower(?:ed|s)|increas(?:ed|es)|decreas(?:ed|es)|reduc(?:ed|es)|cut|went)\\s+from\\s+(${quantity})${quantityEnd}${interveningWords}\\s+to\\s+(${quantity})${quantityEnd}`,
  "iu",
);
const numbersInText = new RegExp(
  `${quantityStart}${quantity}${quantityEnd}`,
  "giu",
);
const reasonMarker = /\b(?:because(?: of)?|so that|due to|in order to)\b/iu;
const changeQuestion =
  /\b(?:chang\w*|revis\w*|mov\w*|increas\w*|decreas\w*|go from|went from)\b/iu;
const countQuestion = /\b(?:count|how many|number of|total)\b/iu;
const previousPlan =
  /\b(?:initially|originally|earlier|previously|formerly|plan(?:ned)?|scheduled|allocated|budgeted|projected|expected|agreed|approved|targeted)\b/iu;
const qualifiedValue =
  /\b(?:if|unless|might|could|would|maybe|perhaps|reportedly|hypothetically|not|never|at least|at most|up to|around|roughly|about|between)\b/iu;
const month =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const calendarDate = new RegExp(
  `\\b(?:\\d{4}-\\d{2}-\\d{2}|${month}\\.?\\s+\\d{1,2}(?:,\\s*\\d{4})?|\\d{1,2}\\s+${month}\\b(?:\\s+\\d{4})?)\\b`,
  "giu",
);

const writtenDate = `(?:\\d{4}-\\d{2}-\\d{2}|${month}\\.?\\s+\\d{1,2}(?:,?\\s+\\d{4})?)`;
const optionalWeekday = String.raw`(?:(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?),?\s+)?`;
const dateValue = `(${optionalWeekday}${writtenDate})`;
const replacesDate = new RegExp(
  `\\b${dateValue}\\s+(?:replaces|supersedes)\\s+${dateValue}\\b(?!,?\\s*\\d)`,
  "giu",
);
const movedDate = new RegExp(
  `\\b(?:moved|changed|shifted|rescheduled)\\s+from\\s+${dateValue}\\s+to\\s+${dateValue}\\b(?!,?\\s*\\d)`,
  "giu",
);
const dateValues = new RegExp(`\\b${writtenDate}\\b`, "giu");
const speculativeDate =
  /\b(?:draft|suggested|propos(?:e[ds]?|al)|tentative(?:ly)?|unconfirmed|possible|pending|consider(?:ing|ed))\b/iu;

function calendarValue(
  text: string,
): { year: number | undefined; monthIndex: number; day: number } | undefined {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/u);
  const named = new RegExp(
    `\\b(${month})\\.?\\s+(\\d{1,2})(?:,?\\s+(\\d{4}))?\\b`,
    "iu",
  ).exec(text);
  const monthNames = "jan feb mar apr may jun jul aug sep oct nov dec".split(
    " ",
  );
  const yearText = iso?.[1] ?? named?.[3];
  const year = yearText ? Number(yearText) : undefined;
  const monthIndex = iso
    ? Number(iso[2]) - 1
    : monthNames.indexOf(named?.[1]?.slice(0, 3).toLowerCase() ?? "");
  const day = Number(iso?.[3] ?? named?.[2]);
  if (
    (year !== undefined && year < 100) ||
    monthIndex < 0 ||
    monthIndex > 11 ||
    day < 1
  )
    return undefined;
  const date = new Date(Date.UTC(year ?? 2000, monthIndex, day));
  return date.getUTCDate() === day ? { year, monthIndex, day } : undefined;
}

function quantityValue(value: string): number {
  return (
    numberWords.get(value.toLowerCase()) ?? Number(value.replaceAll(",", ""))
  );
}

function normalized(text: string): string {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ");
}

function namesEntity(text: string, entity: string): boolean {
  return ` ${text} `.includes(` ${entity} `);
}

function requestedEntity(entities: readonly string[]): string | undefined {
  const names = [...new Set(entities.map(normalized).filter(Boolean))];
  const distinct = names.filter(
    (name) =>
      !names.some((longer) => longer !== name && namesEntity(longer, name)),
  );
  return distinct.length === 1 ? distinct[0] : undefined;
}

/** Report exact old/new wording from an affirmative, same-event replacement.
 * Match a separate earlier source only when the old calendar date includes its year. */
export function findExplicitDateReplacement({
  evidence,
  entities,
  focusTerms,
  termInClause,
}: {
  evidence: readonly Pick<
    MemoryEvidence,
    | "id"
    | "quote"
    | "attribution"
    | "temporalState"
    | "capturedAt"
    | "captureId"
  >[];
  entities: readonly string[];
  focusTerms: readonly string[];
  termInClause: MatchesTerm;
}):
  | {
      replacement: string;
      superseded: string | undefined;
      previousDate: string;
      revisedDate: string;
    }
  | undefined {
  const entity = requestedEntity(entities);
  if (!entity) return undefined;
  const topics = focusTerms.filter((term) => !dateControls.has(term));
  const onTopic = (clause: string) =>
    namesEntity(normalized(clause), entity) &&
    topics.every((term) => termInClause(term, clause));
  const changes = evidence.flatMap((item) => {
    if (item.attribution !== "owner" || item.temporalState !== "current")
      return [];
    return assertions(item.quote).flatMap((clause) => {
      if (
        !onTopic(clause) ||
        qualifiedValue.test(clause) ||
        speculativeDate.test(clause)
      )
        return [];
      const changes = [
        ...[...clause.matchAll(replacesDate)].map((match) => ({
          previousDate: match[2]!,
          revisedDate: match[1]!,
        })),
        ...[...clause.matchAll(movedDate)].map((match) => ({
          previousDate: match[1]!,
          revisedDate: match[2]!,
        })),
      ];
      if (changes.length !== 1) return [];
      const { previousDate, revisedDate } = changes[0]!;
      const previous = calendarValue(previousDate);
      const revised = calendarValue(revisedDate);
      if (
        !previous ||
        !revised ||
        (previous.day === revised.day &&
          previous.monthIndex === revised.monthIndex &&
          (previous.year === undefined ||
            revised.year === undefined ||
            previous.year === revised.year))
      )
        return [];
      return [{ item, previous, previousDate, revisedDate }];
    });
  });
  if (changes.length !== 1) return undefined;
  const { item, previous, previousDate, revisedDate } = changes[0]!;
  const earlier =
    previous.year !== undefined
      ? evidence.filter(
          (source) =>
            source.captureId !== item.captureId &&
            source.capturedAt < item.capturedAt &&
            source.attribution === "owner" &&
            source.temporalState !== "uncertain" &&
            assertions(source.quote).some((clause) => {
              if (
                !onTopic(clause) ||
                !previousPlan.test(clause) ||
                qualifiedValue.test(clause)
              )
                return false;
              const dates = [...clause.matchAll(dateValues)];
              const candidate =
                dates.length === 1 ? calendarValue(dates[0]![0]) : undefined;
              return (
                candidate !== undefined &&
                candidate.year === previous.year &&
                candidate.monthIndex === previous.monthIndex &&
                candidate.day === previous.day
              );
            }),
        )
      : [];
  return {
    replacement: item.id,
    superseded: earlier.length === 1 ? earlier[0]!.id : undefined,
    previousDate,
    revisedDate,
  };
}

type TemporalPassage = Pick<
  MemoryEvidence,
  | "quote"
  | "entities"
  | "attribution"
  | "temporalState"
  | "capturedAt"
  | "captureId"
>;

function scopedAssertion(
  clause: string,
  memory: TemporalPassage,
  entity: string,
): boolean {
  const statement = normalized(clause);
  const startsWithSubject = [
    "",
    "the ",
    "for ",
    "for the ",
    "initially ",
    "originally ",
  ].some((prefix) => statement.startsWith(`${prefix}${entity} `));
  return (
    startsWithSubject &&
    !memory.entities.some((label) => {
      const other = normalized(label);
      return (
        other &&
        other !== entity &&
        !namesEntity(entity, other) &&
        namesEntity(statement, other)
      );
    })
  );
}

function countSlot(
  before: string,
  facets: readonly string[],
  termInClause: MatchesTerm,
): boolean {
  const marker =
    /\b(?:count|number|total|headcount)\b(?:\s+(?:was|is|were|initially|originally|previously|planned|set|expected|now|to|at|for|of))*$/iu.exec(
      before.trim(),
    );
  if (!marker) return false;
  const words = before.slice(0, marker.index).trim().split(/\s+/u);
  const near = words.slice(-3).join(" ");
  return (
    facets.some((facet) => termInClause(facet, words.at(-1) ?? "")) &&
    facets.every((facet) => termInClause(facet, near))
  );
}

function replacedCount(
  statement: string,
  facets: readonly string[],
  termInClause: MatchesTerm,
): number | undefined {
  if (qualifiedValue.test(statement)) return undefined;
  const datedTextExcluded = statement.replace(calendarDate, " ");
  const replacement = insteadOf.exec(datedTextExcluded);
  const change = fromTo.exec(datedTextExcluded);
  // A nearby mention of the requested facet cannot establish a change to it.
  if (Boolean(replacement) === Boolean(change)) return undefined;
  const match = (replacement ?? change)!;
  if (
    !facets.every((facet) => termInClause(facet, match[0])) &&
    !countSlot(datedTextExcluded.slice(0, match.index), facets, termInClause)
  )
    return undefined;
  const oldValue = quantityValue(match[replacement ? 2 : 1]!);
  const newValue = quantityValue(match[replacement ? 1 : 2]!);
  return Number.isSafeInteger(oldValue) &&
    Number.isSafeInteger(newValue) &&
    oldValue !== newValue
    ? oldValue
    : undefined;
}

function statesPlanValue(
  clause: string,
  value: number,
  facets: readonly string[],
  termInClause: MatchesTerm,
): boolean {
  if (!previousPlan.test(clause) || qualifiedValue.test(clause)) return false;
  const text = clause.replace(calendarDate, " ");
  return [...text.matchAll(numbersInText)].some((match) => {
    if (quantityValue(match[0]) !== value) return false;
    const before = text.slice(0, match.index).trim();
    const after = text.slice(match.index + match[0].length).trim();
    const near = /^(?:[\p{L}-]+\s+)?[\p{L}-]+/u.exec(after)?.[0] ?? "";
    return (
      facets.every((facet) => termInClause(facet, near)) ||
      countSlot(before, facets, termInClause)
    );
  });
}

type ChangeEvidence<T extends TemporalPassage> = {
  question: string;
  priorQuestion: string;
  entities: readonly string[];
  facetTerms: readonly string[];
  termInClause: MatchesTerm;
  rationale: readonly T[];
  eligible: readonly T[];
};

/** Attach a corroborating earlier count only to an explicit causal transition.
 * A statement of the reason is sufficient on its own. */
export function findPriorChangeEvidence<T extends TemporalPassage>({
  question,
  priorQuestion,
  entities,
  facetTerms,
  termInClause,
  rationale,
  eligible,
}: ChangeEvidence<T>): T | undefined {
  if (
    !/^why\s*\??$/iu.test(question) ||
    !changeQuestion.test(priorQuestion) ||
    !countQuestion.test(priorQuestion)
  )
    return undefined;
  const entity = requestedEntity(entities);
  const facets = facetTerms.filter((term) => !countControls.has(term));
  if (!entity || !facets.length) return undefined;

  const transitions = rationale.flatMap((item) => {
    if (item.attribution !== "owner" || item.temporalState !== "current")
      return [];
    return assertions(item.quote).flatMap((clause) => {
      const causal = reasonMarker.exec(clause);
      if (
        !causal ||
        !/\p{L}/u.test(clause.slice(causal.index + causal[0].length))
      )
        return [];
      const statement = clause.slice(0, causal.index);
      if (
        !scopedAssertion(statement, item, entity) ||
        !facets.every((facet) => termInClause(facet, statement))
      )
        return [];
      const value = replacedCount(statement, facets, termInClause);
      return value === undefined ? [] : [{ item, value }];
    });
  });
  if (transitions.length !== 1) return undefined;
  const { item, value } = transitions[0]!;
  const priorByCapture = new Map<string, T>();
  for (const prior of eligible) {
    if (
      prior.captureId !== item.captureId &&
      prior.capturedAt < item.capturedAt &&
      prior.attribution === "owner" &&
      prior.temporalState !== "uncertain" &&
      !priorByCapture.has(prior.captureId) &&
      assertions(prior.quote).some(
        (clause) =>
          scopedAssertion(clause, prior, entity) &&
          facets.every((facet) => termInClause(facet, clause)) &&
          statesPlanValue(clause, value, facets, termInClause),
      )
    )
      priorByCapture.set(prior.captureId, prior);
  }
  return priorByCapture.size === 1
    ? priorByCapture.values().next().value
    : undefined;
}
