/** Which words of a claim are names, and whether the passage writes them. */
import { ambiguous, everyday, firstNames } from "./everyday";
import type { Sentence } from "./support";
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
  return (
    sentence.names.has(part) ||
    firstNames.has(part) ||
    ((capital || acts(next)) &&
      !isEveryday(part, sentence.lower) &&
      !/(?:ing|tion|ment|ness)$/u.test(part))
  );
}

/**
 * Whether the passage writes a capitalised word of a claim: capitalised, or in lower case when it is not
 * an everyday word ("mark the studs" is no Mark).
 */
function holdsName(atom: WordAtom, part: string, sentence: Sentence) {
  const { words, plain } = sentence.passage;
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
