import type { MemoryEvidence, MemoryConnection } from "@monolith/contracts";

const ignored = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "the",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
]);
function words(value: string): string[] {
  return (
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => word.length > 1 && !ignored.has(word));
}

function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss"))
    return word.slice(0, -1);
  return word;
}

// Parse the request independently of retrieved evidence. A missing name must
// still count toward coverage, even when the user typed it in lowercase.
function requestedProjects(question: string): string[] {
  const names = question
    .normalize("NFKC")
    .split(
      /[,;]|\b(?:and|or|with|to|versus|vs|between|relate|related|relationship|connect|connected|connection|compare|comparison|overlap|intersect)\b/iu,
    )
    .map((part) =>
      words(part)
        .filter(
          (term) =>
            !/^(?:each|other|duties|roles|responsibilities|did|explain|tell|me|please|projects|these|those)$/.test(
              term,
            ),
        )
        .join(" "),
    )
    .filter(Boolean);
  return [...new Set(names)];
}

function containsName(tokens: string[], name: string) {
  return (" " + tokens.join(" ") + " ").includes(" " + name + " ");
}

function facets(question: string): string[][] {
  return question
    .split(/\b(?:but|while|whereas|versus|vs\.?)\b|[,;]/i)
    .map(words)
    .map((terms) => terms.filter((term) => term !== "also"))
    .filter((terms) => terms.length > 0);
}

/** Build an evidence-linked partial answer; never add factual text beyond source quotations. */
export function asksAboutResponsibilityOverlap(question: string): boolean {
  return (
    /\boverlap\b/iu.test(question) ||
    (/\bintersect\b/iu.test(question) &&
      /\b(?:duties|responsibilities|roles)\b/iu.test(question))
  );
}

function synthesizeSingleGroundedAnswer(
  question: string,
  evidence: MemoryEvidence[],
  relationships: MemoryConnection[] = [],
) {
  const relationQuestion =
    asksAboutResponsibilityOverlap(question) ||
    /\b(?:relate|related|relationship|connect|connected|connection|compare|comparison)\b/i.test(
      question,
    );
  if (relationQuestion) {
    const selected = new Map(
      evidence.map((item, index) => [item.id, { item, index }]),
    );
    const names = requestedProjects(question);
    const connected = new Map<string, Set<string>>();
    const lines = [];
    const used = new Set<string>();
    for (const edge of relationships) {
      if (
        edge.grounded !== true ||
        edge.status === "rejected" ||
        (asksAboutResponsibilityOverlap(question) &&
          ![
            "complementary_responsibilities",
            "shared_project",
            "shared_entity",
          ].includes(edge.type)) ||
        lines.length >= 8
      )
        continue;
      const endpoints = [
        selected.get(edge.fromMemoryId),
        selected.get(edge.toMemoryId),
      ];
      if (
        endpoints.some(
          (endpoint) =>
            !endpoint || endpoint.item.temporalState === "superseded",
        )
      )
        continue;
      const [from, to] = endpoints as [
        NonNullable<(typeof endpoints)[number]>,
        NonNullable<(typeof endpoints)[number]>,
      ];
      if (from.item.captureId === to.item.captureId) continue;
      if (
        !endpoints.every((endpoint) =>
          edge.evidence.some(
            (source) =>
              endpoint &&
              source.memoryId === endpoint.item.id &&
              source.captureId === endpoint.item.captureId &&
              source.quote === endpoint.item.quote &&
              source.spanStart === endpoint.item.spanStart &&
              source.spanEnd === endpoint.item.spanEnd &&
              (source.noteVersion ?? 0) === (endpoint.item.noteVersion ?? 0),
          ),
        )
      )
        continue;
      for (const [a, b] of [
        [from.item.id, to.item.id],
        [to.item.id, from.item.id],
      ] as const) {
        const links = connected.get(a) ?? new Set<string>();
        links.add(b);
        connected.set(a, links);
      }
      const review =
        edge.status === "accepted" ? "owner confirmed" : "suggested";
      const basis =
        edge.provenance === "explicit"
          ? "stated in the notes"
          : "inferred from source passages";
      for (const { item, index } of [from, to]) {
        const key = `${edge.type}:${item.id}`;
        if (used.has(key)) continue;
        used.add(key);
        lines.push({
          text: `Relationship evidence (${edge.type.replaceAll("_", " ")}, ${review}, ${basis}, ${item.temporalState}): “${item.quote}” [${index + 1}]`,
          citations: [index + 1],
          supported: true,
        });
      }
    }
    // A pair alone cannot answer a question about three projects. Check that
    // one connected component represents each explicitly requested identity.
    const identity = (item: MemoryEvidence, name: string) => {
      const quoteWords = words(item.quote);
      return (
        containsName(quoteWords, name) &&
        (containsName(words(item.subject), name) ||
          (quoteWords.join(" ") + " ").startsWith(name + " "))
      );
    };
    const remaining = new Set(connected.keys());
    let complete = false;
    while (remaining.size > 0) {
      const component = new Set<string>();
      const pending = [remaining.values().next().value!];
      while (pending.length > 0) {
        const current = pending.pop()!;
        if (!remaining.delete(current)) continue;
        component.add(current);
        pending.push(...(connected.get(current) ?? []));
      }
      if (
        names.length >= 2 &&
        component.size >= names.length &&
        names.every((name) =>
          [...component].some((id) => identity(selected.get(id)!.item, name)),
        )
      )
        complete = true;
    }
    const cited = new Set(lines.flatMap((part) => part.citations));
    if (!complete) {
      for (const [index, source] of evidence.slice(0, 5).entries()) {
        if (cited.has(index + 1)) continue;
        lines.push({
          text: `Source passage (${source.temporalState}): “${source.quote}” [${index + 1}]`,
          citations: [index + 1],
          supported: true,
        });
      }
      const text = asksAboutResponsibilityOverlap(question)
        ? "The available passages do not establish where the requested responsibilities overlap."
        : connected.size
          ? "The notes support some connections. They do not establish a connection covering every requested project."
          : "The available passages do not establish how these sources relate. I cannot infer a relationship from names alone.";
      lines.push({ text, citations: [], supported: false });
    }
    return {
      answer: lines.map((part) => part.text).join("\n"),
      facets: lines,
      partial: !complete,
    };
  }
  const entities = new Set(
    evidence.flatMap((item) =>
      [item.subject, ...item.entities]
        .map((entity) => words(entity).join(" "))
        .filter(Boolean),
    ),
  );
  const comparison = /\b(?:versus|vs)\b/iu.test(question);
  const parts = facets(question).map((facet) => {
    // Each requested entity and the fact must occur together. Matching the
    // predicate on a different project is not support for this facet.
    const names = [...entities].filter((name) => containsName(facet, name));
    const entityTerms = new Set(names.flatMap((name) => name.split(" ")));
    const content = [
      ...new Set(facet.filter((term) => !entityTerms.has(term)).map(stem)),
    ];
    const candidates = evidence
      .map((source, index) => {
        let score = 0;
        for (const clause of source.quote.split(
          /[.!?;\n]+|\b(?:but|while|whereas)\b/iu,
        )) {
          const tokens = words(clause);
          // A missing project may not occur in any extracted entity list.
          // For explicit comparisons, require the entire normalized scope
          // of each side in its own clause, even without entity metadata.
          if (comparison && !facet.every((word) => tokens.includes(word)))
            continue;
          if (!names.every((name) => containsName(tokens, name))) continue;
          const terms = new Set(tokens.map(stem));
          const hits = content.filter((term) => terms.has(term)).length;
          if (content.length && hits / content.length < 0.35) continue;
          score = Math.max(score, hits + names.length);
        }
        return { source, index, score };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const selected = candidates[0];
    if (!selected)
      return {
        text: "The available notes do not establish this part of the question.",
        citations: [],
        supported: false,
      };
    const label =
      selected.source.reviewState === "accepted"
        ? "Owner-reviewed interpretation"
        : "Extracted source evidence";
    const time =
      selected.source.temporalState === "current"
        ? "current"
        : `${selected.source.temporalState} source`;
    const type =
      selected.source.attribution === "owner"
        ? "owner-attributed"
        : "attribution uncertain";
    return {
      text: `${label}, ${time}, ${type}: “${selected.source.quote}” [${selected.index + 1}]`,
      citations: [selected.index + 1],
      supported: true,
    };
  });
  return {
    answer: parts.map((part) => part.text).join("\n"),
    facets: parts,
    partial: parts.some((part) => !part.supported),
  };
}

const newRequest =
  /\?+|;|,?\s+\b(?:and|but)\s+(?=(?:what|which|who|when|where|why|how|does|do|did|is|are|can|could)\b)/iu;

/** Split explicit requests without splitting lists of named entities or a
 * comparison connected by "versus". */
export function splitGroundedRequests(question: string) {
  return question
    .split(newRequest)
    .map((request) => request.trim())
    .filter(Boolean);
}

/**
 * Resolve independently asked questions independently. In particular, a
 * relationship answer must not hide a factual clause in a mixed request.
 */
export function synthesizeGroundedAnswer(
  question: string,
  evidence: MemoryEvidence[],
  relationships: MemoryConnection[] = [],
) {
  const requests = splitGroundedRequests(question);
  const results = requests.map((request) =>
    synthesizeSingleGroundedAnswer(request, evidence, relationships),
  );
  const parts = results.flatMap((result) => result.facets);
  return {
    answer: results.map((result) => result.answer).join("\n"),
    facets: parts,
    partial: results.some((result) => result.partial),
  };
}
