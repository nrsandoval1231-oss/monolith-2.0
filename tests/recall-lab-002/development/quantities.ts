import { proposals, type Line } from "./span";
import type { Reading } from "./reader";

// Keep the untouched source span. Identifiers and dates are separate from the
// measured quantity. Suppress an ambiguous value instead of selecting by rank.
export function quantities(question: string, notes: Line[]): Reading {
  const unknown: Reading = { answer: null, citations: [] };
  if (!/\b(?:how many|quantity|count|number)\b/iu.test(question))
    return unknown;
  const ids = question.match(/\b[\p{L}]+[-_]\d+\p{L}*\b/gu) ?? [];
  if (ids.length !== 1) return unknown;
  const entity = ids[0]!;
  const terms = new Set(question.toLowerCase().match(/[\p{L}]{3,}/gu));
  const byId = new Map(notes.map((note) => [note.id, note]));
  if (byId.size !== notes.length) return unknown;
  const options = proposals(question, notes).flatMap((p) => {
    const citation = p.result.citations[0]!;
    const note = byId.get(citation.id)!;
    const references = note.text.match(/\b[\p{L}]+[-_]\d+\p{L}*\b/gu) ?? [];
    if (!p.eligible || references.length !== 1 || references[0] !== entity)
      return [];
    const content = note.text.replace(entity, "");
    const values = [...content.matchAll(/(?<![\p{L}\d])\d+(?![\p{L}\d])/gu)];
    if (
      values.length !== 1 ||
      /[-+.$€£%]\d|\d[.,]\d|\d\s*(?:%|am\b|pm\b)/iu.test(content)
    )
      return [];
    const amount = values[0]!;
    const noun = content
      .slice(amount.index! + amount[0].length)
      .trim()
      .match(/^\p{L}+/u)?.[0];
    const prefix = content.slice(0, amount.index!).trim();
    const relation =
      /\b(?:counted|recorded|had|has|have|confirmed|ordered|recommend|suggest ordering|came to|actually has|count is|total is|tally was|tally is|added|received|delivered)\s*$/iu;
    if (!relation.test(prefix)) return [];
    if (
      /\b(?:cost|price|discount|charge|expense|fee|worth|budget|paid|rate|spent|payment)\b/iu.test(
        prefix,
      )
    )
      return [];
    if (
      !note.assistant &&
      /\b(?:recommend|suggest|would like|wanted|prefer|plan|hope)\b/iu.test(
        prefix,
      )
    )
      return [];
    if (noun && !terms.has(noun.toLowerCase())) return [];
    if (!noun) {
      const names = prefix.toLowerCase().match(/[\p{L}]{3,}/gu) ?? [];
      const descriptive = names.filter(
        (word) =>
          !/^(?:you|chatgpt|the|for|has|have|had|actually|count|counted|quantity|confirmed|tally|total|was|came|recorded|and|that|this|with|are|checked|again)$/u.test(
            word,
          ),
      );
      if (!descriptive.some((word) => terms.has(word))) return [];
    }
    return [{ answer: amount[0], citations: [citation], day: note.day }];
  });
  if (!options.length) return unknown;
  const original = /\b(?:original|first|initial|earliest)\b/iu.test(question);
  const latest = /\b(?:latest|current|newest|updated)\b/iu.test(question);
  if (original && latest) return unknown;
  const sorted = options.sort((a, b) => a.day.localeCompare(b.day));
  const day = original ? sorted[0]!.day : sorted.at(-1)!.day;
  const eligible =
    original || latest ? sorted.filter((o) => o.day === day) : sorted;
  if (new Set(eligible.map((o) => o.answer)).size !== 1) return unknown;
  const { answer, citations } = eligible[0]!;
  return { answer, citations };
}
