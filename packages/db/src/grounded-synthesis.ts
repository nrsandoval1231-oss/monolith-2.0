import type { MemoryEvidence, MemoryConnection } from "@monolith/contracts";

const ignored = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "do", "does", "for",
  "from", "how", "i", "in", "is", "it", "of", "on", "or", "the", "to",
  "was", "were", "what", "when", "where", "which", "who", "why", "with",
]);
const relationTerms = new Set(["relate", "related", "relationship", "connect", "connected", "connection", "overlap", "compare", "comparison"]);

function words(value: string): string[] {
  return (value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => word.length > 1 && !ignored.has(word));
}

function stem(word: string): string {
  if (word.length > 5 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function facets(question: string): string[][] {
  const clauses = question
    .replace(/[?!.]+$/g, "")
    .split(/\b(?:but|while|whereas|versus|vs\.?)\b|[,;]/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const separate = clauses.length > 1 ? clauses : [question];
  const relationQuestion = relationTerms.has(stem(words(question).at(-1) ?? ""));
  if (relationQuestion && separate.length === 1) {
    const sources = question.match(/\b[A-Z][\p{L}\p{N}_-]{1,}\b/gu) ?? [];
    const focus = [...new Set(sources.map((source) => source.toLowerCase()))];
    if (focus.length > 1) return focus.map((source) => [source]);
  }
  return separate
    .map(words)
    .map((terms) => [...new Set(terms.map(stem))])
    .map((terms) => terms.filter((term) => !["and", "or", "also"].includes(term)))
    .filter((terms) => terms.length > 0);
}

function overlap(terms: string[], evidence: MemoryEvidence): number {
  const text = new Set(words(`${evidence.quote} ${evidence.subject} ${evidence.predicate} ${evidence.value}`).map(stem));
  return terms.reduce((score, term) => score + Number(text.has(term)), 0);
}

/** Build an evidence-linked partial answer; never add factual text beyond source quotations. */
export function synthesizeGroundedAnswer(question: string, evidence: MemoryEvidence[], relationships: MemoryConnection[] = []) {
  const relationQuestion = /\b(?:relate|related|relationship|connect|connected|connection|overlap|compare|comparison)\b/i.test(question);
  if (relationQuestion) {
    const selectedIds = new Set(evidence.map((item) => item.id));
    const grounded = relationships.filter((edge) =>
      edge.grounded === true &&
      edge.status !== "rejected" &&
      selectedIds.has(edge.fromMemoryId) &&
      selectedIds.has(edge.toMemoryId) &&
      edge.evidence.length >= 2 &&
      edge.evidence.every((item) => selectedIds.has(item.memoryId)),
    );
    if (grounded.length) {
      const lines = grounded.slice(0, 4).flatMap((edge) => edge.evidence.map((quote) => {
        const index = evidence.findIndex((item) => item.id === quote.memoryId);
        return index < 0 ? null : {
          text: `Relationship evidence (${edge.type.replaceAll("_", " ")}): “${quote.quote}” [${index + 1}]`,
          citations: [index + 1],
          supported: true,
        };
      })).filter((part): part is { text: string; citations: number[]; supported: true } => part !== null);
      const unique = [...new Map(lines.map((part) => [part.citations[0], part])).values()];
      if (unique.length >= 2)
        return { answer: unique.map((part) => part.text).join("\n"), facets: unique, partial: false };
    }
    const excerpts = evidence.slice(0, 3).map((source) => {
      const index = evidence.indexOf(source) + 1;
      return { text: `Source passage: “${source.quote}” [${index}]`, citations: [index], supported: true };
    });
    const unknown = "The available passages do not establish how these sources relate. I cannot infer a relationship from names alone.";
    return {
      answer: [...excerpts.map((part) => part.text), unknown].join("\n"),
      facets: [...excerpts, { text: unknown, citations: [], supported: false }],
      partial: true,
    };
  }
  const parts = facets(question).map((facet) => {
    const candidates = evidence
      .map((source, index) => ({ source, index, score: overlap(facet, source) }))
      .filter((candidate) => candidate.score > 0 && candidate.score / facet.length >= 0.35)
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const selected = candidates[0];
    if (!selected) return { text: "The available notes do not establish this part of the question.", citations: [], supported: false };
    const label = selected.source.reviewState === "accepted" ? "Owner-reviewed interpretation" : "Extracted source evidence";
    const time = selected.source.temporalState === "current" ? "current" : `${selected.source.temporalState} source`;
    const type = selected.source.attribution === "owner" ? "owner-attributed" : "attribution uncertain";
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
