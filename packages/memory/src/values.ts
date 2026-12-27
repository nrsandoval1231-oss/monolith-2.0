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

/** `through` is where the unit written after a figure ends. */
export type Atom = { text: string; at: number; through?: number } & (
  | ({ kind: "date" } & Day)
  /** Without a half, the minutes are those of a twelve-hour clock. */
  | { kind: "time"; minutes: number; half: boolean }
  | { kind: "duration"; minutes: number }
  /** An identifier, or any digits that only count written whole. */
  | { kind: "code"; parts: string[]; alt?: { value: number; unit: string } }
  | {
      kind: "number";
      value: number;
      unit: string | null;
      /** Followed by something it counts: "40 chairs". */
      noun: boolean;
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
  $: "$ dollar dollars usd bucks",
  "€": "€ euro euros eur",
  "£": "£ quid gbp",
  "¥": "¥ yen",
  "m|min": "m",
  inch: 'inch inches "',
  ft: "ft foot feet",
  sqft: "sqft",
  mi: "mi mile miles",
  mg: "mg",
  mcg: "mcg",
  g: "g",
  kg: "kg kilo kilos",
  lb: "lb lbs pound pounds",
  oz: "oz ounce ounces",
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
  w: "w watt watts",
  ma: "ma",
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
for (const [prefix, short] of [
  ["", ""],
  ["milli", "m"],
  ["centi", "c"],
  ["kilo", "k"],
] as const)
  for (const [word, unit] of [
    ["meter", "m"],
    ["metre", "m"],
    ["gram", "g"],
    ["liter", "l"],
    ["litre", "l"],
  ] as const)
    for (const spelling of [`${prefix}${word}`, `${prefix}${word}s`]) {
      UNITS.set(spelling, `${short}${unit}`);
      UNITS.set(`${short}${unit}`, `${short}${unit}`);
    }
UNITS.set("m", "m|min");

export const isMoney = (unit: string | null) =>
  !!unit && /^[$€£¥]$/u.test(unit);

/** Whether two units can be the same one. */
export const sameUnit = (a: string, b: string) =>
  a.split("|").some((unit) => b.split("|").includes(unit));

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

/** "one" counts when something countable follows it and no "the" or "new" comes before. */
const countsOne = (before: string, after: string) =>
  !/\b(?:the|this|that|no|each|any|which|new|old|another|every|other|same|only|first|last|second)\s$/iu.test(
    before,
  ) &&
  /^\s(?!(?:of|is|are|was|were|that|which|who|with|in|on|at|for|to|and|or|the|a|an|has|had|will|can|thing|way)\b)\p{L}/iu.test(
    after,
  );
/** "paid once" counts; "once it arrives" and "at once" do not. */
const countsOnce = (before: string, after: string) =>
  !/\bat\s$/iu.test(before) &&
  /^\s*(?:[.,;!?)]|$|an? (?:day|week|month|year)\b|per\b|every\b|only\b)/iu.test(
    after,
  );

const ORDINALS =
  "second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(
    " ",
  );
const ordinalWord = new RegExp(
  String.raw`\b(?:(?<=\bthe |^)first|twenty[- ]first|${ORDINALS.join("|")})\b(?=\s+\p{L})`,
  "giu",
);
const ordinalValue = (w: string) =>
  /^twenty/iu.test(w) ? 21 : Math.max(1, ORDINALS.indexOf(w.toLowerCase()) + 2);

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

const measure =
  "(?=[\\s-]?(?:second|minute|hour|day|week|month|year|inch|mile|cup|pound|kilo))";
/** Spellings of one value, rewritten to one. */
const spellings: Array<[RegExp, string | ((...found: string[]) => string)]> = [
  [/\bxmas\b/giu, "Christmas"],
  // "José" is "Jose"; other scripts keep their marks.
  [/(\p{Script=Latin})\p{M}+/gu, "$1"],
  [/[\u2010-\u2015\u2212]/gu, "-"],
  [/[’‘]/gu, "'"],
  [/(\d),(?=\d{3}(?!\d))/gu, "$1"],
  // ".045" is "0.045".
  [/(?<![\p{L}\p{N}.])\.(?=\d)/gu, "0."],
  // A ten-digit phone number, however punctuated.
  [
    /(?<![\p{N}-])\(?\b(\d{3})\)?[ .-]?(\d{3})[ .-](\d{4})(?![\p{N}-])/gu,
    "$1$2$3",
  ],
  [
    /([$€£¥]\s?)(\d+(?:\.\d+)?)m\b/gu,
    (_, sign, n) => `${sign}${Math.round(Number(n) * 1e6)}`,
  ],
  [
    /(?<![\p{L}\p{N}./])(\d+) (\d)\/(\d)(?![\d/])/gu,
    (_, whole, top, under) =>
      String(Number(whole) + Number(top) / Number(under)),
  ],
  [
    new RegExp(
      `(?<![\\p{L}\\p{N}./])([13])\\/([248])(?![\\d/])${measure}`,
      "gu",
    ),
    (_, top, under) => String(Number(top) / Number(under)),
  ],
  [/\ban? (hour|day|week|month|year) and a half\b/giu, "1.5 $1s"],
  [new RegExp(`\\b(?:half an?|an? half)\\b${measure}`, "giu"), "0.5"],
  [/\ban? (day|week|month|year) (late|early)\b/giu, "1 $1 $2"],
  [/\b(\d{1,2}) o'clock\b/giu, "$1:00"],
  [/-([$€£¥])(?=\d)/gu, "$1-"],
  [/\b(?:square|sq\.?) ?(?:feet|foot|ft)\b/giu, "sqft"],
  [/\bv(?=\d+\.\d+\.\d)/gu, ""],
  // "8 by 10" is "8x10"; money and times keep their "by".
  [
    /(?<![$€£¥\d./:])\b(\d+) ?(?:by|x|×) ?(\d+)\b(?![./]\d)(?!\s*(?:[ap]\.?m\b|[:%]|st\b|nd\b|rd\b|th\b))/giu,
    "$1x$2",
  ],
  // "3-4pm" is "3 pm to 4 pm"; "$5-10" is "$5 to $10".
  [
    /(?<![\d:/-])(\d{1,2})(:\d\d)? ?- ?(\d{1,2})(:\d\d)? ?([ap])\.?m\b\.?/giu,
    (found, from, a = "", to, b = "", half) =>
      Number(from) < Number(to) && Number(to) < 12
        ? `${from}${a} ${half}m to ${to}${b} ${half}m`
        : found,
  ],
  [/([$€£¥])(\d+(?:\.\d+)?) ?- ?(\d+(?:\.\d+)?)(?![\d-])/gu, "$1$2 to $1$3"],
  [
    /(?<![$\d.])\b(\d{1,2}) cents\b/giu,
    (_, n) => `$${(Number(n) / 100).toFixed(2)}`,
  ],
  [/\bhalf(?= (?:off|price)\b)/giu, "50%"],
];

/**
 * One spelling for both sides. Numbers written in words become digits marked "§"; in an answer "one" and
 * "once" do so only where they count something.
 */
export function normalise(text: string, answer = false) {
  const plain = spellings
    .reduce(
      (value, [pattern, by]) => value.replace(pattern, by as string),
      text.normalize("NFKD"),
    )
    .normalize("NFKC");
  const counts = (w: string, at: number, all: string, test: typeof countsOne) =>
    !answer || test(all.slice(0, at), all.slice(at + w.length));
  // Only a note's "second floor" is read as a figure; in an answer the word stays prose.
  const ordered = answer
    ? plain
    : plain.replace(ordinalWord, (w) => `§${ordinalValue(w)}th`);
  return (
    spelledDates(ordered)
      .replace(/\b(twice|thrice)\b/giu, (w) =>
        w.toLowerCase() === "twice" ? "§2 times" : "§3 times",
      )
      .replace(/\bonce\b/giu, (w, at: number, all: string) =>
        counts(w, at, all, countsOnce) ? "§1 time" : w,
      )
      .replace(numberPhrase, (phrase, at: number, all: string) =>
        phrase.toLowerCase() === "one" && !counts(phrase, at, all, countsOne)
          ? phrase
          : `§${wordValue(phrase)}`,
      )
      // "Lines one and 2" are L1 and L2.
      .replace(
        /\blines?\s+(§?\d{1,3}(?:\s*(?:,|and|&)\s*§?\d{1,3})*)\b/giu,
        (_, numbers: string) => numbers.replace(/§?(\d+)/gu, "L$1"),
      )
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
    return { minutes: named.toLowerCase() === "noon" ? 720 : 0, half: true };
  if (half) {
    const afternoon = half.toLowerCase() === "p" ? 720 : 0;
    return {
      minutes: (Number(h12) % 12) * 60 + Number(m12 ?? 0) + afternoon,
      half: true,
    };
  }
  const hour = Number(h24);
  const at = hour * 60 + Number(m24);
  return hour >= 1 && hour <= 12
    ? { minutes: at % 720, half: false }
    : { minutes: at, half: true };
}

/** Web addresses, mail addresses and bare domains, matched whole. */
const linkPattern =
  /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+[^\s<>"')\].,;:]|[\p{L}\p{N}._+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+|(?<![\p{L}\p{N}.@-])(?:[\p{L}\p{N}-]+\.)+(?:com|org|net|io|co|uk|edu|gov|app|dev|au|ca|de|nz|ie|info)(?![\p{L}\p{N}-])(?:\/[^\s<>"')\]]*[^\s<>"')\].,;:])?/giu;
const linkValue = (link: string) =>
  link
    .toLowerCase()
    .replace(/^(?:https?:\/\/)?(?:www\.)?/u, "")
    .replace(/\/+$/u, "");

const TOKEN = /§?[\p{L}\p{N}]+(?:[-._/:'][\p{L}\p{N}]+)*/gu;

/** The parts of an identifier: split at separators and where letters meet digits, without a plural "s". */
export function codeParts(code: string): string[] {
  const parts = code.toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];
  if (parts.at(-1) === "s" && /\d$/u.test(parts.at(-2) ?? "")) parts.pop();
  return parts;
}

/** A figure with what is written against it: "8mm", "12C", "30-minute", "$20/hr", "1950s". */
const FIGURE =
  /^(\d+(?:\.\d+)?)(?:(k|M|bn)(?![\p{L}]))?(st|nd|rd|th)?(?:(-?)(\p{L}+?))?(?:-\p{L}+)*(?:\/\p{L}+)?$/u;

/** The unit written after or before the figure at `at`, when the figure does not carry one. */
function unitAround(text: string, at: number, end: number) {
  const before = /([$€£¥])\s?-?$/u.exec(text.slice(Math.max(0, at - 3), at));
  if (before) return { unit: before[1]!, end };
  const after =
    /^(?:\s?(%|°\s?[cf](?![\p{L}])|°|")|[\s-]{1,2}(\p{L}+)(?![\p{L}\p{N}]))/iu.exec(
      text.slice(end, end + 20),
    );
  const spelled = (after?.[1] ?? after?.[2])?.replace(/\s/u, "");
  // "in" is a preposition, and "a" an article, when spaced from a figure.
  if (!spelled || /^a$/iu.test(spelled)) return null;
  const unit = UNITS.get(spelled.toLowerCase());
  return unit ? { unit, end: end + after![0].length } : null;
}

const notCounted =
  "(?:of|and|or|to|in|on|at|for|by|from|with|is|are|was|were|the|a|an|per|each|more|less|plus|minus|as|this|its|his|has|does|yes|before|after)\\b";
/** What a figure counts, one describing word allowed between: "40 chairs", "3 new guests". */
const counting = new RegExp(
  `^[\\s-]+(?:(?!${notCounted})\\p{L}+[\\s-]+)?(?!${notCounted})(\\p{L}{2,}s|people|men|women|children)(?![\\p{L}'])`,
  "iu",
);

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
  ): Atom[] => {
    const sign =
      text[at - 1] === "-" && !/[\p{L}\p{N}]/u.test(text[at - 2] ?? " ")
        ? -1
        : 1;
    const around = unit ? null : unitAround(text, sign < 0 ? at - 1 : at, end);
    let measure = unit ?? around?.unit ?? null;
    // A year is not a count of what follows it.
    const counted =
      !measure && !(value >= 1900 && value <= 2100)
        ? counting.exec(text.slice(end, end + 40))?.[1]?.toLowerCase()
        : undefined;
    // "3 full weeks" counts weeks.
    measure ??= UNITS.get(counted ?? "") ?? null;
    return [
      {
        ...whole,
        ...(around ? { through: around.end } : {}),
        kind: "number",
        value: sign * value * scaleAfter(text, end),
        unit: measure,
        noun: !measure && !!counted,
        worded,
        ordinal,
      },
    ];
  };
  // A multiplier: "x24".
  const times = /^x(\d+)$/iu.exec(bare);
  if (times) return number(Number(times[1]), null);
  // Phone numbers, addresses, versions and leading zeros count only whole.
  if (/^0\d+$/u.test(bare)) return code();
  if (/^\d+(?:[-._/:]\d+)+$/u.test(bare)) {
    const version = /\b(?:version|v|release|firmware|rev)\.?\s*$/iu.test(
      text.slice(Math.max(0, at - 12), at),
    );
    return /^\d+\.\d+$/u.test(bare) && !version
      ? number(Number(bare), null)
      : code();
  }
  const m = FIGURE.exec(bare);
  if (!m) return code();
  const [, digits, scale, ordinal, hyphen, suffix] = m;
  const value = Number(digits) * (scale ? SCALES[scale.toLowerCase()]! : 1);
  if (!suffix) return number(value, null, !!ordinal);
  // "1950s".
  if (suffix === "s" && /^(?:19|20)\d\d$/u.test(digits!))
    return number(value, null);
  const unit = UNITS.get(suffix.toLowerCase());
  // A single capital makes a gate or seat unless the note writes that number with that unit.
  if (!hyphen && /^\p{Lu}$/u.test(suffix))
    return code(unit ? { value, unit } : undefined);
  if (unit) return number(value, unit);
  return hyphen ? number(value, null) : code();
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
  (!/\b(?:Dr|Mr|Mrs|Ms|St|Prof)\.\s+$/u.test(text.slice(0, at)) &&
    /(?:^|[.!?;]["”')]*\s+|\n)\s*["“'([\-*•]*$/u.test(
      text.slice(Math.max(0, at - 8), at),
    )) ||
  /^\s*["“'([\-*•]*$/u.test(text.slice(0, at));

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
    value: linkValue(m[0]),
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
  let measured = 0;
  for (const m of rest.matchAll(TOKEN)) {
    const token = m[0];
    const place = m.index;
    // "GB" after "16" is its unit.
    if (place < measured) continue;
    if (/\d/u.test(token)) {
      const found = figure(text, token, place);
      out.push(...found);
      measured = found[0]!.through ?? 0;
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
