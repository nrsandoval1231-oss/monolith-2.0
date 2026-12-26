/** Ways of writing one thing, read the same way in notes and in claims. */

/**
 * "Jersey no. 23", "Ref no 4471", "no. of chairs": the word is "number" only after a noun that takes one,
 * with an identifier that has a digit, or before "of". Anywhere else "no." is a refusal.
 */
const numbered = new RegExp(
  String.raw`(?<=\b(?:(?:ref|acct|reg|tel|a\/c)\.?|serial|reference|account|jersey|frame|part|model|plot|flat|unit|bib|policy|order|invoice|claim|case|room|licen[cs]e|phone|job|booking|membership)\s)[Nn][Oo][Ss]?\b\.?(?=\s*(?:of\b|#?\s*(?!\d+(?:st|nd|rd|th)\b)[\p{L}\p{N}/-]{0,30}?\d))`,
  "giu",
);
const counted = /\b[Nn]os?\.(?=\s*of\b)/gu;
const numberWord = (text: string) =>
  text.replace(numbered, "number").replace(counted, "number");

/**
 * A note as read for contradiction and refusal: "no. 3" is a number only where the claim states that 3.
 * Elsewhere it may be the answer "no", so it is marked to stay one.
 */
export const keptNo = (text: string, claim: string) =>
  [numbered, counted].reduce(
    (read, pattern) =>
      read.replace(pattern, (word: string, at: number, whole: string) => {
        const after = whole.slice(at + word.length);
        const id = /^\s*#?\s*([\p{L}\p{N}/-]*\p{N}[\p{L}\p{N}/-]*)/u.exec(
          after,
        )?.[1];
        // "no. of chairs" is always a count.
        return !id ||
          new RegExp(
            `(?<![\\p{L}\\p{N}])${escaped(id)}(?![\\p{L}\\p{N}])`,
            "iu",
          ).test(claim)
          ? word
          : // An invisible mark before the stop: still "no", no longer read as "number".
            word.replace(/(?=\.?$)/u, "\u2063");
      }),
    text,
  );

/** A word as a pattern that matches only itself. */
export const escaped = (word: string) =>
  word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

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
const exception = /\s*[(,]\s*not\s+([^(),;.]{1,60}?)\s*(?:\)|,)/giu;

/** What the question itself rules out: "not the loft one", "isn't the Monday one". */
const excluded = (question: string) =>
  [
    ...plain(question).matchAll(
      /(?:\bnot|n't|\bother than|\bexcept) ([^(),;.?]+)/gu,
    ),
  ].map(([, what]) => what!.trim());

/** The claim's exceptions that only repeat the question's own, each with what it rules out. */
export const repeatedExceptions = (claim: string, question: string) =>
  [...claim.matchAll(exception)].flatMap((found) => {
    const said = plain(found[1]!).trim();
    const own = excluded(question).find(
      (e) => e === said || e.startsWith(`${said} `) || said.startsWith(`${e} `),
    );
    return own
      ? [{ all: found[0], at: found.index, what: found[1]!, own }]
      : [];
  });

/** A claim as what it asserts: without an exception that only repeats the question's own. */
export const asserted = (claim: string, question: string) =>
  repeatedExceptions(claim, question).reduce(
    (text, { all }) => text.replace(all, " "),
    numberWord(claim),
  );

/**
 * "desk 10.2.0.5, projector 10.2.0.12": a list's value put on another of its items.
 */
export function crossedList(claim: string, lines: string[]) {
  const named = (word: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, "iu").test(
      claim,
    );
  // The word before the figure ("desk 10.2.0.5"), or who does it ("Ana owes 40").
  const kinds = [
    /(\p{L}{3,})\s+(\d[\p{N}.:-]*?)(?:\s+\p{L}+)?\.?\s*$/u,
    /^\s*(\p{Lu}\p{Ll}+)\s+\p{Ll}+s\s+[$£€]?(\d+(?:\.\d+)?)\b/u,
  ];
  return lines.some((line) =>
    kinds.some((kind) => {
      const items = line.split(/[,;]|\.(?=\s)/u).flatMap((clause) => {
        const found = kind.exec(clause);
        return found ? [{ name: found[1]!, value: found[2]! }] : [];
      });
      if (new Set(items.map((i) => i.name.toLowerCase())).size < 2)
        return false;
      return items.some(
        ({ value }) =>
          named(escaped(value)) &&
          !items.some((i) => i.value === value && named(i.name)) &&
          items.some((i) => i.value !== value && named(i.name)),
      );
    }),
  );
}

/**
 * "Unit 4B, not 4D", "Sam, not Ana or Ben": the wrong form set beside the right one. A quoted phrase, a
 * capitalised or numbered one, or "the red one"; never after "is", "did" and the like, which say no.
 */
const wrongForm =
  /(?<![.!?])(?<!\b(?:is|are|was|were|am|do|does|did|has|have|had|will|can|could|would|should|must|may|might)),?\s+not\s+(?:"([^"]{1,80})"|'([^']{1,80})'|the\s+(\p{Ll}+)\s+one|((?:\p{Lu}|\d)[\p{L}\p{N}-]*(?:\s+(?:\p{Lu}|\d)[\p{L}\p{N}-]*){0,5}))((?:\s+(?:or|nor)\s+(?:\p{Lu}|\d)[\p{L}\p{N}-]*){0,5})/gu;

export const rightForm = (text: string) => text.replace(wrongForm, "");

const formsOf = (line: string) =>
  [...line.matchAll(wrongForm)].flatMap(
    ([, double, single, colour, name, more]) => [
      (double ?? single ?? colour ?? name)!,
      ...more!.split(/\s+(?:or|nor)\s+/u).filter(Boolean),
    ],
  );
/** Words and figures, "30ml" as "30 ml", with a space either side. */
const flat = (text: string) =>
  ` ${(
    text
      .replace(/(\d)(?=\p{L}{2,}(?![\p{L}\p{N}]))/gu, "$1 ")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ")} `;

/** Whether a claim states the form a cited sentence rules out, whole or by one of its own words. */
export function statesWrongForm(claim: string, lines: string[]) {
  // What a claim puts after "rather than" is what it sets aside; one that says no is left to negation.
  const bare = rightForm(claim).replace(/\brather than [^,.;]+/giu, "");
  if (/\b(?:not|no|never|instead)\b|n't\b/iu.test(bare)) return false;
  const said = flat(bare);
  const kept = lines.map((line) => flat(rightForm(line)));
  return lines.some((line) =>
    formsOf(line).some((form) => {
      const wrong = flat(form);
      // "Moved from 4D to 4B" states 4D in its own right.
      if (
        lines.some(
          (other, i) =>
            !formsOf(other).includes(form) && kept[i]!.includes(wrong),
        )
      )
        return false;
      // "Halvorsen Museum" inside "Halvorsen Museum Trust" is the right form.
      for (let at = said.indexOf(wrong); at >= 0;) {
        const end = at + wrong.length;
        const next = said.slice(end).split(" ")[0];
        if (!(next && kept.some((k) => k.includes(`${wrong}${next} `))))
          return true;
        at = said.indexOf(wrong, end - 1);
      }
      return wrong
        .split(" ")
        .some(
          (word) =>
            (word.length > 2 ? word !== "the" : /\d/u.test(word)) &&
            said.includes(` ${word} `) &&
            !kept.some((k) => k.includes(` ${word} `)),
        );
    }),
  );
}

/** "No mould." denies a claim that there is mould, unless another sentence says there is. */
export function deniedOutright(claim: string, lines: string[]) {
  if (
    /\b(?:no|not|never|none|without|free|clear|gone|missing|left out|stopped)\b|n't\b/iu.test(
      claim,
    )
  )
    return false;
  const whole = /^\s*no\s+(?:\p{L}+\s+)?(\p{L}{3,})\s*[.!]?\s*$/iu;
  return lines.some((line) => {
    const what = whole.exec(line)?.[1];
    if (!what || /^(?:longer|more|later|sooner|less|other|one)$/iu.test(what))
      return false;
    const word = new RegExp(String.raw`\b${escaped(what)}\b`, "iu");
    return (
      word.test(claim) &&
      !lines.some((other) => !whole.test(other) && word.test(other))
    );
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

/** The few spellings-out nobody could mean otherwise, where a cited note has the short form. */
export const spelledShort = (notes: string) =>
  new Set([
    ...(/\bGP\b/u.test(notes) ? ["general", "practitioner"] : []),
    ...(/\b(?:\d{1,3}\.){3}\d{1,3}\b/u.test(notes) ? ["ip"] : []),
  ]);

/**
 * "Coat is $120. Hat is $40, 25% off.": a sentence with its own amount keeps its percentage to that amount.
 * True when the claim states what comes of putting it on another sentence's figure in the same note.
 */
export function borrowedShare(
  claim: string,
  lines: Array<{ note: number; text: string }>,
) {
  const figures = (text: string) =>
    [
      ...text
        .replace(/(\d),(?=\d{3})/gu, "$1")
        .matchAll(/(?<![\p{L}\d.])\d+(?:\.\d+)?(?![\d.]*\s*(?:%|percent\b))/gu),
    ].map(([figure]) => Number(figure));
  const stated = figures(claim);
  // For money, a sentence's own amounts carry a currency sign; "over $100" is a condition, not one.
  const money = /[$£€]/u.test(claim);
  const amounts = (text: string) =>
    money
      ? [
          ...text
            .replace(/(\d),(?=\d{3})/gu, "$1")
            .matchAll(
              /(?<!\b(?:over|under|above|below)\s)[$£€]\s?(\d+(?:\.\d+)?)/giu,
            ),
        ].map((m) => Number(m[1]))
      : figures(text);
  const written = new Set(lines.flatMap((line) => figures(line.text)));
  return lines.some((share) => {
    const own = amounts(share.text);
    const percents = [
      ...share.text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:%|percent\b)/giu),
    ].map((m) => Number(m[1]));
    if (!own.length || !percents.length) return false;
    const comes = (amounts: number[], value: number) =>
      amounts.some((amount) =>
        percents.some((p) =>
          [p, 100 - p, 100 + p].some(
            (part) => Math.abs((amount * part) / 100 - value) < 0.005,
          ),
        ),
      );
    const others = lines
      .filter((line) => line.note === share.note && line !== share)
      .flatMap((line) => figures(line.text));
    return stated.some(
      (value) =>
        !written.has(value) && !comes(own, value) && comes(others, value),
    );
  });
}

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
