/** What the server works out from a stated calculation, and how lengths of time and units compare. */
import { checkCalc } from "./calc";
import { unreferenced } from "./readable";
import type { Passage } from "./support";
import { DAY } from "./text";
import {
  atoms,
  isMoney,
  normalise,
  sameUnit,
  type Atom,
  type Day,
} from "./values";

export type Figure = Pick<
  Extract<Atom, { kind: "number" }>,
  "value" | "unit" | "noun"
> & {
  /** Says which or when rather than how much: a date, an hour, a room number. */
  labelled?: boolean;
};

export const sameDay = (date: Date, day: Day) =>
  date.getUTCMonth() + 1 === day.month &&
  date.getUTCDate() === day.day &&
  (!day.year || date.getUTCFullYear() === day.year);

const spanUnits: Record<string, [string, number]> = {
  s: ["s", 1],
  min: ["s", 60],
  h: ["s", 3600],
  day: ["s", 86400],
  wk: ["s", 604800],
  month: ["m", 1],
  yr: ["m", 12],
};
/** A length of time in one measure, so that 14 days is 2 weeks and 90 min is 1.5 hours. */
export function span({ value, unit }: Figure) {
  const size = spanUnits[unit ?? ""];
  return size ? `${size[0]}${Math.round(value * size[1])}` : null;
}

/**
 * Whether a note's figure can be the claim's: a unit or currency needs the same one (or none, except a
 * percentage), and a counted noun never stands for a unit, nor a unit for a noun.
 */
export const fits = (claim: Figure, note: Figure) =>
  claim.unit
    ? note.unit
      ? sameUnit(claim.unit, note.unit)
      : !note.noun && !note.labelled && claim.unit !== "%"
    : !claim.noun || !note.unit;

/** What the server worked out from a stated calculation over the passage's values. */
export interface Worked {
  values: number[];
  times: number[];
  amounts: Array<{ value: number; unit: string }>;
  dates: Date[];
  /** What the figures of its sums were: "$", another unit, or "noun". */
  kinds: Set<string>;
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
      !passage.numbers.some((n) => n.value === atom.value && fits(atom, n))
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

/** What the passage writes one operand as: a unit, currency, "noun" or "bare". */
function kindsOf(operand: number, passage: Passage): string[] {
  return passage.numbers
    .filter((n) => n.value === operand)
    .map((n) => n.unit ?? (n.noun ? "noun" : n.labelled ? "label" : "bare"));
}

/** A plain sum adds like to like: never days to chairs or hours to money. */
function likeKinds(segment: string, operands: number[], passage: Passage) {
  if (/[*×÷%/]|\d\s*x\s*\d/u.test(segment)) return true;
  let kinds: string[] | undefined;
  for (const operand of operands) {
    const own = kindsOf(operand, passage);
    // A figure the notes somewhere leave bare adds to anything.
    if (!own.length || own.includes("bare")) continue;
    kinds = kinds ? own.filter((k) => kinds!.includes(k)) : own;
    if (!kinds.length) return false;
  }
  return true;
}

export function workOut(
  calc: string,
  sentence: string,
  passage: Passage,
): Worked {
  const worked: Worked = {
    values: [],
    times: [],
    amounts: [],
    dates: [],
    kinds: new Set(),
  };
  const plain: string[] = [];
  for (const segment of arithmetic(calc, sentence).split(
    /;|\n|,(?!\s?\d)|\bthen\b/iu,
  )) {
    const left = segment.split("=")[0]!;
    if (atoms(normalise(left)).some((a) => a.kind === "date")) {
      dateSum(left, passage, worked);
      continue;
    }
    const operands = (left.match(/(?<![\d:])\d+(?:\.\d+)?/gu) ?? []).map(
      Number,
    );
    if (!likeKinds(segment, operands, passage)) continue;
    plain.push(segment);
    for (const operand of operands)
      kindsOf(operand, passage).forEach((k) => worked.kinds.add(k));
    if (/[%/÷]/u.test(segment)) worked.kinds.add("%");
  }
  const has = (value: number) =>
    passage.numbers.some((n) => Math.abs(n.value - value) < 1e-6);
  const sum = plain.join("; ");
  const figures = passage.numbers.map((n) => n.value);
  const lengths = (value: number) => passage.spans.has(`s${value * 60}`);
  const result = checkCalc(
    sum,
    ({ value, time }) =>
      time
        ? passage.times.has(value) || passage.clock.has(value) || lengths(value)
        : has(value) ||
          lengths(value) ||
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

/** A sum's result keeps its kind: money from money or a bare figure, a unit from that unit. */
export function ofKind({ unit, noun }: Figure, kinds: Set<string>) {
  const units = [...kinds].filter(
    (k) => !["noun", "bare", "label", "%"].includes(k),
  );
  if (unit === "%") return kinds.has("%");
  if (!unit) return !noun || !units.length || kinds.has("noun");
  if (isMoney(unit))
    return units.includes(unit) || (!units.length && kinds.has("bare"));
  // Years and lengths of time are operands of no written kind.
  if (!units.length) return true;
  const time = span({ value: 1, unit, noun }) !== null;
  return units.some((k) =>
    time ? span({ value: 1, unit: k, noun }) !== null : sameUnit(k, unit),
  );
}
