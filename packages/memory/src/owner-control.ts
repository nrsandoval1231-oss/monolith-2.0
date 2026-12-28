/** What the owner's corrections and rejections rule out, whatever the cited sentences say. */
import { everyday } from "./everyday";
import { contentWords, MONTHS, WEEKDAYS, type Line } from "./text";
import { atoms, bareWord, isMoney, normalise, type Atom } from "./values";

/** A sentence of a passage with what it writes. */
export interface Read {
  line: Line;
  text: string;
  atoms: Atom[];
  /** A correction took a day out of it, so what the calendar resolved for it no longer holds. */
  undated?: boolean;
}

/** The figures, days, months and identifiers a text states. */
export function hardFacts(text: string) {
  return new Set(
    atoms(normalise(text.replace(/ \((?:owner|marked)[^)]*\)$/u, ""))).flatMap(
      (a) =>
        a.kind === "word"
          ? /^\p{Lu}/u.test(a.text) && !a.opens
            ? [bareWord(a.text)]
            : []
          : [a.text.toLowerCase()],
    ),
  );
}

/** What a correction sets aside: "not 11", "instead of Tuesday", "no longer 40", "was 11, now 2". */
export const setAside =
  /\b(?:not|instead of|rather than|no longer(?: (?:at|on|in|with|the))?)\s+[^,.;()]+|\bwas\s+[^,.;()]+(?=[,;]?\s*(?:but\s+)?(?:it(?: is|'s) )?now\b)/giu;

const oldValue =
  /\b(?:up from|down from|changed from|previously|formerly|originally|used to be|replacing)\s+(?:(?:the|a|an|at|on)\s+)?(?:[$€£¥]\s?)?§?$/iu;

/**
 * Most of the claim is something the owner rejected in a note it cites. A claim with another figure or day
 * in the place of the rejected one says something else.
 */
export function restates(
  claim: string,
  cited: Line[],
  rejected: Array<{ note: number; text: string }>,
) {
  const words = [...contentWords(claim)];
  const stated = hardFacts(claim);
  return rejected.some(({ note, text }) => {
    if (!cited.some((line) => line.note === note)) return false;
    const theirs = contentWords(text);
    const facts = hardFacts(text);
    const replaced =
      [...stated].some((v) => !facts.has(v)) &&
      [...facts].some((v) => !stated.has(v));
    return (
      !replaced && words.filter((w) => theirs.has(w)).length * 2 > words.length
    );
  });
}

/** What kind of value an atom is, and which, to see a correction replace one with another. */
function kindOf(atom: Atom): [kind: string, value: string] | null {
  if (atom.kind === "number")
    return [
      `n${isMoney(atom.unit) ? "$" : (atom.unit ?? "")}`,
      `${atom.value}`,
    ];
  if (atom.kind === "date") return ["date", `${atom.month}-${atom.day}`];
  if (atom.kind === "time") return ["time", `${atom.minutes}`];
  if (atom.kind === "weekday") return ["day", `${atom.day}`];
  if (atom.kind === "code") return ["code", atom.parts.join(" ")];
  if (atom.kind !== "word" || !/^\p{Lu}/u.test(atom.text)) return null;
  const word = bareWord(atom.text);
  return everyday.has(word) && !/^\p{Lu}$/u.test(atom.text)
    ? null
    : ["name", word];
}

interface Clause {
  read: Read;
  atoms: Atom[];
  /** The words that say what it is about, its values left out. */
  subject: Set<string>;
}

function clausesOf(read: Read): Clause[] {
  const breaks = [
    ...read.text.matchAll(/[.;!?]\s|,\s|\s(?=(?:and|but)\s)/gu),
  ].map((m) => m.index);
  return [...breaks, read.text.length].map((end, i) => {
    const from = i ? breaks[i - 1]! : 0;
    const own = read.atoms.filter((a) => a.at >= from && a.at < end);
    const values = new Set(
      own.flatMap((a) => (kindOf(a) ? [...contentWords(a.text)] : [])),
    );
    const words = [...contentWords(read.text.slice(from, end))];
    return {
      read,
      atoms: own,
      subject: new Set(words.filter((w) => !values.has(w))),
    };
  });
}

/** Sentences without these atoms, blanked in the text too so that no other reader finds them. */
const without = (read: Read, gone: Set<Atom>): Read => ({
  line: read.line,
  undated: read.atoms.some(
    (a) => gone.has(a) && (a.kind === "date" || a.kind === "weekday"),
  ),
  atoms: read.atoms.filter((a) => !gone.has(a)),
  text: read.atoms
    .filter((a) => gone.has(a))
    .reduce(
      (text, a) =>
        text.slice(0, a.at) +
        " ".repeat(a.text.length) +
        text.slice(a.at + a.text.length),
      read.text,
    ),
});

/**
 * One note's sentences as they stand after its owner's corrections. A correction replaces a value only in
 * the clause that shares its subject (or, sharing none, the note's only value of that kind). A value the
 * correction names to set aside ("2 pm, not 11") is gone.
 */
export function current(note: Read[]): Read[] {
  const corrections = note.filter((r) => r.line.label === "owner correction");
  if (!corrections.length) return note;
  const originals = note.filter((r) => r.line.label !== "owner correction");
  const clauses = originals.flatMap(clausesOf);
  const gone = new Set<Atom>();
  const given = corrections.flatMap(clausesOf);
  // Named to set aside, or given as the old value: "up from $900".
  const aside = ({ read: { text } }: Clause, atom: Atom) =>
    oldValue.test(text.slice(0, atom.at)) ||
    [...text.matchAll(setAside)].some(
      (m) => atom.at >= m.index && atom.at < m.index + m[0].length,
    );
  const stands = new Set<string>();
  const kinds = new Set<string>();
  for (const clause of given)
    for (const atom of clause.atoms) {
      const kind = kindOf(atom);
      if (kind && !aside(clause, atom)) {
        stands.add(kind.join());
        kinds.add(kind[0]);
      }
    }
  const replaced = (atom: Atom) => {
    const kind = kindOf(atom);
    return !!kind && kinds.has(kind[0]) && !stands.has(kind.join());
  };
  for (const clause of given) {
    const shared = clauses.map(
      (c) => [...clause.subject].filter((w) => c.subject.has(w)).length,
    );
    const best = Math.max(0, ...shared);
    for (const atom of clause.atoms) {
      const kind = kindOf(atom);
      if (!kind) continue;
      // Set aside only where another value of its kind takes its place.
      if (aside(clause, atom)) {
        if (!replaced(atom)) continue;
        gone.add(atom);
        for (const c of clauses)
          c.atoms
            .filter((a) => kindOf(a)?.join() === kind.join())
            .forEach((a) => gone.add(a));
        continue;
      }
      const same = (of: Clause[]) =>
        of.flatMap((c) => c.atoms.filter((a) => kindOf(a)?.[0] === kind[0]));
      const targets = best
        ? same(clauses.filter((_, i) => shared[i] === best))
        : same(clauses).length === 1
          ? same(clauses)
          : [];
      targets.filter(replaced).forEach((a) => gone.add(a));
    }
  }
  return note.map((read) => without(read, gone));
}

/** Words right before or after a value that present it as the old one. */
export const pastBefore =
  /(?:\b(?:was|were|previously|formerly|originally|initially|earlier|used to be|up from|down from|from|changed from|replaced|replacing|instead of|rather than|not|old|previous|former|original))\s+(?:(?:the|a|an|at|on|of)\s+)?(?:[$€£¥]\s?)?§?$/iu;
export const pastAfter = new RegExp(
  String.raw`^\s*(?:\(old\)|(?:before|until|till)\s+(?:§?\d|(?:${[...MONTHS, ...WEEKDAYS].join("|")})\b|then\b|that\b|the (?:change|correction|update)\b))`,
  "iu",
);

const denies = /\b(?:not|no|never)\b|n['’]t\b/iu;

/**
 * Does a correction deny what the claim says: every telling word and fact of the denial is in the claim,
 * and only one of the two has a "not"? "Not $900, $950" replaces rather than denies.
 */
export function negated(claim: string, { text }: Line) {
  const own = text.replace(/^\s*(?:correction\s*:|actually,|no,)\s*/iu, "");
  if (/[,;(]\s*not\b/iu.test(own) || denies.test(claim) === denies.test(own))
    return false;
  const within = (part: Set<string>, whole: Set<string>) =>
    [...part].every((item) => whole.has(item));
  const words = contentWords(own);
  const facts = hardFacts(own);
  return (
    words.size + facts.size > 0 &&
    within(words, contentWords(claim)) &&
    within(facts, hardFacts(claim))
  );
}

/** Does the claim say only what the correction says: every figure, name, letter and telling word of it? */
export function agrees(claim: string, corrections: Line[]) {
  const text = corrections
    .map((line) => line.text.replace(/ \([^()]*\)$/u, ""))
    .join(" ");
  const theirs = contentWords(text);
  const facts = hardFacts(text);
  const said = new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu));
  const names = new Set(
    (claim.match(/(?<![\p{L}\p{N}-])\p{Lu}\p{Ll}+/gu) ?? [])
      .map((w) => w.toLowerCase())
      .filter((w) => !everyday.has(w)),
  );
  return (
    denies.test(claim) === denies.test(text) &&
    [...hardFacts(claim)].every((v) => facts.has(v)) &&
    [...names].every((name) => said.has(name)) &&
    [...contentWords(claim)].every((w) => theirs.has(w) || names.has(w)) &&
    // "type A" and "type O" differ by a letter.
    [...claim.matchAll(/(?<=\s)\p{Lu}(?![\p{L}\p{N}'])/gu)].every(([letter]) =>
      said.has(letter.toLowerCase()),
    )
  );
}
