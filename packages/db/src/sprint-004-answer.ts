/**
 * Sprint 004 bounded oracle. It treats the source span as the authority and
 * uses extraction fields only to nominate clauses; every emitted assertion
 * must still be witnessed by an exact source clause.
 */
import type { MemoryEvidence, MemoryConnection } from "@monolith/contracts";

export interface Sprint004Facet {
  text: string;
  citations: string[];
  supported: boolean;
}
export interface Sprint004Answer {
  answer: string;
  facets: Sprint004Facet[];
  partial: boolean;
}

const stop = new Set("a an and are as at be by do does for from how i in is it of on or the to was were what when where which who why with current latest historical earlier previous before after value amount called named did owner responsible responsibility project about tell me please".split(" "));
const tokens = (s: string) => (s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((x) => x.length > 1 && !stop.has(x));
const norm = (s: string) => tokens(s).join(" ");
const stem = (w: string) => w.replace(/(?:ed|ing|s)$/u, "");
const has = (text: string, phrase: string) => Boolean(norm(phrase) && ` ${norm(text)} `.includes(` ${norm(phrase)} `));
const splitRequests = (q: string) => q.split(/[?;]+|,?\s+and\s+(?=(?:what|which|who|when|where|how|does|did|is|are)\b)/iu).map((s) => s.trim()).filter(Boolean);

function clauses(p: MemoryEvidence) {
  return p.quote.split(/(?<=[.!?])\s+|[;\n]+/u).map((text) => text.trim()).filter(Boolean).map((text) => ({ text, words: norm(text) }));
}

function candidates(question: string, evidence: MemoryEvidence[]) {
  const q = tokens(question);
  return evidence.flatMap((p) => clauses(p).flatMap((c) => {
    // The question has to overlap the clause itself. Whole-passage metadata
    // cannot lend support to a neighboring assertion.
    const overlap = q.filter((w) => c.words.split(" ").includes(w)).length;
    const subject = p.subject && has(c.text, p.subject);
    const predicateTerms = tokens(p.predicate);
    const clauseTerms = c.words.split(" ");
    const predicate = predicateTerms.some((w) => clauseTerms.some((x) => stem(x) === stem(w)));
    const identityTerms = tokens([p.subject, ...p.entities].join(" "));
    const claimOverlap = q.filter((w) => !identityTerms.includes(w) && clauseTerms.some((x) => stem(x) === stem(w))).length;
    // A source clause can repair a bad subject/entity extraction. Require
    // claim-level lexical support in the clause itself; metadata is optional.
    if (overlap === 0 || (claimOverlap === 0 && !predicateTerms.some((w) => q.some((x) => stem(x) === stem(w))))) return [];
    return [{ p, clause: c.text, score: overlap + (subject ? 2 : 0) + (predicate ? 2 : 0) }];
  })).sort((a, b) => b.score - a.score || a.p.captureId.localeCompare(b.p.captureId));
}

function answerRequest(question: string, evidence: MemoryEvidence[], relationships: MemoryConnection[]): Sprint004Facet[] {
  const askedHistory = /\b(?:historical|previous|earlier|before|used to|was)\b/iu.test(question);
  const askedCurrent = /\b(?:current|currently|latest|now)\b/iu.test(question);
  const ranked = candidates(question, evidence).filter(({ p }) => p.reviewState !== "rejected");
  const temporal = ranked.filter(({ p }) => askedHistory ? p.temporalState === "historical" || p.temporalState === "superseded" : askedCurrent ? p.temporalState === "current" : p.temporalState !== "uncertain" && p.temporalState !== "superseded");

  if (relationships.length) {
    const names = evidence.flatMap((p) => [p.subject, ...p.entities]).filter((x) => has(question, x));
    const distinctNames = [...new Set(names)];
    if (distinctNames.length >= 2) {
      const rel = relationships.filter((r) => {
        if (r.grounded !== true || r.status === "rejected") return false;
        const sourceIds = r.evidence.map((e) => e.memoryId);
        return distinctNames.every((name) => evidence.some((p) => sourceIds.includes(p.id) && r.evidence.some((e) => e.memoryId === p.id && e.captureId === p.captureId && has(e.quote, name) && has(p.quote, e.quote)) && has(p.quote, name)));
      });
      if (rel.length) {
        const linked = evidence.filter((p) => rel.some((r) => r.evidence.some((e) => e.memoryId === p.id)) && distinctNames.some((name) => has(p.quote, name)));
        if (distinctNames.every((name) => linked.some((p) => has(p.quote, name)))) return linked.map((p) => ({ text: `Source evidence: “${p.quote}” [${p.id}]`, citations: [p.id], supported: true }));
      }
    }
  }

  const chosen = temporal.slice(0, 3);
  if (!chosen.length) return [{ text: "The available source passages do not establish this.", citations: [], supported: false }];
  return chosen.map(({ p, clause }) => ({
    text: `${p.temporalState === "current" ? "Current" : p.temporalState === "historical" || p.temporalState === "superseded" ? "Historical" : "Uncertain-time"} source evidence: “${clause}” [${p.id}]`,
    citations: [p.id], supported: true,
  }));
}

/** Answer each explicit request independently and retain partial abstention. */
export function synthesizeSprint004Answer(question: string, evidence: MemoryEvidence[], relationships: MemoryConnection[] = []): Sprint004Answer {
  const facets = splitRequests(question).flatMap((request) => answerRequest(request, evidence, relationships));
  return { answer: facets.map((f) => f.text).join("\n"), facets, partial: facets.some((f) => !f.supported) };
}
