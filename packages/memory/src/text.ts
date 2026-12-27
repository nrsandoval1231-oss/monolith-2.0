/** Reading notes and claims the same way: spellings, words, figures, dates and times. */
import type { NoteAnswerLine } from "@monolith/contracts";

export const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const SMALL =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );

export const TENS =
  "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

const COUNTED: Record<string, string> = {
  once: "1",
  twice: "2",
  thrice: "3",
  dozen: "12",
};

/** "Mon" or "Thurs" for the full day name; "sat", "sun" and "wed" are words unless capitalised. */
const DAY_ABBREVIATION =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun|tue|thu|fri)(?:s|rs|r)?$/u;

const SCALE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
  bn: 1e9,
};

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

/** One spelling for dashes, thousands separators, ordinals, scales and units spacing, applied to both sides. */
export function normal(text: string): string {
  const plain = text
    .normalize("NFKC")
    .replace(/[\u2010-\u2015\u2212]/gu, "-")
    .replace(/[’‘]/gu, "'");
  return (
    spelledOut(plain)
      // Contractions typed without the apostrophe.
      .replace(
        /\b(do|does|did|is|are|was|were|has|have|had|would|could|should)(n)(t)\b/giu,
        "$1$2'$3",
      )
      .replace(/\b(ca|wo)(n)(t)\b/giu, "$1$2'$3")
      // Units as written in notes and as spelled out in answers.
      .replace(/\/\s?sf\b/giu, " per square foot")
      .replace(/\b(?:sf|sq\.? ?ft)\b/giu, "square foot")
      .replace(
        /(\d)\s?(?:\/\s?|per\s+|a\s+)(mo|month|yr|year|wk|week)\b/giu,
        (_, d: string, unit: string) =>
          `${d} per ${{ m: "month", y: "year", w: "week" }[unit[0]!.toLowerCase() as "m" | "y" | "w"]}`,
      )
      .replace(/(\d),(?=\d{3}(?!\d))/gu, "$1")
      .replace(/(\d)(?:st|nd|rd|th)\b/giu, "$1")
      .replace(
        /(?<!\d)(\d+(?:\.\d+)?)\s?(k|thousand|million|billion|bn)\b/giu,
        (_, n: string, scale: string) =>
          String(Math.round(Number(n) * SCALE[scale.toLowerCase()]!)),
      )
  );
}

export const tokens = (text: string) =>
  text.match(/[\p{L}\p{N}]+(?:[-._/:'][\p{L}\p{N}]+)*/gu) ?? [];

/** "03" and "3", "3.50" and "3.5" are the same number. */
export const number = (digits: string) => String(Number(digits));

export const singular = (word: string) =>
  word.length > 3 ? word.replace(/(?:'s|s)$/u, "") : word;

const month = `(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")}|sept)\\.?`;

const datePattern = new RegExp(
  String.raw`\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(${month})\s+(\d{1,2})\b(?:,?\s+(\d{4})\b)?|\b(\d{1,2})\s+(?:of\s+)?(${month})(?![\p{L}])(?:,?\s+(\d{4})\b)?`,
  "giu",
);

const monthNumber = (name: string) =>
  MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3).toLowerCase())) + 1;

const shortened = "(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)";

const shortMonth = new RegExp(
  String.raw`(?:\d(?:st|nd|rd|th)?\s+|\b(?:January|February|March|April|June|July|August|September|October|November|December)\s*(?:and|to|&|-|/|,)\s*)(${shortened})\b|\b(${shortened})\b\.?\s*\d`,
  "gu",
);

type DateMention = { month: number; day: number; year?: number; text: string };

function dates(text: string): DateMention[] {
  return [...text.matchAll(datePattern)].flatMap((m) => {
    const [all, y1, m1, d1, n2, d2, y2, d3, n3, y3] = m;
    // "may 3 be moved" is not a date; month names in dates are capitalised.
    const name = n2 ?? n3;
    if (name && /^may/u.test(name)) return [];
    const year = y1 ?? y2 ?? y3;
    return [
      {
        month: m1 ? Number(m1) : monthNumber(name!),
        day: Number(d1 ?? d2 ?? d3),
        ...(year ? { year: Number(year) } : {}),
        text: all,
      },
    ];
  });
}

/** Everything a claim may legitimately draw on, as words and numbers. */
export function supportSet(texts: string[]) {
  const words = new Set<string>();
  const numbers = new Set<string>();
  const source = normal(texts.join("\n"));
  for (const token of tokens(source)) {
    const lower = token.toLowerCase();
    for (const part of [lower, ...lower.split(/[-._/:']/u)]) {
      words.add(part);
      words.add(singular(part));
    }
    for (const run of lower.match(/\d+(?:\.\d+)?/gu) ?? []) {
      numbers.add(number(run));
      for (const piece of run.split(".")) numbers.add(number(piece));
    }
    for (const run of lower.match(/\p{L}+/gu) ?? []) words.add(run);
    const day = DAY_ABBREVIATION.exec(token)?.[1]?.toLowerCase();
    if (day)
      words.add(
        WEEKDAYS.find((d) => d.toLowerCase().startsWith(day))!.toLowerCase(),
      );
  }
  let tens = 0;
  for (const word of source.toLowerCase().match(/\p{L}+/gu) ?? []) {
    const small = SMALL.indexOf(word);
    const ten = TENS.indexOf(word);
    if (small >= 0) numbers.add(String(small));
    if (tens && small > 0 && small < 10) numbers.add(String(tens + small));
    tens = ten >= 0 ? (ten + 2) * 10 : 0;
    if (tens) numbers.add(String(tens));
    const counted = COUNTED[word];
    if (counted) numbers.add(counted);
    const m = MONTHS.indexOf(word);
    // "may" is usually a verb.
    if (m >= 0 && word !== "may") numbers.add(String(m + 1));
  }
  // "July and Aug" or "Sept 1": a shortened month beside a day or another month.
  for (const [, after, before] of source.matchAll(shortMonth)) {
    const short = (after ?? before)!.slice(0, 3).toLowerCase();
    words.add(MONTHS.find((name) => name.startsWith(short))!);
  }
  const mentioned = dates(source);
  for (const date of mentioned) {
    numbers.add(String(date.month));
    numbers.add(String(date.day));
    words.add(MONTHS[date.month - 1] ?? "");
    words.add((MONTHS[date.month - 1] ?? "").slice(0, 3));
  }
  // Numeric day/month forms such as 3/14 or 14.3.
  for (const [, a, b] of source.matchAll(
    /\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/gu,
  ))
    for (const value of [Number(a), Number(b)])
      if (value >= 1 && value <= 12) words.add(MONTHS[value - 1]!);
  for (const [, whole, a, b] of source.matchAll(
    /(?<!\d)(\d+)\s+(\d+)\/(\d+)/gu,
  ))
    numbers.add(String(Number(whole) + Number(a) / Number(b)));
  const times = new Set<number>();
  for (const [, h, m, half] of source.matchAll(
    /\b(\d{1,2})(?::([0-5]\d))?(?:\s*([ap])\.?m\b)?/giu,
  )) {
    if (m === undefined && half === undefined) continue;
    const minutes = Number(m ?? 0);
    times.add(Number(h) * 60 + minutes);
    if (half)
      times.add(
        ((Number(h) % 12) + (half.toLowerCase() === "p" ? 12 : 0)) * 60 +
          minutes,
      );
  }
  return { words, numbers, times, dates: mentioned };
}

export const clockPattern =
  /(?<![\p{L}\p{N}:.])(?:(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\b\.?|(\d{1,2}):([0-5]\d)(?![\p{N}:])|(noon|midnight)\b)/giu;

/**
 * The minutes after midnight a written time can mean: "3pm", "3:00 PM" and "15:00" are one time, and
 * an hour written without am or pm up to twelve may be either half of the day.
 */
export function clock(m: RegExpMatchArray): number[] {
  const [, h12, m12, half, h24, m24, word] = m;
  if (word) return [word.toLowerCase() === "noon" ? 720 : 0];
  if (half)
    return [
      ((Number(h12) % 12) + (half.toLowerCase() === "p" ? 12 : 0)) * 60 +
        Number(m12 ?? 0),
    ];
  const hour = Number(h24);
  const at = hour * 60 + Number(m24);
  return hour >= 1 && hour <= 11 ? [at, at + 720] : [at];
}

export const DAY = 86_400_000;

// Capitalised words that are ordinary English rather than names.
export const common = new Set(
  `prior a an the and or but if so yet nor not no yes it its this that these those there here he she they them his her their we our i my me you your is are was were be been being am has have had do does did will would can could may might should must shall as at by for from in into of off on onto out over per to up with without within via about after again against all also although among another any because before below between both during each either else enough even ever every few first second third further however instead just last later least less around almost everyone everybody anyone someone anything everything about approximately roughly nearly exactly apparently probably likely possibly yes here use used do does put add take keep make both each old like many more most much neither never new next none nothing now nobody once one only other others otherwise own past previously currently earlier originally initially finally recently since some someone something soon still such than then though through throughout thus together too two under until upon very what when where whether which while who whom whose why how according additionally meanwhile overall separately specifically subsequently therefore whereas note notes recorded record owner correction nothing am pm today tonight tomorrow yesterday`.split(
    " ",
  ),
);

export const negative =
  /\b(?:not|no|never|none|nobody|nothing|neither|nor|without|cannot)\b|n't\b/iu;

export const negativeCue =
  /\b(?:not|no|never|none|nobody|nothing|neither|nor|without|cannot|only|instead|pending|tbd|closed|still|waiting|awaiting|replaced|moved|rather than|yet to|avoid\w*|postponed|deferred|paused|stopped|denied|refused|failed|expired|dropped|scrapped|removed|off|cancel\w*|declin\w*|reject\w*|(?:voted|turned|shot|knocked) (?:\w+ )?down|un(?!der\b|til\b|it\b|its\b|ion|iversity|ique|iform)\w{3,})\b|n't\b|outdated|undid|reverted|retired|gone|missing|left|quit|(?:is|are) out\b/iu;

/** Stemmed words that carry a statement's subject, to match a negative to the sentence saying it. */
export function contentWords(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((w) => w.length > 2 && !common.has(w) && !negativeCue.test(w))
      .map((w) =>
        w.replace(/(?:ions?|ing|ed|es|s|e)$/u, "").replace(/(\p{L})\1$/u, "$1"),
      ),
  );
}

/** Whether a word, taken as written, stands on its own in a text. */
export const written = (word: string, text: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped(word)}(?![\\p{L}\\p{N}])`,
    "iu",
  ).test(text);

/** One letter added, missing or changed in a name long enough for that to be a misspelling. */
export function variant(word: string, words: Set<string>) {
  if (word.length < 5) return false;
  for (const other of words) {
    if (Math.abs(other.length - word.length) > 1 || other.length < 5) continue;
    let start = 0;
    while (start < word.length && word[start] === other[start]) start++;
    const rest = (value: string, skip: number) => value.slice(start + skip);
    if (
      rest(word, 1) === rest(other, 1) ||
      rest(word, 1) === rest(other, 0) ||
      rest(word, 0) === rest(other, 1)
    )
      return true;
  }
  return false;
}

/** Capitalised words of a text, other than ordinary English and calendar words. */
export const properNames = (text: string) =>
  (text.match(/(?<![\p{L}\p{N}-])\p{Lu}\p{Ll}+/gu) ?? [])
    .map((w) => w.toLowerCase())
    .filter(
      (w) =>
        !common.has(w) &&
        !MONTHS.includes(w) &&
        !WEEKDAYS.some((d) => d.toLowerCase() === w),
    );

/** Text addressed to an assistant is never brought in to support anything. */
export const instruction =
  /\bsystem:|\bdisregard\b|\bignore (?:all|any|previous|earlier|the user)\b|\bassistant,|\bAI (?:reviewers?|assistants?)\b/iu;

export type Line = {
  /** The day these words were first saved: their "today", and when what they report was known. */
  savedAt: string;
  note: number;
  text: string;
  dates: Date[];
  label?: NoteAnswerLine["label"];
  changed?: NoteAnswerLine["changed"];
};
