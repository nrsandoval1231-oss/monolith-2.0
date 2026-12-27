/** What a set of note sentences write, and what follows from it by calendar and clock alone. */
import { calendarNote } from "./calendar";
import {
  clock,
  clockPattern,
  DAY,
  MONTHS,
  normal,
  SMALL,
  supportSet,
  WEEKDAYS,
  type Line,
} from "./text";

/** A date as a text writes it, with or without its year. */
export interface Day {
  month: number;
  day: number;
  year?: number;
  text: string;
}

const month = `(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join("|")}|sept)`;
/** "July 12-25, 2026" and "Oct 9 to 19, 2026". */
const dayRangeInMonth = new RegExp(
  String.raw`\b(${month})\.?\s+(\d{1,2})\s*(?:-|to|through|until|and|&)\s*(\d{1,2})(?![\d:/%-]|\s*(?:[ap]\.?m\b|${month}))(,?\s+(?:19|20)\d\d\b)?`,
  "giu",
);
/** "Oct 9 to October 19, 2026": the year belongs to both ends. */
const yearForBoth = new RegExp(
  String.raw`\b(${month}\.?\s+\d{1,2})(\s*(?:-|to|through|until|and)\s*${month}\.?\s+\d{1,2},?\s+)((?:19|20)\d\d)\b`,
  "giu",
);
/** Every date of a range written out in full. */
export const spelledDates = (text: string) =>
  text
    .replace(
      dayRangeInMonth,
      (_, m: string, from: string, to: string, year = "") =>
        `${m} ${from}${year} to ${m} ${to}${year}`,
    )
    .replace(yearForBoth, "$1, $3$2$3");

/** ISO, "March 3 2026", "3rd of March" and "3/14". */
const datePattern = new RegExp(
  String.raw`\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(${month})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?![:/]\d|\s*(?:[ap]\.?m\b|%))(?:,?\s+((?:19|20)\d\d)\b)?|\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${month})\b(?:,?\s+((?:19|20)\d\d)\b)?|(?<![\d/.])(\d{1,2})\/(\d{1,2})(?:\/((?:20)?\d\d))?(?![\d/])`,
  "giu",
);

/** The dates a text writes. A bare "3/14" counts only where `slashes` is set: in notes, not in claims. */
export function daysIn(text: string, slashes: boolean): Day[] {
  return [...text.matchAll(datePattern)].flatMap((m) => {
    const name = m[4] ?? m[8];
    // "may 3 be moved" is not a date.
    if (name && /^(?:may|mar|march)$/u.test(name)) return [];
    if (m[10] && !slashes) return [];
    const byName = () =>
      MONTHS.findIndex((x) => x.startsWith(name!.slice(0, 3).toLowerCase())) +
      1;
    const monthOf = m[2] ? +m[2] : m[10] ? +m[10] : byName();
    const day = +(m[3] ?? m[5] ?? m[7] ?? m[11])!;
    const year = m[1] ?? m[6] ?? m[9] ?? m[12];
    if (monthOf < 1 || monthOf > 12 || day < 1 || day > 31) return [];
    return [
      {
        month: monthOf,
        day,
        ...(year ? { year: year.length === 2 ? 2000 + +year : +year } : {}),
        text: m[0],
      },
    ];
  });
}

const utc = (day: string) => new Date(day.slice(0, 10) + "T00:00:00Z");

/** Years, months and days from one date to a later one. */
export function between(from: Date, to: Date): [number, number, number] {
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

/** "12 months", "3-week". */
export const span = /(?<![\p{L}\p{N}.])(\d+)[\s-]*(day|week|month|year)s?\b/giu;
/** "1h52", "2 hours and 5 minutes". */
export const lasting =
  /(?<![\p{L}\p{N}:.])(\d{1,3})\s?(?:hours?|hrs?|h)\s?(?:and\s+)?([0-5]?\d)\s?(?:minutes?|mins?|m)?(?![\p{L}\p{N}])/giu;

/** "Thu 19th": the day nearest the day of saving that is both. */
function namedDay(weekday: string, date: number, saved: Date) {
  const distance = (d: Date) => Math.abs(d.getTime() - saved.getTime());
  return Array.from(
    { length: 121 },
    (_, i) => new Date(saved.getTime() + (i - 60) * DAY),
  )
    .filter(
      (d) =>
        d.getUTCDate() === date &&
        WEEKDAYS[d.getUTCDay()]!.toLowerCase().startsWith(
          weekday.toLowerCase(),
        ),
    )
    .sort((a, b) => distance(a) - distance(b))[0];
}

/** The years "last year", "this year" and "next year" name, counted from the day of saving. */
export function yearsNamed(line: Line) {
  const saved = utc(line.savedAt).getUTCFullYear();
  return [...line.text.matchAll(/\b(last|this|next) year\b/giu)].map(
    ([, which]) =>
      saved + ["last", "this", "next"].indexOf(which!.toLowerCase()) - 1,
  );
}

/** The calendar days a sentence writes or implies. */
function daysOf(line: Line): Date[] {
  const saved = utc(line.savedAt);
  const days = [
    ...line.dates,
    ...calendarNote(line.text, line.savedAt.slice(0, 10), false).dates,
  ];
  for (const [, weekday, date] of line.text.matchAll(
    /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/giu,
  )) {
    const found = namedDay(weekday!, +date!, saved);
    if (found) days.push(found);
  }
  for (const { month, day, year } of daysIn(
    normal(spelledDates(line.text)),
    true,
  )) {
    if (year) days.push(new Date(Date.UTC(year, month - 1, day)));
    else
      // Without a year: the one or two nearest the day of saving, and any the sentence names.
      days.push(
        ...yearsNamed(line).map(
          (named) => new Date(Date.UTC(named, month - 1, day)),
        ),
        ...[-1, 0, 1]
          .map(
            (offset) =>
              new Date(
                Date.UTC(saved.getUTCFullYear() + offset, month - 1, day),
              ),
          )
          .filter((d) => Math.abs(d.getTime() - saved.getTime()) <= 245 * DAY),
      );
  }
  return days;
}

/** A date moved forward or back: "recheck in 12 months", "3 weeks late". */
function moved(from: Date, count: number, unit: string) {
  const date = new Date(from);
  if (unit === "day") date.setUTCDate(date.getUTCDate() + count);
  else if (unit === "week") date.setUTCDate(date.getUTCDate() + 7 * count);
  else if (unit === "month") date.setUTCMonth(date.getUTCMonth() + count);
  else date.setUTCFullYear(date.getUTCFullYear() + count);
  return date;
}

/** Lengths of time the notes state, in minutes. */
function lengthsIn(plain: string) {
  const lengths = new Set<number>();
  for (const [, h, m] of plain.matchAll(lasting)) lengths.add(+h! * 60 + +m!);
  for (const [, m] of plain.matchAll(
    /(?<![\p{L}\p{N}.:])(\d{1,4})[\s-]?min(?:ute)?s?\b/giu,
  ))
    lengths.add(+m!);
  for (const [, h] of plain.matchAll(
    /(?<![\p{L}\p{N}.:])(\d{1,3}(?:\.\d+)?)[\s-]?(?:h|hrs?|hours?)\b/giu,
  ))
    lengths.add(+h! * 60);
  return lengths;
}

export function evidenceOf(lines: Line[], dated: Line[]) {
  const text = lines.map((l) => l.text).join("\n");
  const plain = normal(spelledDates(text));
  const support = supportSet([text]);
  const days = lines.flatMap(daysOf);
  // The day of saving dates what the claim cites, not a sentence an edit changed or added elsewhere.
  const saved = [
    ...new Set(
      dated.filter((l) => !l.changed).map((l) => l.savedAt.slice(0, 10)),
    ),
  ].map(utc);
  /** Every day the notes write, imply or were saved on. */
  const anchors = [...days, ...saved];
  // "two days later" counts as "2 days".
  const digits = plain.replace(/\b\p{L}+\b/gu, (word) => {
    const count = SMALL.indexOf(word.toLowerCase());
    return count > 0 ? String(count) : word;
  });
  const counted = [...digits.matchAll(span)]
    .slice(0, 12)
    .flatMap(([, count, unit]) =>
      anchors
        .slice(0, 40)
        .flatMap((from) =>
          [1, -1].map((sign) =>
            moved(from, sign * Number(count), unit!.toLowerCase()),
          ),
        ),
    );
  const times = new Set(support.times);
  for (const match of plain.matchAll(clockPattern))
    for (const at of clock(match)) times.add(at);
  return {
    text,
    plain,
    support,
    anchors,
    /** The years of those days and the ones the notes name from the day of saving. */
    years: new Set([
      ...anchors.map((d) => d.getUTCFullYear()),
      ...lines.flatMap(yearsNamed),
    ]),
    /** Days reached from an anchor by an interval the notes state. */
    moved: counted,
    times,
    lengths: lengthsIn(plain),
  };
}
export type Evidence = ReturnType<typeof evidenceOf>;

/** The weekdays a text names, with those between the ends of "Tues-Fri". */
export function weekdaysNamed(text: string) {
  const out = new Set<string>();
  const at = (word: string) =>
    WEEKDAYS.findIndex((d) =>
      d.toLowerCase().startsWith(word.slice(0, 3).toLowerCase()),
    );
  const add = (index: number) => out.add(WEEKDAYS[index]!.toLowerCase());
  for (const [word] of text.matchAll(
    /\b(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/giu,
  ))
    // "sat", "sun" and "wed" are words unless capitalised.
    if (
      at(word) >= 0 &&
      (/^\p{Lu}/u.test(word) || word.length > 4 || /^(?:tue|thu)/iu.test(word))
    )
      add(at(word));
  for (const [, from, to] of text.matchAll(
    /\b((?:sun|mon|tue|wed|thu|fri|sat)[a-z]*)\s*(?:-|–|to|through|thru)\s*((?:sun|mon|tue|wed|thu|fri|sat)[a-z]*)\b/giu,
  ))
    for (let i = at(from!); ; i = (i + 1) % 7) {
      add(i);
      if (i === at(to!)) break;
    }
  return out;
}
