import type { MemoryConnection, MemoryEvidence } from "@monolith/contracts";

type RelationKind = "dependency" | "independence" | "sequence" | "connection";

export interface RelationRequest {
  left: string;
  right: string;
  scope: "any" | "dependency" | "independence";
}

export interface RelationMatch {
  kind: RelationKind;
  clause: string;
  from: string;
  to: string;
  symmetric: boolean;
  exactEndpoints: boolean;
}

const requestPatterns: Array<{
  pattern: RegExp;
  scope: RelationRequest["scope"];
  reverse?: boolean;
}> = [
  {
    pattern:
      /^(?:how (?:does|do|did)|does|do|did) (.+?) (?:depend on|rely on|require|need|wait on) (.+)$/iu,
    scope: "dependency",
  },
  {
    pattern:
      /^(?:how (?:does|do|did)|does|do|did) (.+?) (?:gate|block) (.+)$/iu,
    scope: "dependency",
    reverse: true,
  },
  {
    pattern:
      /^(?:what|which) (?:does|do|did) (.+?) (?:need|require) from (.+)$/iu,
    scope: "dependency",
  },
  {
    pattern: /^(?:is|was|are|were) (.+?) (?:a )?prerequisite for (.+)$/iu,
    scope: "dependency",
    reverse: true,
  },
  {
    pattern:
      /^(?:is|was|are|were) (.+?) (?:independent of|separate from) (.+)$/iu,
    scope: "independence",
  },
  {
    pattern: /^(?:are|were) (.+?) and (.+?) independent$/iu,
    scope: "independence",
  },
  {
    pattern:
      /^how (?:do|does|did|are|is|were|was) (.+?) (?:and|with) (.+?) (?:relate|connect|related|connected)(?: to each other| together)?$/iu,
    scope: "any",
  },
  {
    pattern:
      /^how (?:do|does|did|are|is|were|was) (.+?) (?:relate|connect|related|connected) (?:to|with) (.+)$/iu,
    scope: "any",
  },
  {
    pattern:
      /^(?:what (?:is|was) (?:the )?|is there (?:a )?)(?:relationship|connection) between (.+?) and (.+)$/iu,
    scope: "any",
  },
  {
    pattern: /^(?:are|were) (.+?) and (.+?) (?:related|connected)$/iu,
    scope: "any",
  },
];

const words = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("’", "'")
    .match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) ?? [];

const withoutArticle = (value: string) => value.replace(/^the\s+/iu, "");
const name = (value: string) => words(withoutArticle(value.trim())).join(" ");

/** Resolve only explicit two-endpoint requests. Other relationship intents use
 * the existing graph or request-decomposition paths. */
export function parseRelationRequest(
  question: string,
): RelationRequest | undefined {
  const text = question.trim().replace(/[?.!]+$/u, "");
  for (const { pattern, scope, reverse } of requestPatterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const [, first, second] = match as [string, string, string];
    if (
      [first, second].some((part) =>
        /[,;]|\b(?:and|or|through|via)\b/iu.test(part),
      )
    )
      return undefined;
    const left = name(reverse ? second : first);
    const right = name(reverse ? first : second);
    if (!left || !right || left === right) return undefined;
    return { left, right, scope };
  }
  return undefined;
}

type ClauseRule = {
  pattern: RegExp;
  kind: RelationKind;
  reverse?: boolean;
  symmetric?: boolean;
  exactObject?: boolean;
  list?: boolean;
  deliverable?: "from" | "for";
};

const clauseRules: ClauseRule[] = [
  {
    pattern:
      /^(.+?) (?:is|are|was|were) (?:an?|the) [^,]+, (?:independent of|separate from) (.+)$/iu,
    kind: "independence",
    symmetric: true,
    exactObject: true,
    list: true,
  },
  {
    pattern:
      /^(.+?) (?:is|are|was|were|remains?) (?:independent of|separate from) (.+)$/iu,
    kind: "independence",
    symmetric: true,
    exactObject: true,
    list: true,
  },
  {
    pattern:
      /^(.+?) (?:does not|do not|doesn't|don't|never|no longer) (?:depend(?:s)? on|rel(?:y|ies) on|require(?:s)?) (.+)$/iu,
    kind: "independence",
  },
  {
    pattern: /^(.+?) (?:require[sd]?|need[sd]?) (.+?) from (.+)$/iu,
    kind: "dependency",
    deliverable: "from",
  },
  {
    pattern:
      /^(.+?) (?:depend(?:s|ed)? on|rel(?:y|ies|ied) on) (.+?) for (.+)$/iu,
    kind: "dependency",
    deliverable: "for",
  },
  {
    pattern:
      /^(.+?) (?:depend(?:s)? on|rel(?:y|ies) on|require(?:s)?|is dependent on|is blocked by|is gated by|cannot proceed without|needs?) (.+)$/iu,
    kind: "dependency",
  },
  {
    pattern:
      /^(.+?) (?:is a prerequisite for|must finish before|gates?|blocks?) (.+)$/iu,
    kind: "dependency",
    reverse: true,
  },
  {
    pattern:
      /^(.+?) (?:follows?|starts? after|begins? after|waits? for) (?:the )?(?:receipt|delivery|approval|publication|completion|arrival) of (.+)$/iu,
    kind: "sequence",
  },
  {
    pattern:
      /^(.+?) (?:collaborates? with|partners? with|works? with|is connected to) (.+)$/iu,
    kind: "connection",
    symmetric: true,
    exactObject: true,
  },
];

const uncertain =
  /\b(?:unless|if|would|could|might|maybe|perhaps|possibly|allegedly|reportedly|tentative(?:ly)?|proposed|considered|unconfirmed|uncertain|undecided|provided that|subject to|but|or|unlike|except)\b/iu;
const trailingQualification =
  /^(?:(?:but )?only (?:if|when|after)|(?:this|that|it) (?:assumes|is conditional(?: on)?|is no longer (?:true|valid|required)|(?:was|is) (?:just |only )?(?:a proposal|tentative|withdrawn|incorrect|cancelled|canceled))|subject to|provided that)\b/iu;

const attachment =
  /^(?:access|advice|archive|approval|artifact|build|certificate|checklist|config|configuration|consent|contract|dashboard|dataset|decision|deliverable|delivery|demo|demonstration|deployment|document|documentation|equipment|estimate|export|feed|feedback|file|funding|guide|handoff|implementation|import|launch|license|migration|payment|pilot|plan|release|report|review|rollout|runbook|schema|schedule|sign-off|signoff|statement|support|test|trial|validation|work)s?$/u;
const attachmentModifier =
  /^(?:approved|automatic|complete|completed|csv|current|encryption|final|financial|first|json|manual|monthly|new|official|production|read-only|security|signed|technical|valid|verified|weekly)$/u;

function namesDeliverable(terms: readonly string[]) {
  return (
    terms.some((term) => attachment.test(term)) &&
    terms.every(
      (term) =>
        /^(?:a|an|the)$/u.test(term) ||
        attachment.test(term) ||
        attachmentModifier.test(term),
    )
  );
}

function bindsEndpoint(value: string, endpoint: string, exact: boolean) {
  const raw = value.trim().replace(/:$/u, "");
  const phrase = words(withoutArticle(raw)).join(" ");
  if (phrase === endpoint) return true;
  if (exact) return false;
  // A possessive binds a named source to its own deliverable. A bare prefix
  // also needs an artifact noun so that "Kite" does not identify "Kite Bay".
  const bare = phrase.replace(
    /^(?:(?:a|an|the|approved|complete|completed|current|final|new|official|signed|valid|verified) )+/u,
    "",
  );
  if (bare === endpoint) return true;
  if (bare.startsWith(endpoint + "'s "))
    return namesDeliverable(bare.slice(endpoint.length + 3).split(" "));
  if (!bare.startsWith(endpoint + " ")) return false;
  const suffix = bare.slice(endpoint.length + 1).split(" ");
  const displaySuffix = (
    raw.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []
  ).slice(-suffix.length);
  return (
    namesDeliverable(suffix) &&
    displaySuffix.every((term) => !/^\p{Lu}\p{Ll}+$/u.test(term))
  );
}

/** Bind the verb and both named participants in one source clause. Candidate
 * metadata can nominate a note but cannot assign its roles or polarity. */
export function matchRelationPassage(
  request: RelationRequest,
  quote: string,
): RelationMatch[] {
  const matches: RelationMatch[] = [];
  const segments = quote.match(/[^.!?;\n]+[.!?;]?/gu) ?? [];
  for (const [index, segment] of segments.entries()) {
    if (
      segment.endsWith("?") ||
      uncertain.test(segment) ||
      trailingQualification.test(segments[index + 1]?.trim() ?? "")
    )
      continue;
    const clause = segment.trim().replace(/[.!;]+$/u, "");
    for (const rule of clauseRules) {
      if (request.scope !== "any" && rule.kind === "connection") continue;
      const statement = clause.replaceAll("’", "'").match(rule.pattern);
      if (!statement) continue;
      const [, subject, first, second] = statement;
      const object = rule.deliverable === "from" ? second : first;
      const artifact = rule.deliverable === "from" ? first : second;
      if (
        !subject ||
        !object ||
        (rule.deliverable === "from" &&
          (!artifact || !namesDeliverable(words(artifact))))
      )
        continue;
      const objectPhrases = rule.list ? object.split(/,|\band\b/iu) : [object];
      for (const [left, right] of [
        [request.left, request.right],
        [request.right, request.left],
      ] as const) {
        const [from, to] = rule.reverse ? [right, left] : [left, right];
        if (
          request.scope === "dependency" &&
          !rule.symmetric &&
          from !== request.left
        )
          continue;
        if (!bindsEndpoint(subject, left, rule.exactObject ?? false)) continue;
        const objectPhrase = objectPhrases.find((item) =>
          bindsEndpoint(item, right, rule.exactObject ?? false),
        );
        if (!objectPhrase) continue;
        matches.push({
          kind: rule.kind,
          clause,
          from,
          to,
          symmetric: rule.symmetric ?? false,
          exactEndpoints:
            !rule.deliverable &&
            bindsEndpoint(subject, left, true) &&
            bindsEndpoint(objectPhrase, right, true),
        });
      }
    }
  }
  return matches;
}

const explicitLinkTypes = new Set<MemoryConnection["type"]>([
  "delegation",
  "independent_verification",
  "complementary_responsibilities",
  "supporting_evidence",
  "shared_entity",
  "shared_project",
]);

/** Check an owner-scoped, revision-validated projection before display. A
 * deliverable assertion can support an answer but cannot prove a graph hop
 * between whole projects. */
export function supportsRecallLink(
  edge: MemoryConnection,
  sources: ReadonlyMap<string, MemoryEvidence>,
): boolean {
  if (!edge.grounded || edge.status === "rejected") return false;
  const from = sources.get(edge.fromMemoryId);
  const to = sources.get(edge.toMemoryId);
  if (
    !from ||
    !to ||
    from.captureId === to.captureId ||
    from.temporalState === "superseded" ||
    to.temporalState === "superseded"
  )
    return false;
  if (edge.type === "temporal_follow_up") {
    const subject = name(from.subject);
    const topic = name(from.predicate);
    return Boolean(
      subject &&
      subject === name(to.subject) &&
      topic &&
      topic === name(to.predicate) &&
      [from, to].every((source) => {
        const quote = ` ${name(source.quote)} `;
        return quote.includes(` ${subject} `) && quote.includes(` ${topic} `);
      }) &&
      from.capturedAt >= to.capturedAt &&
      /\b(?:update|follow[- ]?up|now|rescheduled|revised|moved|changed)\b/iu.test(
        from.quote,
      ),
    );
  }
  if (from.temporalState !== "current" || to.temporalState !== "current")
    return false;
  if (edge.type !== "dependency")
    return (
      edge.status === "accepted" ||
      (edge.provenance === "explicit" && explicitLinkTypes.has(edge.type))
    );
  if (edge.direction !== "from_to") return false;
  const left = name(from.subject);
  const right = name(to.subject);
  if (!left || !right || left === right) return false;
  return [from, to].every(({ quote }) =>
    matchRelationPassage({ left, right, scope: "dependency" }, quote).some(
      (claim) => claim.kind === "dependency" && claim.exactEndpoints,
    ),
  );
}

const relationLabel: Record<RelationKind, string> = {
  dependency: "Dependency",
  independence: "Independence or explicit denial",
  sequence: "Sequence",
  connection: "Connection",
};

/** Cite the unmodified source passages. A sequence is not elevated to a
 * blanket dependency, and contradictory statements remain unresolved. */
export function synthesizeDirectRelation(
  request: RelationRequest,
  evidence: ReadonlyArray<
    Pick<MemoryEvidence, "quote" | "temporalState"> &
      Partial<Pick<MemoryEvidence, "attribution">>
  >,
) {
  const supported = evidence.flatMap((source, index) => {
    if (source.temporalState === "superseded") return [];
    const claims = matchRelationPassage(request, source.quote);
    if (!claims.length) return [];
    const labels = [
      ...new Set(
        claims.map(({ kind, exactEndpoints }) =>
          kind === "dependency" && !exactEndpoints
            ? "Scoped dependency"
            : relationLabel[kind],
        ),
      ),
    ];
    return [
      {
        claims,
        current:
          source.temporalState === "current" &&
          (source.attribution === undefined || source.attribution === "owner"),
        facet: {
          text: `${labels.join(" and ")} evidence (${source.temporalState}): “${source.quote}” [${index + 1}]`,
          citations: [index + 1],
          supported: true,
        },
      },
    ];
  });
  if (!supported.length) return undefined;
  const facets = supported.map(({ facet }) => facet);
  const claims = supported
    .filter(({ current }) => current)
    .flatMap((item) => item.claims);
  const sequenceOnly =
    request.scope !== "any" &&
    claims.length > 0 &&
    claims.every(({ kind }) => kind === "sequence");
  const independenceUnresolved =
    request.scope === "independence" &&
    claims.length > 0 &&
    !claims.some(
      ({ kind, symmetric, exactEndpoints }) =>
        (kind === "independence" && symmetric) ||
        (kind === "dependency" && exactEndpoints),
    ) &&
    ![request.left, request.right].every((side) =>
      claims.some(({ kind, from }) => kind === "independence" && from === side),
    );
  const conflict = claims.some(
    (claim) =>
      claim.kind === "dependency" &&
      claim.exactEndpoints &&
      claims.some(
        ({ kind, from, to, symmetric, exactEndpoints }) =>
          kind === "independence" &&
          exactEndpoints &&
          ((claim.from === from && claim.to === to) ||
            (symmetric && claim.from === to && claim.to === from)),
      ),
  );
  if (conflict)
    facets.push({
      text: "The cited passages disagree about the dependency. The notes do not establish which account is current.",
      citations: [],
      supported: false,
    });
  if (sequenceOnly)
    facets.push({
      text: "The cited passages establish the order of events. The requested dependency remains unresolved.",
      citations: [],
      supported: false,
    });
  if (!claims.length || independenceUnresolved)
    facets.push({
      text: independenceUnresolved
        ? "The cited passages leave independence unresolved."
        : "The cited passages do not establish a current owner-attributed relationship.",
      citations: [],
      supported: false,
    });
  return {
    answer: facets.map(({ text }) => text).join("\n"),
    facets,
    partial:
      conflict || sequenceOnly || !claims.length || independenceUnresolved,
  };
}
