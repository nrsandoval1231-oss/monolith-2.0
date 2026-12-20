import type { MemoryEvidence } from "@monolith/contracts";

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
export function synthesizeGroundedAnswer(question: string, evidence: MemoryEvidence[]) {
  const relationQuestion = /\b(?:relate|related|relationship|connect|connected|connection|overlap|compare|comparison)\b/i.test(question);
  const names = [...new Set((question.match(/\b[A-Z][\p{L}\p{N}_-]{1,}\b/gu) ?? []).filter((name) => !/^(How|What|Where|Which|Who|Why)$/i.test(name)).map((name) => name.toLowerCase()))];
  if (relationQuestion && names.length > 1) {
    const connected = evidence.findIndex((source) => {
      const quote = source.quote.toLowerCase();
      return names.every((name) => quote.includes(name));
    });
    if (connected < 0) {
      const text = "The retrieved passages do not establish a relationship between all of the requested projects.";
      return { answer: text, facets: [{ text, citations: [], supported: false }], partial: true };
    }
    const source = evidence[connected]!;
    const text = `${source.reviewState === "accepted" ? "Owner-confirmed evidence" : "Source evidence"}: “${source.quote}” [${connected + 1}]`;
    return { answer: text, facets: [{ text, citations: [connected + 1], supported: true }], partial: false };
  }
  const parts = facets(question).map((facet) => {
    const candidates = evidence
      .map((source, index) => ({ source, index, score: overlap(facet, source) }))
      .filter((candidate) => candidate.score > 0 && candidate.score / facet.length >= 0.35)
      .sort((a, b) => b.score - a.score || a.index - b.index);
    const selected = candidates[0];
    if (!selected) return { text: "The available notes do not establish this part of the question.", citations: [], supported: false };
    const label = selected.source.reviewState === "accepted" ? "Owner-confirmed evidence" : "Source evidence";
    const type = selected.source.attribution === "owner" ? "explicit statement" : "statement with uncertain attribution";
    return {
      text: `${label} (${type}): “${selected.source.quote}” [${selected.index + 1}]`,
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
