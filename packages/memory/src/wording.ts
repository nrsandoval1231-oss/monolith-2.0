/** Ways of writing one thing, read the same way in notes and in claims. */

/** "Serial no.", "jersey no. 23", "Ref nos.": the word is "number", not a refusal. */
const numberWord = (text: string) =>
  text
    .replace(/\bnos?\.(?=\s*#?\s*\d)/giu, "number")
    .replace(
      /(?<=\b(?:serial|ref|reference|acct|account|a\/c|jersey|frame|part|model|plot|flat|unit|bib|policy|order|invoice|claim|case|room|licen[cs]e|reg|tel|phone|job|booking|membership)\.?\s)nos?\b\.?/giu,
      "number",
    );

/** "3h10", "Aug 8-15", "a day late", "xmas". */
export const spelledOut = (text: string) =>
  numberWord(text)
    .replace(/\bxmas\b/giu, "Christmas")
    .replace(/\b(\d{1,2})h([0-5]\d)\b/giu, "$1 hours $2 minutes")
    .replace(/\ban? (day|week|month|year) (late|early)\b/giu, "1 $1 $2")
    .replace(
      /\b(jan|feb|mar|apr|may|june?|july?|aug|sep|sept|oct|nov|dec|january|february|march|april|august|september|october|november|december)\.?\s+(\d{1,2})\s*-\s*(\d{1,2})(?![\d:/-])/giu,
      "$1 $2 - $1 $3",
    );

const plain = (text: string) =>
  text.toLowerCase().replace(/\b(?:the|one) |(?<=\S) one\b/gu, "");
const exception = /\s*[(,]\s*not\s+([^(),;.]+?)\s*(?:\)|,)/giu;

/** What the question itself rules out: "not the loft one", "isn't the Monday one". */
const excluded = (question: string) =>
  [
    ...plain(question).matchAll(
      /(?:\bnot|n't|\bother than|\bexcept) ([^(),;.?]+)/gu,
    ),
  ].map(([, what]) => what!.trim());
const repeats = (claim: string, question: string) =>
  [...claim.matchAll(exception)].flatMap(([all, what]) => {
    const said = plain(what!);
    const own = excluded(question).find(
      (e) => said.startsWith(e) || e.startsWith(said),
    );
    return own ? [{ all, own }] : [];
  });

/** A claim as what it asserts: without an exception that only repeats the question's own. */
export const asserted = (claim: string, question: string) =>
  repeats(claim, question).reduce(
    (text, { all }) => text.replace(all, " "),
    numberWord(claim),
  );

/**
 * "The garage boiler (not the loft one) has serial X", where every clause that holds X is about the loft.
 */
export function statesExcluded(
  claim: string,
  question: string,
  lines: string[],
) {
  const clauses = lines.flatMap((line) => plain(line).split(/[;,]|[.!?]\s/u));
  return repeats(claim, question).some(({ all, own }) => {
    const about = own.split(" ")[0]!;
    const figures =
      claim.replace(all, " ").match(/[\p{L}\p{N}-]*\d[\p{L}\p{N}-]*/gu) ?? [];
    return figures.some((figure) => {
      const holders = clauses.filter((c) => c.includes(figure.toLowerCase()));
      return (
        holders.length > 0 &&
        holders.every((c) => new RegExp(`\\b${about}\\b`, "u").test(c))
      );
    });
  });
}

/**
 * "desk 10.2.0.5, projector 10.2.0.12": a list's value put on another of its items.
 */
export function crossedList(claim: string, lines: string[]) {
  const named = (word: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "iu").test(
      claim,
    );
  return lines.some((line) => {
    const items = line.split(/[,;]|\.(?=\s)/u).flatMap((clause) => {
      const found = /(\p{L}{3,})\s+(\d[\p{N}.:-]*?)(?:\s+\p{L}+)?\.?\s*$/u.exec(
        clause,
      );
      return found ? [{ name: found[1]!, value: found[2]! }] : [];
    });
    if (new Set(items.map((i) => i.name.toLowerCase())).size < 2) return false;
    return items.some(
      ({ value }) =>
        named(value.replace(/\./gu, "\\.")) &&
        !items.some((i) => i.value === value && named(i.name)) &&
        items.some((i) => i.value !== value && named(i.name)),
    );
  });
}

/**
 * "Unit 4B, not 4D": the wrong form set beside the right one. A quoted phrase, a capitalised or
 * numbered one, or "the red one"; never after "is", "did" and the like, which say no.
 */
const wrongForm =
  /(?<![.!?])(?<!\b(?:is|are|was|were|am|do|does|did|has|have|had|will|can|could|would|should|must|may|might)),?\s+not\s+(?:"([^"]+)"|'([^']+)'|the\s+(\p{Ll}+)\s+one|((?:\p{Lu}|\d)[\p{L}\p{N}-]*(?:\s+(?:\p{Lu}|\d)[\p{L}\p{N}-]*)*))/gu;

export const rightForm = (text: string) => text.replace(wrongForm, "");

/** Whether a claim states the form a cited sentence rules out. */
export function statesWrongForm(claim: string, lines: string[]) {
  const flat = (text: string) =>
    ` ${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;
  const said = flat(rightForm(claim));
  return lines.some((line) => {
    const right = flat(rightForm(line));
    return [...line.matchAll(wrongForm)].some(([, ...forms]) => {
      const wrong = flat(forms.find(Boolean)!);
      // "Halvorsen Museum" inside "Halvorsen Museum Trust" is the right form.
      for (let at = said.indexOf(wrong); at >= 0;) {
        const end = at + wrong.length;
        const next = said.slice(end).split(" ")[0];
        if (!(next && right.includes(`${wrong}${next} `))) return true;
        at = said.indexOf(wrong, end - 1);
      }
      return false;
    });
  });
}

/** "ACL (medial collateral ligament)": words that do not spell the letters before them. */
export const wrongExpansion = (claim: string) =>
  [...claim.matchAll(/\b(\p{Lu}{2,5})\s*\((\p{L}+(?:\s+\p{L}+)+)\)/gu)].some(
    ([, short, long]) => {
      const initials = long!
        .split(/\s+/u)
        .map((word) => word[0]!.toUpperCase());
      return initials.length === short!.length && initials.join("") !== short;
    },
  );

const units: Record<string, number> = {
  second: 1,
  minute: 60,
  hour: 3600,
  day: 86400,
};
/** "7200 seconds (2 hours)": a bracket that only converts the time before it says nothing more. */
export const withoutConversions = (text: string) =>
  text.replace(
    /\b(\d+(?:\.\d+)?)\s*(second|minute|hour|day)(s?)\s*\((\d+(?:\.\d+)?)\s*(second|minute|hour|day)s?\)/giu,
    (all: string, a: string, from: string, s: string, b: string, to: string) =>
      Number(a) * units[from.toLowerCase()]! ===
      Number(b) * units[to.toLowerCase()]!
        ? `${a} ${from}${s}`
        : all,
  );

/** "406 - (406 * 0.25)" takes a quarter off 406 and uses the figure once. */
export const percentOff = (calc: string) =>
  calc.replace(
    /(\d+(?:\.\d+)?)\s*-\s*\(?\s*\1\s*[*x×]\s*(0?\.\d+|\d+(?:\.\d+)?\s*%)\s*\)?/gu,
    (_, whole: string, share: string) =>
      `${whole} * (100 - ${share.endsWith("%") ? Number.parseFloat(share) : Number(share) * 100}) / 100`,
  );

/** A figure the notes only give as a percentage, added or taken away as though it were an amount. */
export const percentAsAmount = (calc: string, notes: string) =>
  [...calc.matchAll(/(?<=[+-]\s*)(\d+(?:\.\d+)?)(?![\d.]*\s*[%*/x×])/gu)].some(
    ([figure]) => {
      const found = [
        ...notes.matchAll(
          new RegExp(
            String.raw`(?<![\d.])${figure.replace(".", "\\.")}(?![\d.])(\s*(?:%|percent\b))?`,
            "giu",
          ),
        ),
      ];
      return found.length > 0 && found.every((m) => m[1]);
    },
  );
