/**
 * The one check on an answer sentence: every identifier, proper name, date and number (with its unit) it
 * states must be written in the passages it cites, or be worked out by the server from what they write.
 * Connecting prose is not judged.
 */
import { checkCalc } from "./calc";
import { calendarNote, near } from "./calendar";
import { everyday } from "./everyday";
import { history } from "./owner-control";
import { unreferenced } from "./readable";
import { contentWords, DAY, WEEKDAYS, type Line } from "./text";
import {
  atoms,
  bareWord,
  isMoney,
  measured,
  normalise,
  sameUnit,
  weekdayOf,
  type Atom,
  type Day,
} from "./values";

type NumberAtom = Extract<Atom, { kind: "number" }>;
type WordAtom = Extract<Atom, { kind: "word" }>;

/** A sentence of a passage with what it writes. */
interface Read {
  line: Line;
  text: string;
  atoms: Atom[];
}

const reading = new WeakMap<Line, Read>();
function readLine(line: Line): Read {
  let read = reading.get(line);
  if (!read) {
    const text = normalise(line.text);
    reading.set(line, (read = { line, text, atoms: atoms(text) }));
  }
  return read;
}

const utc = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`);
const dateIn = (year: number, { month, day }: Day) =>
  new Date(Date.UTC(year, month - 1, day));
const sameDay = (date: Date, day: Day) =>
  date.getUTCMonth() + 1 === day.month &&
  date.getUTCDate() === day.day &&
  (!day.year || date.getUTCFullYear() === day.year);

/** The years "last year", "this year" and "next year" name, counted from the day of saving. */
function yearsNamed(line: Line) {
  const saved = utc(line.savedAt).getUTCFullYear();
  return [...line.text.matchAll(/\b(last|this|next) year\b/giu)].map(
    ([, which]) =>
      saved + ["last", "this", "next"].indexOf(which!.toLowerCase()) - 1,
  );
}

/** "Thu 19th": the day nearest the day of saving that is both. */
function namedDays(line: Line): Date[] {
  const saved = utc(line.savedAt);
  const distance = (d: Date) => Math.abs(d.getTime() - saved.getTime());
  return [
    ...line.text.matchAll(
      /\b((?:sun|mon|tue|wed|thu|fri|sat)[a-z]*),?\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/giu,
    ),
  ].flatMap(([, weekday, date]) =>
    Array.from(
      { length: 121 },
      (_, i) => new Date(saved.getTime() + (i - 60) * DAY),
    )
      .filter(
        (d) =>
          d.getUTCDate() === Number(date) &&
          WEEKDAYS[d.getUTCDay()]!.toLowerCase().startsWith(
            weekday!.slice(0, 3).toLowerCase(),
          ),
      )
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, 1),
  );
}

/** The calendar days a sentence writes or the calendar settles, apart from the day it was saved. */
function daysOf({ line, atoms }: Read): Date[] {
  const written = atoms.flatMap((atom) => {
    if (atom.kind !== "date") return [];
    if (atom.year) return [dateIn(atom.year, atom)];
    const named = yearsNamed(line);
    if (named.length) return named.map((year) => dateIn(year, atom));
    const settled = near(atom.month - 1, atom.day, utc(line.savedAt));
    return settled ? [settled] : [];
  });
  return [
    ...line.dates,
    ...calendarNote(line.text, line.savedAt.slice(0, 10), false).dates,
    ...namedDays(line),
    ...written,
  ];
}

/** The weekdays a text names, with those between the ends of "Tues-Fri". */
function weekdaysNamed(text: string) {
  const out = new Set<number>();
  for (const [token] of text.matchAll(/\p{L}+/gu))
    if (weekdayOf(token) >= 0) out.add(weekdayOf(token));
  for (const [, from, to] of text.matchAll(
    /\b([a-z]+)\s*(?:-|to|through|thru)\s*([a-z]+)\b/giu,
  )) {
    const first = weekdayOf(from!);
    const last = weekdayOf(to!);
    if (first < 0 || last < 0) continue;
    for (let day = first; day !== last; day = (day + 1) % 7) out.add(day);
  }
  return out;
}

/** An identifier's text with hard separators, soft ones (spaces) and everything else told apart. */
const canonical = (text: string) =>
  text
    .toLowerCase()
    .replace(/[-._/:]+/gu, "·")
    .replace(/\s+/gu, "_")
    .replace(/[^\p{L}\p{N}·_]+/gu, "|");

/** Whether canonical text writes these parts as one whole identifier. */
function writes(codes: string, parts: string[]) {
  const digits = (p: string | undefined) => /^\p{N}/u.test(p ?? "");
  const pattern = parts
    .map((part, i) =>
      i === 0
        ? part
        : `${digits(part) && digits(parts[i - 1]) ? "[·_]" : "[·_]?"}${part}`,
    )
    .join("");
  return new RegExp(
    `(?<![\\p{L}\\p{N}]|\\p{N}·)${pattern}(?![\\p{L}\\p{N}]|·\\p{N})`,
    "u",
  ).test(codes);
}

/** A list of cited sentences, as the values they hold. */
function passageOf(reads: Read[], supporting: Set<Line>) {
  const all = reads.flatMap((r) => r.atoms);
  const known = reads.flatMap(daysOf);
  // Only the day of a sentence that bears on the claim dates it, and none when an edit hides it.
  const bearing = reads.filter((r) => supporting.has(r.line));
  const hidden = new Set(
    bearing.filter((r) => r.line.changed).map((r) => r.line.note),
  );
  const saved = bearing
    .filter((r) => !hidden.has(r.line.note))
    .map((r) => utc(r.line.savedAt));
  const numbers: Array<{ value: number; unit: string | null }> = [];
  const times = new Set<number>();
  const lengths = new Set<number>();
  const words = new Set<string>();
  const plain = new Set<string>();
  const capitals = new Set<string>();
  const months = new Set<number>();
  for (const { text, atoms } of reads) {
    for (const atom of atoms) {
      if (atom.kind === "number") {
        numbers.push(atom);
        if (atom.unit === "min") lengths.add(atom.value);
        if (atom.unit === "h") lengths.add(atom.value * 60);
        const hour = atom.value;
        if (
          Number.isInteger(hour) &&
          hour >= 1 &&
          hour <= 12 &&
          !atom.unit &&
          /\b(?:at|by|till|until|from|to)\s+§?$/iu.test(text.slice(0, atom.at))
        )
          for (const at of [hour * 60, (hour * 60 + 720) % 1440]) times.add(at);
      } else if (atom.kind === "code") {
        // "-18C" may be a temperature as well as a label.
        if (atom.alt)
          numbers.push({
            ...atom.alt,
            value: text[atom.at - 1] === "-" ? -atom.alt.value : atom.alt.value,
          });
        // Digit-only groups also count as figures: "60/40", "2-3".
        if (atom.parts.length > 1 && atom.parts.every((p) => /^\d+$/u.test(p)))
          for (const part of atom.parts)
            numbers.push({ value: Number(part), unit: null });
      } else if (atom.kind === "time") {
        atom.minutes.forEach((m) => times.add(m));
        if (!atom.half) lengths.add(atom.minutes[0]!);
      } else if (atom.kind === "duration") lengths.add(atom.minutes);
      else if (atom.kind === "month") months.add(atom.month);
    }
    for (const [token] of text.matchAll(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu)) {
      words.add(bareWord(token));
      if (/^\p{Ll}/u.test(token)) plain.add(bareWord(token));
      if (/^\p{Lu}$/u.test(token) && !/^[AI]$/u.test(token))
        capitals.add(token);
    }
    for (const [, letter] of text.matchAll(
      /(?<=[\p{L}\p{N},]\s)(A)(?![\p{L}\p{N}])/gu,
    ))
      capitals.add(letter!);
  }
  const days = all.filter((a) => a.kind === "date");
  const dates = [...known, ...saved];
  dates.forEach((d) => months.add(d.getUTCMonth() + 1));
  days.forEach((d) => months.add(d.month));
  const raw = reads.map((r) => r.text).join(" | ");
  return {
    numbers,
    times,
    lengths,
    words,
    plain,
    capitals,
    months,
    days,
    /** Every day written, settled or saved on. */
    dates,
    weekdays: new Set([
      ...weekdaysNamed(raw),
      ...known.map((d) => d.getUTCDay()),
    ]),
    years: new Set([
      ...dates.map((d) => d.getUTCFullYear()),
      ...reads.flatMap((r) => yearsNamed(r.line)),
    ]),
    raw: raw.toLowerCase(),
    codes: canonical(raw),
  };
}
type Passage = ReturnType<typeof passageOf>;

/** What the server worked out from a stated calculation over the passage's values. */
interface Worked {
  values: number[];
  times: number[];
  amounts: Array<{ value: number; unit: string }>;
  dates: Date[];
}

/** Years, months and days from one date to a later one. */
function between(from: Date, to: Date): [number, number, number] {
  let months =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 +
    to.getUTCMonth() -
    from.getUTCMonth();
  /** `from` moved on by whole months, held within the month it lands in. */
  const after = (count: number) => {
    const date = new Date(from);
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + count);
    const last = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(from.getUTCDate(), last));
    return date;
  };
  if (after(months) > to) months--;
  const rest = Math.round((to.getTime() - after(months).getTime()) / DAY);
  return [Math.floor(months / 12), months % 12, rest];
}

function moved(from: Date, count: number, unit: string) {
  const date = new Date(from);
  if (unit === "day") date.setUTCDate(date.getUTCDate() + count);
  else if (unit === "wk") date.setUTCDate(date.getUTCDate() + 7 * count);
  else if (unit === "month") date.setUTCMonth(date.getUTCMonth() + count);
  else date.setUTCFullYear(date.getUTCFullYear() + count);
  return date;
}

/** "2025-08-04 - 2025-06-09 = …" or "Aug 27, 2025 + 12 months = …", worked out by the server. */
function dateSum(expression: string, passage: Passage, worked: Worked) {
  const parts = atoms(normalise(expression));
  const operands = parts.flatMap((a) => (a.kind === "date" ? [a] : []));
  const found = operands.flatMap(
    (day) => passage.dates.find((d) => sameDay(d, day)) ?? [],
  );
  if (!found.length || found.length !== operands.length) return;
  if (found.length === 2) {
    const [from, to] = [...found].sort((a, b) => a.getTime() - b.getTime());
    const days = Math.round((to!.getTime() - from!.getTime()) / DAY);
    const [years, months, rest] = between(from!, to!);
    const add = (value: number, unit: string) =>
      worked.amounts.push({ value, unit });
    add(days, "day");
    if (days % 7 === 0) add(days / 7, "wk");
    add(years, "yr");
    add(months, "month");
    add(years * 12 + months, "month");
    add(rest, "day");
    return;
  }
  for (const atom of parts) {
    if (
      atom.kind !== "number" ||
      !/^(?:day|wk|month|yr)$/u.test(atom.unit ?? "") ||
      !passage.numbers.some(
        (n) => n.value === atom.value && sameUnit(n.unit, atom.unit),
      )
    )
      continue;
    const sign = /-\s*§?\d+\s*\p{L}+\s*$/u.test(expression) ? -1 : 1;
    worked.dates.push(moved(found[0]!, sign * atom.value, atom.unit!));
  }
}

const SCALE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
};
/** Sums written inside the sentence itself, such as "1200 - 850 = 350". */
const inlineSum =
  /\$?\d[\d,.]*(?:\s*[-+*x×÷]\s*\$?\d[\d,.]*%?)+\s*=\s*\$?\d[\d,.]*\d/gu;
const clockText = String.raw`\d{1,2}(?::\d\d)?\s?[ap]\.?m\.?|\d{1,2}:\d\d`;
const spanOfTime = new RegExp(
  String.raw`(${clockText})\s+to\s+(${clockText})\s*=`,
  "giu",
);
const arithmetic = (calc: string, sentence: string) =>
  [unreferenced(calc), ...(sentence.match(inlineSum) ?? [])]
    .filter(Boolean)
    .map((part) =>
      part
        .normalize("NFKC")
        .replace(/[\u2010-\u2015\u2212]/gu, "-")
        .replace(/(\d),(?=\d{3}(?!\d))/gu, "$1")
        .replace(/(\d)(?:st|nd|rd|th)\b/giu, "$1")
        .replace(
          /(\d+(?:\.\d+)?)\s?(k|thousand|million|billion)\b/giu,
          (_, n: string, scale: string) =>
            String(Math.round(Number(n) * SCALE[scale.toLowerCase()]!)),
        )
        .replace(spanOfTime, "$2 - $1 =")
        // A duration is read as h:mm.
        .replace(
          /(\d{1,3})\s?(?:hours?|hrs?|h)\s?(?:and\s+)?([0-5]?\d)\s?(?:minutes?|mins?|m)?(?![\p{L}\p{N}])/giu,
          (_, h: string, m: string) => `${h}:${m.padStart(2, "0")}`,
        ),
    )
    .join("; ");

/** A plain sum adds like to like: never days to chairs or hours to money. */
function likeKinds(segment: string, passage: Passage) {
  if (/[*×÷%/]|\d\s*x\s*\d/u.test(segment)) return true;
  const operands = segment.split("=")[0]!.match(/(?<![\d:])\d+(?:\.\d+)?/gu);
  let kinds: Set<string> | undefined;
  for (const operand of operands ?? []) {
    const own = passage.numbers
      .filter((n) => n.value === Number(operand))
      .map((n) => (measured(n.unit) ? n.unit! : "plain"));
    if (!own.length) continue;
    kinds = new Set(kinds ? own.filter((k) => kinds!.has(k)) : own);
    if (!kinds.size) return false;
  }
  return true;
}

/** Numbers that convert between units, usable only where the passage speaks of them. */
const CONVERSIONS: Array<[number, RegExp]> = [
  [100, /%|percent/u],
  [60, /\b(?:hours?|hrs?|h|min(?:ute)?s?)\b|\d[hm]/u],
  [24, /\b(?:days?|hours?)\b/u],
  [7, /\b(?:days?|weeks?|wks?)\b/u],
  [12, /\b(?:months?|mo|years?|yrs?)\b/u],
  [52, /\b(?:weeks?|years?)\b/u],
  [365, /\b(?:days?|years?)\b/u],
];

function workOut(calc: string, sentence: string, passage: Passage): Worked {
  const worked: Worked = { values: [], times: [], amounts: [], dates: [] };
  const plain: string[] = [];
  for (const segment of arithmetic(calc, sentence).split(
    /;|\n|,(?!\s?\d)|\bthen\b/iu,
  )) {
    const sides = segment.split("=");
    if (atoms(normalise(sides[0]!)).some((a) => a.kind === "date"))
      dateSum(sides[0]!, passage, worked);
    else if (likeKinds(segment, passage)) plain.push(segment);
  }
  const has = (value: number) =>
    passage.numbers.some((n) => Math.abs(n.value - value) < 1e-6);
  const sum = plain.join("; ");
  const figures = passage.numbers.map((n) => n.value);
  const result = checkCalc(
    sum,
    ({ value, time }) =>
      time
        ? passage.times.has(value) || passage.lengths.has(value)
        : has(value) ||
          passage.lengths.has(value) ||
          passage.years.has(value) ||
          // 0.15 for 15%.
          (value > 0 && value < 1 && has(Math.round(value * 1e4) / 100)),
    new Set(
      CONVERSIONS.filter(([, said]) => said.test(passage.raw)).map(
        ([constant]) => constant,
      ),
    ),
    // A plain addition takes a figure no more often than the notes write it: "$40 + $40" needs two.
    /[-*/×÷%]/u.test(sum)
      ? undefined
      : (value) => Math.max(1, figures.filter((f) => f === value).length),
  );
  if (result !== "wrong") {
    worked.values = result.values;
    worked.times = result.times;
  }
  return worked;
}

/** Words around names that are never facts. */
const titles = new Set(
  "a an the i it he she they we you no yes and or but of in on at for to mr mrs ms dr st mt ok tv id ip url am pm".split(
    " ",
  ),
);

/**
 * A numbered label such as "L2" that the question names and some note writes, where the cited passage
 * names no other of its kind: it is what was asked about, not a claim of its own.
 */
function carried(parts: string[], sentence: Sentence) {
  const [prefix, number] = parts;
  if (
    parts.length !== 2 ||
    !/^\p{L}+$/u.test(prefix!) ||
    !/^\d+$/u.test(number!)
  )
    return false;
  const other = new RegExp(`(?<![\\p{L}\\p{N}])${prefix}[·_]?\\p{N}`, "u");
  return (
    writes(sentence.question, parts) &&
    writes(sentence.notes, parts) &&
    !other.test(sentence.passage.codes)
  );
}

/** A sentence being checked. */
interface Sentence {
  text: string;
  passage: Passage;
  worked: Worked;
  /** Words some supplied note writes in lower case, and words they only ever capitalise. */
  lower: Set<string>;
  names: Set<string>;
  /** The identifiers of the question and of all supplied notes. */
  question: string;
  notes: string;
}

const near2 = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** "two changes: a drop baffle and a gap", "the two shows": a count the sentence itself makes good. */
function counted(atom: NumberAtom, text: string) {
  if (!atom.worded || atom.value > 10) return false;
  // "the two shows", "the last four digits".
  if (
    /\b(?:the|these|those|both)\s+(?:(?:last|first)\s+)?§?$/iu.test(
      text.slice(0, atom.at),
    )
  )
    return true;
  const list = /:\s*([^.!?]+)/u.exec(text.slice(atom.at))?.[1];
  return list?.split(/,\s*(?:and\s+)?|;|\band\b/u).length === atom.value;
}

function holdsNumber(atom: NumberAtom, sentence: Sentence) {
  const { passage, worked, text } = sentence;
  const { value, unit } = atom;
  const equal = (n: { value: number; unit: string | null }) =>
    near2(n.value, value) && sameUnit(unit, n.unit);
  if (passage.numbers.some(equal) || worked.amounts.some(equal)) return true;
  if (worked.values.some((v) => near2(v, value))) return true;
  const minutes = unit === "min" ? value : unit === "h" ? value * 60 : null;
  if (
    minutes !== null &&
    (passage.lengths.has(minutes) || worked.times.includes(minutes))
  )
    return true;
  if (!unit && passage.years.has(value)) return true;
  if (atom.ordinal && passage.dates.some((d) => d.getUTCDate() === value))
    return true;
  return !isMoney(unit) && counted(atom, text);
}

function holdsDate(day: Day, { passage, worked }: Sentence) {
  const dates = [...passage.dates, ...worked.dates];
  return (
    dates.some((d) => sameDay(d, day)) ||
    (!day.year &&
      passage.days.some((d) => d.month === day.month && d.day === day.day))
  );
}

/** A weekday beside a date must be that date's; alone, one the passage names or a written day falls on. */
function holdsWeekday(
  weekday: number,
  beside: Day | undefined,
  sentence: Sentence,
) {
  const { passage, worked } = sentence;
  if (!beside) return passage.weekdays.has(weekday);
  return [...passage.dates, ...worked.dates].some(
    (d) => sameDay(d, beside) && d.getUTCDay() === weekday,
  );
}

function holdsPart(part: string, sentence: Sentence) {
  const { words, plain, dates } = sentence.passage;
  if (words.has(part)) return true;
  // Plurals only of ordinary words: "Roberts" is not "Robert".
  if (
    plain.has(`${part}s`) ||
    (part.endsWith("s") && plain.has(part.slice(0, -1)))
  )
    return true;
  return (
    part === "christmas" &&
    dates.some((d) => d.getUTCMonth() === 11 && d.getUTCDate() >= 18)
  );
}

const isEveryday = (part: string, lower: Set<string>) =>
  ["", "s", "es", "d", "ed", "ing", "ly", "ied"].some((suffix) => {
    if (!part.endsWith(suffix)) return false;
    const stem = part.slice(0, part.length - suffix.length);
    // "applied" is "apply" and "splitting" is "split".
    return [
      suffix === "ied" ? `${stem}y` : stem,
      stem.replace(/(.)\1$/u, "$1"),
    ].some((word) => everyday.has(word) || lower.has(word));
  });

/** The names a word states that the passage does not write. */
function missingNames(atom: WordAtom, sentence: Sentence) {
  const { text, opens } = atom;
  const capital = /^\p{Lu}/u.test(text);
  // A script without capitals cannot tell a name from a word, so it must be in the passage.
  if (/^\p{Lo}/u.test(text))
    return sentence.passage.raw.includes(text) ? [] : [text];
  if (/^\p{L}$/u.test(text))
    return !capital ||
      opens ||
      text === "I" ||
      sentence.passage.capitals.has(text)
      ? []
      : [text];
  return bareWord(text)
    .split(/[-._/:']/u)
    .filter((part) => part.length > 1 && !titles.has(part))
    .filter((part) =>
      capital
        ? !(opens && isEveryday(part, sentence.lower))
        : sentence.names.has(part),
    )
    .filter((part) => !holdsPart(part, sentence));
}

/** What one atom of the sentence states that the passage does not hold. */
function missingFrom(
  atom: Atom,
  beside: Day | undefined,
  sentence: Sentence,
): string[] {
  const { passage, worked } = sentence;
  const unless = (held: boolean) => (held ? [] : [atom.text]);
  switch (atom.kind) {
    case "number":
      return unless(holdsNumber(atom, sentence));
    case "date":
      return unless(holdsDate(atom, sentence));
    case "weekday":
      return unless(holdsWeekday(atom.day, beside, sentence));
    case "month":
      return unless(passage.months.has(atom.month));
    case "time":
      return unless(
        atom.minutes.some(
          (m) =>
            passage.times.has(m) ||
            (!atom.half &&
              (passage.lengths.has(m) || worked.times.includes(m))),
        ),
      );
    case "duration":
      return unless(
        passage.lengths.has(atom.minutes) ||
          worked.times.includes(atom.minutes),
      );
    case "link":
      return unless(passage.raw.includes(atom.value));
    case "code": {
      const [last, ...head] = [...atom.parts].reverse();
      const short =
        // "16x25x4 ... NOT x1" also writes 16x25x1.
        /^\d+(?:x\d+)+$/iu.test(atom.text) &&
        new RegExp(`(?<![\\p{L}\\p{N}])x${last}(?![\\p{L}\\p{N}])`, "u").test(
          passage.raw,
        ) &&
        new RegExp(
          `(?<![\\p{L}\\p{N}])${head
            .reverse()
            .filter((p) => p !== "x")
            .join("x")}x\\d`,
          "u",
        ).test(passage.raw);
      return unless(
        writes(passage.codes, atom.parts) ||
          short ||
          carried(atom.parts, sentence) ||
          passage.numbers.some(
            (n) => n.value === atom.alt?.value && n.unit === atom.alt?.unit,
          ),
      );
    }
    case "word":
      return missingNames(atom, sentence);
  }
}

const overlap = (a: Set<string>, text: string) =>
  [...contentWords(text)].filter((w) => a.has(w)).length;

/** Per cited note, the sentences that share most with the claim; all of them when none does. */
function bearing(claim: string, cited: Line[]) {
  const words = contentWords(claim);
  const out = new Set<Line>();
  for (const note of new Set(cited.map((l) => l.note))) {
    const own = cited.filter((l) => l.note === note);
    const scores = own.map((l) => overlap(words, l.text));
    const best = Math.max(...scores);
    own.filter((_, i) => scores[i] === best).forEach((l) => out.add(l));
  }
  return out;
}

/** What kind of value an atom is, and which, to see a correction replace one with another. */
function kindOf(atom: Atom): [kind: string, value: string] | null {
  if (atom.kind === "number")
    return [
      `n${isMoney(atom.unit) ? "$" : (atom.unit ?? "")}`,
      `${atom.value}`,
    ];
  if (atom.kind === "date") return ["date", `${atom.month}-${atom.day}`];
  if (atom.kind === "time") return ["time", `${atom.minutes[0]}`];
  if (atom.kind === "weekday") return ["day", `${atom.day}`];
  if (atom.kind === "code") return ["code", atom.parts.join(" ")];
  if (atom.kind !== "word" || !/^\p{Lu}/u.test(atom.text)) return null;
  const word = bareWord(atom.text);
  return everyday.has(word) && !/^\p{Lu}$/u.test(atom.text)
    ? null
    : ["name", word];
}

/**
 * A cited sentence without the values the owner's correction of its note writes differently: they are no
 * longer current.
 */
function current(read: Read, corrections: Read[]): Read {
  const words = contentWords(read.line.text);
  const stands = new Map<string, Set<string>>();
  for (const correction of corrections) {
    if (
      correction.line.note !== read.line.note ||
      !overlap(words, correction.line.text)
    )
      continue;
    for (const atom of correction.atoms) {
      const kind = kindOf(atom);
      if (kind)
        stands.set(kind[0], (stands.get(kind[0]) ?? new Set()).add(kind[1]));
    }
  }
  if (!stands.size) return read;
  const gone: Atom[] = [];
  const kept = read.atoms.filter((atom) => {
    const kind = kindOf(atom);
    const replaced =
      !!kind && !!stands.get(kind[0]) && !stands.get(kind[0])!.has(kind[1]);
    if (replaced) gone.push(atom);
    return !replaced;
  });
  // Blanked in the text too, so no other reader of the passage finds them.
  const text = gone.reduce(
    (value, atom) =>
      value.slice(0, atom.at) +
      " ".repeat(atom.text.length) +
      value.slice(atom.at + atom.text.length),
    read.text,
  );
  return { ...read, text, atoms: kept };
}

export interface Checked {
  /**
   * Values the cited passages do not hold. Note text: for the benchmark and tests only, never a response
   * or a log.
   */
  missing: string[];
  /** The cited sentences that hold the claim's values or bear most on it. */
  lines: Line[];
}

/** Checks sentences of one claim against the sentences of the notes it cites. */
export function checker(
  cited: Line[],
  supplied: Line[],
  calc: string,
  question = "",
) {
  const lower = new Set<string>();
  const capital = new Set<string>();
  for (const { text } of supplied) {
    for (const atom of readLine({ ...supplied[0]!, text }).atoms) {
      if (atom.kind !== "word") continue;
      if (/^\p{Ll}/u.test(atom.text)) lower.add(bareWord(atom.text));
      else if (!atom.opens) capital.add(bareWord(atom.text));
    }
  }
  const names = new Set(
    [...capital].filter((w) => !lower.has(w) && !everyday.has(w)),
  );
  const asked = canonical(normalise(question));
  const notes = canonical(supplied.map((l) => readLine(l).text).join(" | "));
  return (claim: string): Checked => {
    const past = history.test(claim);
    const lines = past
      ? cited
      : cited.filter((l) => l.label !== "marked outdated by owner");
    const all = lines.map(readLine);
    const corrections = all.filter((r) => r.line.label === "owner correction");
    const reads = past
      ? all
      : all.map((r) =>
          r.line.label === "owner correction" ? r : current(r, corrections),
        );
    const supporting = bearing(claim, lines);
    const passage = passageOf(reads, supporting);
    const text = normalise(
      claim.replace(
        // "7200 seconds (2 hours)" states one figure.
        /\b(\d+(?:\.\d+)?)\s*(seconds?|minutes?|hours?)\s*\((\d+(?:\.\d+)?)\s*(seconds?|minutes?|hours?)\)/giu,
        (all: string, a: string, from: string, b: string, to: string) => {
          const size = (u: string) => ({ s: 1, m: 60, h: 3600 })[u[0] as "s"];
          return Number(a) * size(from) === Number(b) * size(to)
            ? `${a} ${from}`
            : all;
        },
      ),
      true,
    );
    const sentence: Sentence = {
      text,
      passage,
      worked: workOut(calc, claim, passage),
      lower,
      names,
      question: asked,
      notes,
    };
    const stated = atoms(text);
    /** The date written right beside a weekday. */
    const beside = (i: number) =>
      [stated[i - 1], stated[i + 1]].find(
        (other): other is Extract<Atom, { kind: "date" }> =>
          other?.kind === "date" &&
          /^[\s,(]*(?:the\s+)?$/u.test(
            other.at < stated[i]!.at
              ? text.slice(other.at + other.text.length, stated[i]!.at)
              : text.slice(stated[i]!.at + stated[i]!.text.length, other.at),
          ),
      );
    const missing = stated.flatMap((atom, i) =>
      missingFrom(atom, beside(i), sentence),
    );
    // Shown with the claim: what holds one of its values, what bears most on it, and corrections.
    const values = stated.filter(
      (a) => a.kind !== "word" || /^\p{Lu}/u.test(a.text),
    );
    const holds = (read: Read, atom: Atom) => {
      const own = { ...sentence, passage: passageOf([read], new Set()) };
      return (
        !missingFrom(atom, undefined, own).length &&
        (atom.kind !== "word" || own.passage.words.has(bareWord(atom.text)))
      );
    };
    const words = contentWords(claim);
    const shown = new Set(
      reads.filter(
        (r) =>
          r.line.label === "owner correction" ||
          (supporting.has(r.line) && overlap(words, r.line.text)),
      ),
    );
    for (const atom of values) {
      if (atom.kind === "word" && atom.opens) continue;
      if ([...shown].some((read) => holds(read, atom))) continue;
      const found = reads.find((read) => holds(read, atom));
      if (found) shown.add(found);
    }
    return {
      missing: [...new Set(missing)],
      lines: (shown.size ? reads.filter((r) => shown.has(r)) : reads).map(
        (r) => r.line,
      ),
    };
  };
}
