// Only accepts already eligible sources from a single request. No database or model clients.
export type Note = { id: number; day: string; text: string };
export type Citation = {
  id: number;
  start: number;
  end: number;
  quote: string;
};
export type Reading = { answer: string | null; citations: Citation[] };
export type Mode = "extract" | "structured" | "learned" | "hybrid";
const abstain = (): Reading => ({ answer: null, citations: [] });
const cues = {
  person:
    /\b(?:who|lead|manager|organizer|leads|runs|oversees|coordinates|coordinator|headed|manages|managed|organized|responsible|organizes)\b/i,
  home: /\b(?:based|base|lives|live|resides|resident|home|hometown)\b/i,
  venue:
    /\b(?:venue|location|where|place|held|moved to|meets|meeting at|gather at|take place|hosted|booked)\b/i,
  money: /[$€£]|\b(?:price|budget|cost|fee|spend|paid|charge)\b/i,
  time: /\b(?:time|starts?|begin|begins|scheduled|at \d+:\d+)\b/i,
};
type Kind = keyof typeof cues;
const kinds = Object.keys(cues) as Kind[];
const clean = (s: string) => s.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
const words = (s: string) =>
  clean(s).filter(
    (w) =>
      !/^(a|the|an|what|where|who|when|is|was|in|at|for|does|of|my|our|me|to|how|did|it|s|are|i|on|and|now|please|you|about|can|tell|which|original|first|initial|latest|current|much)$/.test(
        w,
      ),
  );
const proper = (s: string) =>
  [...s.matchAll(/\b[A-Z][a-z]{2,}\b/g)]
    .map((m) => m[0])
    .filter(
      (w) =>
        words(w).length &&
        !kinds.some((k) => cues[k].test(w)) &&
        !/^(Update|Note|Today|Reminder|Final|User|Chat|Assistant|From|After|Before|Here|By|For|Still|Our|This|Old|Regarding|Revised|Previously|According|Next|As|Could|Give|Currently|Originally|Earlier|Most|Recent|Under|Confirmed|Just|Details|Project|Latest|Please|Find|Looking|Last|Now|Back|Quick|That|Actual|It|Plan|Information)$/.test(
          w,
        ),
    );
type Fact = {
  kind: Kind;
  value: string;
  text: string;
  citation: Citation;
  day: string;
  names: string[];
  unsafe: boolean;
};
function facts(notes: Note[]): Fact[] {
  const out: Fact[] = [];
  for (const { id, day, text } of notes) {
    let assistant = false;
    for (const match of text.matchAll(
      /(?:[^\n.!?]|\.(?=\d))+(?:[.!?]+|$|(?=\n))/gm,
    )) {
      const quote = match[0].trim();
      if (!quote) continue;
      if (/^(You|User|ChatGPT|Assistant):/i.test(quote))
        assistant = /^(Assistant|ChatGPT):/i.test(quote);
      const start = match.index! + match[0].indexOf(quote);
      const citation = { id, start, end: start + quote.length, quote };
      const unsafe =
        assistant ||
        /\?|\b(?:maybe|might|not|never|tentative|consider|suggest|proposed|rumor|unconfirmed|possible|possibly|could|unsure|cancelled|if)\b/i.test(
          quote,
        );
      const names = proper(quote);
      for (const kind of kinds) {
        const m = cues[kind].exec(quote);
        if (!m) continue;
        let value: string | undefined;
        if (kind === "money")
          value = quote.match(/[$£€]\s?\d+(?:,\d{3})*(?:\.\d+)?(?![\w,])/)?.[0];
        else if (kind === "time")
          value = quote.match(/\b\d{1,2}:\d{2}(?:\s?[ap]m)?\b/i)?.[0];
        else if (names.length === 2)
          value =
            kind === "person" &&
            /\b(?:leads|runs|oversees|coordinates|manages|organizes)\b/i.test(
              quote,
            )
              ? names[0]
              : names.at(-1);
        if (value)
          out.push({
            kind,
            value,
            text: quote,
            citation,
            day,
            names: names.filter((n) => n !== value),
            unsafe,
          });
      }
    }
  }
  return out;
}
type Path = { result: Reading; x: number[]; valid: boolean; lexical: number };
export function candidates(question: string, notes: Note[]): Path[] {
  const pool = facts(notes);
  const entities = proper(question);
  const q = words(question);
  const first =
    /\b(?:original|originally|first|earliest|initial|initially)\b/i.test(
      question,
    );
  const target = cues.home.test(question)
    ? "home"
    : kinds.find((k) => cues[k].test(question));
  const hop = target === "home" && cues.person.test(question);
  const dates = [...new Set(pool.map((f) => f.day))].sort();
  const paths: Path[] = [];
  for (const leaf of pool) {
    const links =
      hop && leaf.kind === "home"
        ? pool.filter(
            (b) => b.kind === "person" && leaf.names.includes(b.value),
          )
        : [];
    for (const link of [undefined, ...links]) {
      const root = link ?? leaf;
      const text = words(root.text + " " + leaf.text);
      const overlap =
        q.filter((w) => text.includes(w)).length / Math.max(1, q.length);
      const anchors =
        entities.filter((n) => root.names.includes(n)).length /
        Math.max(1, entities.length);
      const direct = leaf.kind === target;
      const safe = !leaf.unsafe && !link?.unsafe;
      const connected = Boolean(link) === hop;
      const recency = (f: Fact) =>
        dates.indexOf(f.day) / Math.max(1, dates.length - 1);
      const age = first ? 1 - recency(root) : recency(root);
      // A superseded manager whose address is known cannot stand in for
      // the active manager if the latter has no address on file.
      const outdated =
        link &&
        pool.some(
          (other) =>
            other.kind === "person" &&
            !other.unsafe &&
            entities.every((n) => other.names.includes(n)) &&
            ((first ? other.day < link.day : other.day > link.day) ||
              (other.day === link.day && other.value !== link.value)),
        );
      const compatible = anchors === 1 && direct && connected && !outdated;
      const result = {
        answer: leaf.value,
        citations: link ? [link.citation, leaf.citation] : [leaf.citation],
      };
      paths.push({
        result,
        lexical: overlap + (direct ? 0.2 : 0),
        valid: safe && compatible,
        x: [
          1,
          overlap,
          anchors,
          +direct,
          +safe,
          +connected,
          age,
          recency(leaf),
          +compatible,
          Number(compatible && safe),
          Number(first),
        ],
      });
    }
  }
  return paths;
}
export function score(x: number[], weights: number[]) {
  if (x.length !== weights.length || !weights.every(Number.isFinite))
    throw Error("Invalid coefficients");
  return x.reduce((s, v, i) => s + v * weights[i], 0);
}
export function answer(
  question: string,
  notes: Note[],
  mode: Mode = "structured",
  weights: number[] = [],
): Reading {
  if (new Set(notes.map((n) => n.id)).size !== notes.length)
    throw Error("Ambiguous source");
  const paths = candidates(question, notes);
  if (mode === "extract")
    return (
      paths
        .filter((p) => p.result.citations.length === 1 && p.lexical > 0.2)
        .sort((a, b) => b.lexical - a.lexical)[0]?.result ?? abstain()
    );
  const ranked = paths
    .filter((p) => mode === "learned" || p.valid)
    .map((p) => ({
      p,
      rank:
        mode === "structured"
          ? p.x[6] * (notes.length + 1) + p.x[7]
          : score(p.x, weights),
    }))
    .sort((a, b) => b.rank - a.rank);
  const best = ranked[0];
  if (
    !best ||
    (mode === "learned" && best.rank < 0) ||
    ranked.some(
      (r) => r.rank === best.rank && r.p.result.answer !== best.p.result.answer,
    )
  )
    return abstain();
  return best.p.result;
}
