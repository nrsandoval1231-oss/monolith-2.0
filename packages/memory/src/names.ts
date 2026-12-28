/** Which words of a claim are names, and whether the passage writes them. */
import { ambiguous, everyday, firstNames } from "./everyday";
import type { Sentence } from "./support";
import { common } from "./text";
import { bareWord, type Atom } from "./values";

const occasions = new Set(["christmas", "easter", "thanksgiving", "halloween"]);

type WordAtom = Extract<Atom, { kind: "word" }>;

/** Words around names that are never facts. */
const titles = new Set(
  "a an the i it he she they we you no yes and or but of in on at for to mr mrs ms dr st mt ok tv id ip url am pm".split(
    " ",
  ),
);

export const isEveryday = (part: string, lower: Set<string>) =>
  ["", "s", "es", "d", "ed", "ing", "ly", "ied"].some((suffix) => {
    if (!part.endsWith(suffix)) return false;
    const stem = part.slice(0, part.length - suffix.length);
    // "applied" is "apply" and "splitting" is "split".
    return [
      suffix === "ied" ? `${stem}y` : stem,
      stem.replace(/(.)\1$/u, "$1"),
    ].some((word) => everyday.has(word) || lower.has(word));
  });

/** Whether a capitalised word could be somebody's or something's name rather than an ordinary word. */
export const namesSomething = (word: string) =>
  word
    .split(/[-._/:']/u)
    .some(
      (part) =>
        part.length > 1 && !titles.has(part) && !isEveryday(part, new Set()),
    );

/** What follows an opening word that is used as prose: "Mark the…", "Bill of…". */
const prose = new Set(
  "a an the this that these those your my his her their our it you he she they we i be not all each both any of is was for to in on and total".split(
    " ",
  ),
);
/** What a person or a firm does next, not "is", "has" or a plural noun. */
const acts = (word: string) =>
  /ed$|^(?:said|says|paid|pays|sent|sends|told|tells|came|comes|got|gets|made|took|gave|went|left|met|bought|found|saw|ran|wrote|put|let|sold|kept|held|brought|owes|wants|asks|needs|calls|quoted)$/u.test(
    word,
  );

/** Whether the capitalised word opening a sentence names someone or something. */
function opensAsName(atom: WordAtom, part: string, sentence: Sentence) {
  const next =
    /^\s+(\p{L}+)/u.exec(
      sentence.text.slice(atom.at + atom.text.length),
    )?.[1] ?? "";
  const capital = /^\p{Lu}/u.test(next) && next !== "I";
  if (ambiguous.has(part))
    return !(prose.has(next) || (/^(?:will|may)$/u.test(part) && capital));
  // "Verizon is…", "Patel handles…": put where the passage has another name.
  const swapped =
    (/^(?:is|was|has|had)$/u.test(next) ||
      (/^\p{Ll}+[^s]s$/u.test(next) && !part.endsWith("s"))) &&
    sentence.passage.proper.some(
      (name) => !sentence.text.toLowerCase().includes(name),
    );
  return (
    sentence.names.has(part) ||
    sentence.openers.has(part) ||
    firstNames.has(part) ||
    ((capital || acts(next) || swapped) &&
      !isEveryday(part, sentence.lower) &&
      !/(?:ing|tion|ment|ness)$/u.test(part))
  );
}

/** Words that only say what kind of thing a name is: "Eastside Clinic" for a note's "Eastside". */
const kinds = new Set(
  "clinic school street avenue road hotel project farm farms dairy court team building warehouse theatre theater museum site office centre center".split(
    " ",
  ),
);
const written = (word: string) =>
  ({ st: "street", ave: "avenue", rd: "road" })[word] ?? word;

/** A kind right after a name the passage holds, unless the passage calls that name something else. */
function describes(part: string, before: string, { passage }: Sentence) {
  const found = /(\p{Lu}[\p{L}']*)\s+$/u.exec(before)?.[1];
  if (!kinds.has(written(part)) || !found) return false;
  const name = bareWord(found);
  if (!namesSomething(name) || !passage.words.has(name)) return false;
  const after = new RegExp(
    `(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`,
    "giu",
  );
  return [...passage.text.matchAll(after)].every((m) => {
    const next = /^(?:'s)?\s+(\p{Lu}\p{L}*)/u.exec(
      passage.text.slice(m.index + m[0].length),
    )?.[1];
    return !next || written(next.toLowerCase()) === written(part);
  });
}

/** "Summit Roofing" beside the passage's "Apex Roofing": a lower-case "summit" elsewhere is no part of it. */
function renamed(part: string, after: string, { passage }: Sentence) {
  const next = /^\s+(\p{Lu}\p{L}+)/u.exec(after)?.[1];
  if (!next) return false;
  const theirs = [
    ...passage.text.matchAll(
      new RegExp(`(\\p{Lu}\\p{L}*)\\s+${next}(?!\\p{L})`, "gu"),
    ),
  ]
    .map((m) => bareWord(m[1]!))
    .filter((word) => namesSomething(word));
  const capital = new RegExp(`(?<!\\p{L})${part}(?!\\p{L})`, "giu");
  return (
    theirs.length > 0 &&
    !(passage.text.match(capital) ?? []).some((found) => /^\p{Lu}/u.test(found))
  );
}

/** A title made of the passage's own lower-case words: "Head Coach" for "head coach". */
function titled(part: string, before: string, after: string, raw: string) {
  const beside = (word: string | undefined) =>
    word && !common.has(word) && !titles.has(word) ? word : undefined;
  const previous = beside(/(\p{L}+)\s+$/u.exec(before)?.[1]?.toLowerCase());
  const next = beside(/^\s+(\p{L}+)/u.exec(after)?.[1]?.toLowerCase());
  return [previous && `${previous} ${part}`, next && `${part} ${next}`].some(
    (pair) =>
      pair &&
      new RegExp(`(?<![\\p{L}\\p{N}])${pair}(?![\\p{L}\\p{N}])`, "u").test(raw),
  );
}

/**
 * Whether the passage writes a capitalised word of a claim: capitalised, or in lower case when it is not
 * an everyday word ("mark the studs" is no Mark).
 */
function holdsName(atom: WordAtom, part: string, sentence: Sentence) {
  const { words, plain, raw } = sentence.passage;
  // An occasion the question asks about is its topic, not a claim.
  if (occasions.has(part) && sentence.asked.has(part)) return true;
  const before = sentence.text.slice(0, atom.at);
  const after = sentence.text.slice(atom.at + atom.text.length);
  // "the Garcias" are the Garcia family.
  const forms = /\bthe $/iu.test(before)
    ? [part, part.replace(/s$/u, "")]
    : [part];
  if (forms.some((form) => words.has(form))) return true;
  // "Room B" is a label: its noun may be written either way.
  if (/^\s(?:\p{Lu}|\d)(?![\p{L}\p{N}])/u.test(after) && plain.has(part))
    return true;
  if (describes(part, before, sentence) || titled(part, before, after, raw))
    return true;
  if (renamed(part, after, sentence)) return false;
  return [part, `${part}s`, part.replace(/s$/u, "")].some(
    (form) => plain.has(form) && !everyday.has(form),
  );
}

/** The names a word states that the passage does not write. */
export function missingNames(atom: WordAtom, sentence: Sentence) {
  const { text, opens } = atom;
  const capital = /^\p{Lu}/u.test(text);
  const { raw, capitals, words, plain } = sentence.passage;
  // A script without capitals cannot tell a name from a word, so it must be in the passage.
  if (/^\p{Lo}/u.test(text)) return raw.includes(text) ? [] : [text];
  if (/^\p{L}$/u.test(text)) {
    const letter = text.toLowerCase();
    const before = /(\p{L}+)\s$/u.exec(sentence.text.slice(0, atom.at))?.[1];
    // A label's letter in either case: after its own noun, or alone unless it is also a word.
    const written = [
      before && `${before.toLowerCase()} ${letter}`,
      !/[ai]/u.test(letter) && letter,
    ].some(
      (label) =>
        label &&
        new RegExp(`(?<![\\p{L}\\p{N}'])${label}(?![\\p{L}\\p{N}'])`, "u").test(
          raw,
        ),
    );
    const held = capitals.has(text) || written;
    return !capital || opens || text === "I" || held ? [] : [text];
  }
  // "Wi-Fi" is "wifi".
  const joined = bareWord(text).replaceAll("-", "");
  if (text.includes("-") && (words.has(joined) || plain.has(joined))) return [];
  return bareWord(text)
    .split(/[-._/:']/u)
    .filter((part) => part.length > 1 && !titles.has(part))
    .filter((part) => {
      if (!capital)
        return sentence.names.has(part) && !words.has(part) && !plain.has(part);
      if (opens)
        return (
          opensAsName(atom, part, sentence) && !holdsName(atom, part, sentence)
        );
      return !holdsName(atom, part, sentence);
    });
}
