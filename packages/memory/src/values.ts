/**
 * The hard values a text writes (dates, times, identifiers, numbers with units, names), read the same way
 * in a sentence of an answer and in the passage it cites. Connecting prose yields nothing hard.
 */
import { MONTHS, WEEKDAYS } from "./text";

export interface Day {
  month: number;
  day: number;
  year?: number;
}

export type Atom = { text: string; at: number } & (
  | ({ kind: "date" } & Day)
  | { kind: "time"; minutes: number[]; half: boolean }
  | { kind: "duration"; minutes: number }
  /** An identifier, or any digits that only count written whole. */
  | { kind: "code"; parts: string[]; alt?: { value: number; unit: string } }
  | {
      kind: "number";
      value: number;
      unit: string | null;
      worded: boolean;
      ordinal: boolean;
    }
  | { kind: "month"; month: number }
  | { kind: "weekday"; day: number }
  | { kind: "link"; value: string }
  | { kind: "word"; opens: boolean }
);

/** Spellings of one unit; a spelling that may mean two units lists both. */
const UNITS = new Map<string, string>();
for (const [unit, spellings] of Object.entries({
  "%": "% percent pct",
  $: "$ dollar dollars usd",
  "€": "€ euro euros",
  "£": "£ quid",
  "¥": "¥ yen",
  mm: "mm",
  cm: "cm",
  "m|min": "m",
  meter: "meter meters metre metres",
  km: "km",
  inch: 'inch inches "',
  ft: "ft foot feet",
  mi: "mi mile miles",
  mg: "mg",
  mcg: "mcg",
  g: "g gram grams",
  kg: "kg kilo kilos kilograms",
  lb: "lb lbs pound pounds",
  oz: "oz ounce ounces",
  ml: "ml",
  l: "l liter liters litre litres",
  gal: "gal gallon gallons",
  s: "s sec secs second seconds",
  min: "min mins minute minutes",
  h: "h hr hrs hour hours",
  day: "day days",
  wk: "wk wks week weeks",
  month: "mo month months",
  yr: "yr yrs year years",
  c: "c °c celsius",
  f: "f °f fahrenheit",
  "c|f": "° deg degree degrees",
  v: "v volt volts",
  a: "a amp amps",
  ma: "ma",
  w: "w watt watts",
  kw: "kw",
  mw: "mw",
  kwh: "kwh",
  mah: "mah",
  hz: "hz",
  khz: "khz",
  rpm: "rpm",
  db: "db",
  dba: "dba",
  psi: "psi",
  bar: "bar",
  mph: "mph",
  ppb: "ppb",
  ppm: "ppm",
  kb: "kb",
  mb: "mb",
  gb: "gb",
  tb: "tb",
}))
  for (const spelling of spellings.split(" ")) UNITS.set(spelling, unit);

const MONEY = new Set(["$", "€", "£", "¥"]);
export const isMoney = (unit: string | null) => !!unit && MONEY.has(unit);
/** A unit that measures something other than money. */
export const measured = (unit: string | null) => !!unit && !MONEY.has(unit);

const metres = new Set(["m|min", "meter"]);
/** Whether two units can be the same one. A value that leaves its unit out matches any. */
export function sameUnit(a: string | null, b: string | null) {
  if (!a || !b) return true;
  if (metres.has(a) && metres.has(b)) return true;
  const parts = b.split("|");
  return a.split("|").some((u) => parts.includes(u));
}

const ONES =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const SCALES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  bn: 1e9,
  billion: 1e9,
};
const word = `(?:${[...ONES, ...TENS, "hundred", "thousand", "million", "dozen"].join("|")})`;
const numberPhrase = new RegExp(
  String.raw`(?<![\d.]\s?)\b(?:half a dozen|(?:an? )?(?:hundred|thousand|million|dozen)|${word})(?:(?:[\s-]+|(?<=hundred|thousand) and )${word})*\b`,
  "giu",
);
function wordValue(phrase: string) {
  if (/^half a dozen/iu.test(phrase)) return 6;
  let total = 0;
  let current = 0;
  for (const w of phrase.toLowerCase().split(/[\s-]+/u)) {
    const one = ONES.indexOf(w);
    const ten = TENS.indexOf(w);
    if (one >= 0) current += one;
    else if (ten >= 0) current += (ten + 2) * 10;
    else if (w === "hundred") current = (current || 1) * 100;
    else if (w === "dozen") current = (current || 1) * 12;
    else if (SCALES[w]) {
      total += (current || 1) * SCALES[w];
      current = 0;
    }
  }
  return total + current;
}

const monthName = `(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")}|sept)`;
const dayRange = new RegExp(
  String.raw`\b(${monthName})\.?\s+(\d{1,2})\s*(?:-|to|through|until|and|&)\s*(\d{1,2})(?![\d:/%-]|\s*(?:[ap]\.?m\b|${monthName}))(,?\s+(?:19|20)\d\d\b)?`,
  "giu",
);
const yearForBoth = new RegExp(
  String.raw`\b(${monthName}\.?\s+\d{1,2})(\s*(?:-|to|through|until|and)\s*${monthName}\.?\s+\d{1,2},?\s+)((?:19|20)\d\d)\b`,
  "giu",
);
/** Every date of a range written out in full: "July 12-25, 2026". */
export const spelledDates = (text: string) =>
  text
    .replace(
      dayRange,
      (_, m: string, from: string, to: string, year = "") =>
        `${m} ${from}${year} to ${m} ${to}${year}`,
    )
    .replace(yearForBoth, "$1, $3$2$3");

/**
 * One spelling for both sides. Numbers written in words become digits marked "§"; in an answer "one" and
 * "once" stay prose.
 */
export function normalise(text: string, answer = false) {
  return spelledDates(
    text
      .normalize("NFKC")
      .replace(/[\u2010-\u2015\u2212]/gu, "-")
      .replace(/[’‘]/gu, "'")
      .replace(/\bxmas\b/giu, "Christmas")
      .replace(/(\d),(?=\d{3}(?!\d))/gu, "$1")
      // ".045" is "0.045", and "door 5's" is door 5.
      .replace(/(?<![\p{L}\p{N}.])\.(?=\d)/gu, "0.")
      .replace(/(\d)'s\b/gu, "$1"),
  )
    .replace(/\b(twice|thrice)\b/giu, (w) =>
      w.toLowerCase() === "twice" ? "§2 times" : "§3 times",
    )
    .replace(/\bonce\b/giu, (w) => (answer ? w : "§1 time"))
    .replace(numberPhrase, (phrase) =>
      answer && phrase.toLowerCase() === "one"
        ? phrase
        : `§${wordValue(phrase)}`,
    )
    .replace(/\ban? (day|week|month|year) (late|early)\b/giu, "1 $1 $2")
    .replace(/\blines?\s+§?(\d{1,3})\b/giu, "L$1")
    .replace(
      /(?<![\p{L}\p{N}./])(\d+) (\d)\/(\d)(?![\d/])/gu,
      (_, whole: string, top: string, under: string) =>
        String(Number(whole) + Number(top) / Number(under)),
    );
}

const datePattern = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:(\d{4})-(\d{1,2})-(\d{1,2})|(${monthName})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?![\p{L}\p{N}]|[:/.]\d|\s*(?:[ap]\.?m\b|%))(?:,?\s+((?:19|20)\d\d)(?!\d))?|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${monthName})(?![\p{L}])(?:,?\s+((?:19|20)\d\d)(?!\d))?|(?<![./-])(\d{1,2})\/(\d{1,2})(?:\/((?:20)?\d\d))?(?![\d/]))`,
  "giu",
);
const monthNumber = (name: string) =>
  MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3).toLowerCase())) + 1;

function dateOf(m: RegExpExecArray): Day | null {
  const name = m[4] ?? m[8];
  // "may 3 be moved" is not a date.
  if (name && /^(?:may|mar|march)$/u.test(name)) return null;
  const month = Number(m[2] ?? m[10] ?? monthNumber(name!));
  const day = Number(m[3] ?? m[5] ?? m[7] ?? m[11]);
  const year = m[1] ?? m[6] ?? m[9] ?? m[12];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return {
    month,
    day,
    ...(year ? { year: year.length === 2 ? 2000 + +year : +year } : {}),
  };
}

const lasting =
  /(?<![\p{L}\p{N}:.])§?(\d{1,3})\s?(?:hours?|hrs?|h)\s?(?:and\s+)?§?([0-5]?\d)\s?(?:minutes?|mins?|m)?(?![\p{L}\p{N}])/giu;
const clockPattern =
  /(?<![\p{L}\p{N}:.])(?:§?(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m(?![\p{L}])\.?|(\d{1,2}):([0-5]\d)(?![\p{N}:])|(noon|midnight)\b)/giu;
function timeOf(m: RegExpExecArray) {
  const [, h12, m12, half, h24, m24, named] = m;
  if (named)
    return {
      minutes: [named.toLowerCase() === "noon" ? 720 : 0],
      half: true,
    };
  if (half) {
    const afternoon = half.toLowerCase() === "p" ? 720 : 0;
    return {
      minutes: [(Number(h12) % 12) * 60 + Number(m12 ?? 0) + afternoon],
      half: true,
    };
  }
  const hour = Number(h24);
  const at = hour * 60 + Number(m24);
  return {
    minutes: hour >= 1 && hour <= 12 ? [at, (at + 720) % 1440] : [at],
    half: false,
  };
}

const linkPattern =
  /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+[^\s<>"')\].,;:]|[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
const TOKEN = /§?[\p{L}\p{N}]+(?:[-._/:'][\p{L}\p{N}]+)*/gu;

/** The parts of an identifier: split at separators and where letters meet digits. */
export const codeParts = (code: string) =>
  code.toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];

/** A figure with what is written against it: "8mm", "12C", "30-minute", "$20/hr", "1950s". */
const FIGURE =
  /^(\d+(?:\.\d+)?)(k|M|bn)?(st|nd|rd|th)?(?:(-?)(\p{L}+?))?(?:-\p{L}+)*(?:\/\p{L}+)?$/u;

type Figure = Extract<Atom, { kind: "number" }>;

/** The unit written after or before the figure at `at`, when the figure does not carry one. */
function unitAround(text: string, at: number, end: number) {
  const before = /([$€£¥])\s?-?$/u.exec(text.slice(Math.max(0, at - 3), at));
  if (before) return before[1]!;
  const after =
    /^(?:\s?(%|°\s?[cf](?![\p{L}])|°|")|[\s-]{1,2}(\p{L}+)(?![\p{L}\p{N}]))/iu.exec(
      text.slice(end, end + 20),
    );
  const spelled = (after?.[1] ?? after?.[2])?.replace(/\s/u, "");
  // "in" is a preposition, and "a" an article, when spaced from a figure.
  if (!spelled || /^a$/iu.test(spelled)) return null;
  return UNITS.get(spelled.toLowerCase()) ?? null;
}

function scaleAfter(text: string, end: number) {
  const m = /^\s(thousand|million|billion)\b/iu.exec(text.slice(end, end + 12));
  return m ? SCALES[m[1]!.toLowerCase()]! : 1;
}

/** One token that holds a digit. */
function figure(text: string, token: string, at: number): Atom[] {
  const worded = token.startsWith("§");
  const bare = worded ? token.slice(1) : token;
  const whole = { text: bare, at };
  const code = (alt?: { value: number; unit: string }): Atom[] => [
    { ...whole, kind: "code", parts: codeParts(bare), ...(alt ? { alt } : {}) },
  ];
  const end = at + token.length;
  const number = (
    value: number,
    unit: string | null,
    ordinal = false,
  ): Figure => {
    const sign =
      text[at - 1] === "-" && !/[\p{L}\p{N}]/u.test(text[at - 2] ?? " ")
        ? -1
        : 1;
    return {
      ...whole,
      kind: "number",
      value: sign * value * scaleAfter(text, end),
      unit: unit ?? unitAround(text, sign < 0 ? at - 1 : at, end),
      worded,
      ordinal,
    };
  };
  // A multiplier: "x24".
  const times = /^x(\d+)$/iu.exec(bare);
  if (times) return [number(Number(times[1]), null)];
  // Phone numbers, addresses, versions and leading zeros count only whole.
  if (/^0\d+$/u.test(bare)) return code();
  if (/^\d+(?:[-._/:]\d+)+$/u.test(bare)) {
    const version = /\b(?:version|v|release|firmware|rev)\.?\s*$/iu.test(
      text.slice(Math.max(0, at - 12), at),
    );
    return /^\d+\.\d+$/u.test(bare) && !version
      ? [number(Number(bare), null)]
      : code();
  }
  const m = FIGURE.exec(bare);
  if (!m) return code();
  const [, digits, scale, ordinal, hyphen, suffix] = m;
  const value = Number(digits) * (scale ? SCALES[scale.toLowerCase()]! : 1);
  if (!suffix) return [number(value, null, !!ordinal)];
  // "1950s".
  if (suffix === "s" && /^(?:19|20)\d\d$/u.test(digits!))
    return [number(value, null)];
  const unit = UNITS.get(suffix.toLowerCase());
  // A single capital makes a gate or seat unless the note writes that number with that unit.
  if (!hyphen && /^\p{Lu}$/u.test(suffix))
    return code(unit ? { value, unit } : undefined);
  if (unit) return [number(value, unit)];
  return hyphen ? [number(value, null)] : code();
}

/** Whether "may" or "march" at this place names the month. */
const namesMonth = (text: string, at: number, w: string) =>
  /^(?:May|March)$/u.test(w) &&
  (/^[\s,]*§?\d/u.test(text.slice(at + w.length, at + w.length + 4)) ||
    /\b(?:in|on|of|until|till|since|early|late|mid|before|after|next|last|this|from|to|through)[\s-]+$/iu.test(
      text.slice(Math.max(0, at - 9), at),
    ));

function monthOf(text: string, token: string, at: number) {
  const lower = token.toLowerCase();
  if (/^(?:may|mar|march)$/u.test(lower))
    return namesMonth(text, at, token) ? (lower === "may" ? 5 : 3) : 0;
  if (lower === "sept") return 9;
  const full = MONTHS.findIndex(
    (m) => m === lower || (m.slice(0, 3) === lower && /^\p{Lu}/u.test(token)),
  );
  return full + 1;
}

/** The day of the week a word names, or -1; "sat", "sun" and "wed" are days only when capitalised. */
export function weekdayOf(token: string) {
  const m =
    /^(mon|tue|wed|thu|fri|sat|sun)(?:s|r|rs|day|sday|nesday|rsday|urday)?s?$/iu.exec(
      token,
    );
  if (!m) return -1;
  if (/^(?:sat|sun|wed|mon)s?$/u.test(token)) return -1;
  return WEEKDAYS.findIndex((d) =>
    d.toLowerCase().startsWith(m[1]!.toLowerCase()),
  );
}

/** Whether a word at this place begins a sentence or a clause. */
const opensAt = (text: string, at: number) =>
  /(?:^|[.!?;]["”')]*\s+|\n)\s*["“'([\-*•]*$/u.test(
    text.slice(Math.max(0, at - 8), at),
  ) || /^\s*["“'([\-*•]*$/u.test(text.slice(0, at));

/** The atoms of one text already normalised. */
export function atoms(text: string): Atom[] {
  const out: Atom[] = [];
  let rest = text;
  /** Read every match of `pattern`, then blank it so later readers do not see it again. */
  const take = (pattern: RegExp, read: (m: RegExpExecArray) => Atom | null) => {
    rest = rest.replace(pattern, (...args) => {
      const groups = args.slice(0, -2) as string[];
      const m = Object.assign(groups, { index: args.at(-2) as number });
      const atom = read(m as unknown as RegExpExecArray);
      if (!atom) return groups[0]!;
      out.push(atom);
      return " ".repeat(groups[0]!.length);
    });
  };
  const at = (m: RegExpExecArray) => ({
    text: m[0].replaceAll("§", ""),
    at: m.index,
  });
  take(linkPattern, (m) => ({
    ...at(m),
    kind: "link",
    value: m[0].toLowerCase(),
  }));
  take(datePattern, (m) => {
    const day = dateOf(m);
    return day && { ...at(m), kind: "date", ...day };
  });
  take(lasting, (m) => ({
    ...at(m),
    kind: "duration",
    minutes: Number(m[1]) * 60 + Number(m[2]),
  }));
  take(clockPattern, (m) => ({ ...at(m), kind: "time", ...timeOf(m) }));
  for (const m of rest.matchAll(TOKEN)) {
    const token = m[0];
    const place = m.index;
    if (/\d/u.test(token)) {
      out.push(...figure(text, token, place));
      continue;
    }
    const month = monthOf(text, token, place);
    const weekday = weekdayOf(token);
    const whole = { text: token, at: place };
    // The "C" of "12°C" is its unit.
    if (/^[cf]$/iu.test(token) && /°\s?$/u.test(text.slice(0, place))) continue;
    if (month) out.push({ ...whole, kind: "month", month });
    else if (weekday >= 0)
      out.push({ ...whole, kind: "weekday", day: weekday });
    else out.push({ ...whole, kind: "word", opens: opensAt(text, place) });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** A word as compared: lower case, without a possessive or a contraction. */
export const bareWord = (w: string) =>
  w
    .toLowerCase()
    .replace(/n't$/u, "")
    .replace(/'(?:s|re|ve|ll|d|m)$/u, "");
