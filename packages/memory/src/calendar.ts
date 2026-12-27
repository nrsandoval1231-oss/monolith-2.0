/**
 * Exact calendar dates for what a sentence says, worked out from the day its note was saved. Only the
 * model ever sees them. Anything doubtful gets no annotation: none beats a wrong one.
 */

export interface CalendarNote {
  /** "{tomorrow = Fri Mar 6, 2026; …}", or empty. */
  text: string;
  /** Every date named in the annotation, at UTC midnight. */
  dates: Date[];
}

const DAY = 86_400_000;
const WEEKDAYS = "Sun Mon Tue Wed Thu Fri Sat".split(" ");
const LONG = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(
  " ",
);
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const ORDINAL = ["1st", "2nd", "3rd", "4th", "5th"];

/** "the 13th" can fit several months: every one from a month before to about three after. */
const nthDays = (saved: Date, n: number, weekday?: number) =>
  Array.from({ length: 132 }, (_, i) => shift(saved, i - 31)).filter(
    (d) =>
      d.getUTCDate() === n &&
      (weekday === undefined || d.getUTCDay() === weekday),
  );
const format = (d: Date) =>
  `${WEEKDAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
const shift = (d: Date, days: number) => new Date(d.getTime() + days * DAY);
/** The date, unless the parts name one that does not exist. */
function exact(year: number, month: number, day: number): Date | null {
  const d = new Date(Date.UTC(year, month, day));
  return d.getUTCMonth() === month && d.getUTCDate() === day ? d : null;
}
/** A date without a year: the one from four months before to eight months after the note. */
export function near(month: number, day: number, saved: Date): Date | null {
  const year = saved.getUTCFullYear();
  for (const candidate of [year - 1, year, year + 1]) {
    const d = exact(candidate, month, day);
    const days = d ? (d.getTime() - saved.getTime()) / DAY : NaN;
    if (d && days >= -120 && days <= 245) return d;
  }
  return null;
}

const MONTH = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)`;
/** "may", "march" and "mar" are ordinary words unless capitalised; so is nothing else here. */
const monthOf = (word: string) =>
  /^(?:may|mar|march)$/u.test(word)
    ? -1
    : MONTHS.findIndex(
        (m) => m.toLowerCase() === word.slice(0, 3).toLowerCase(),
      );
const NOT_A_DATE = String.raw`(?!\d|\s*(?:[ap]\.?m\b|o'clock|%|percent\b|years?\b|days?\b|weeks?\b|months?\b|hours?\b|minutes?\b|people\b|more\b|of the\b)|[:/]\d|\.\d)`;
const monthDay = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(${MONTH})\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b${NOT_A_DATE}(?:,?\s+((?:19|20)\d\d)\b)?`,
  "giu",
);
const dayMonth = new RegExp(
  String.raw`(?<![\p{L}\p{N}.:/$-])(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(${MONTH})\b(?!\.?\s*\d{1,2}(?!\d))(?:,?\s+((?:19|20)\d\d)\b)?`,
  "giu",
);

const COUNT: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const count = (word: string) => COUNT[word.toLowerCase()] ?? Number(word);
const NUMBER = String.raw`(?:a|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})`;
const RELATIVE: Record<string, number> = {
  today: 0,
  tonight: 0,
  "this morning": 0,
  "this afternoon": 0,
  "this evening": 0,
  tomorrow: 1,
  yesterday: -1,
  "last night": -1,
  "the day after tomorrow": 2,
  "the day before yesterday": -2,
};
const relative = new RegExp(
  String.raw`\b(?:(${NUMBER}) (day|week)s? (from|after|before) )?(the day after tomorrow|the day before yesterday|today|tonight|tomorrow|yesterday|this morning|this afternoon|this evening|last night)\b`,
  "giu",
);
const ahead = new RegExp(
  String.raw`\bin (${NUMBER}) (day|week)(?:s\b|\b)(?!['’]?\s*(?:of|or)\b)( from now| time)?`,
  "giu",
);
/** "due in two days" is a date; "painted it in two days" is a duration. */
const futureCue =
  /(?:\b(?:will|shall|due|arrives?|arriving|expected|expecting|starts|starting|begins|back|leaves|leaving|comes|coming|delivers|ships|moves|opens|closes|ends|going to)\b|['’]ll\b)/iu;
const pastCue =
  /\b(?:was|were|did|took|had|finished|completed|done|built|made|wrote|painted)\b/iu;

const weekday =
  /(?<![\p{L}\p{N}-])(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)\b(?!-)/giu;
const ordinalBefore =
  /\b(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|other|every|each|alternate|any|a|most|some|next|this coming|black|good|cyber|ash|palm|easter)[\s-]+$/iu;
/** Another day or period then decides which one is meant. */
const qualifiedAfter =
  /^(?:s\b|\s+(?:of|after|before|following|week)\b|\s*,?\s*(?:the\s+)?\d{1,2}(?!\d|\s*[ap]\.?m|:)|\s*,?\s*\d{4}-)/iu;
const monthAfter = new RegExp(String.raw`^\.?,?\s+${MONTH}\b\.?\s*\d`, "u");

const bareDay = /(?<![\p{L}\p{N}])the (\d{1,2})(?:st|nd|rd|th)\b/giu;
const dayCueBefore =
  /\b(?:on|by|until|till|before|after|from|since|due|for|is|was|to|be|around)\s+$/iu;
const dayEndsAfter =
  /^(?:\s*$|\s*[.,;:!?)](?!\d)|\s+(?:at|by|if|so|but|instead|morning|afternoon|evening|is|was|will)\b)/iu;

/** The calendar date (YYYY-MM-DD) of an instant in an IANA time zone; throws for an unknown zone. */
export function localDay(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * `savedAt` is an ISO date or timestamp; its calendar date is the day the note was saved. Without
 * `relative` only written dates are annotated, because that day is not known to be the owner's.
 */
export function calendarNote(
  sentence: string,
  savedAt: string,
  relativeWords = true,
): CalendarNote {
  const saved = new Date(`${savedAt.slice(0, 10)}T00:00:00Z`);
  const items: string[] = [];
  const dates: Date[] = [];
  const seen = new Set<string>();
  const add = (label: string, parts: Array<[string, Date]>, suffix = "") => {
    const key = label.toLowerCase();
    if (seen.has(key) || items.length >= 6) return;
    seen.add(key);
    dates.push(...parts.map(([, d]) => d));
    items.push(
      parts.length === 1
        ? `${label} = ${format(parts[0]![1])}${suffix}`
        : `${label}: ${parts.map(([name, d]) => `${name} = ${format(d)}`).join(", ")}`,
    );
  };
  const either = (label: string, matches: Date[]) => {
    const key = label.toLowerCase();
    if (!matches.length || seen.has(key) || items.length >= 6) return;
    seen.add(key);
    dates.push(...matches);
    items.push(`${label} = ${matches.map(format).join(" or ")}`);
  };
  const used: Array<[number, number]> = [];
  const explicit = (
    match: RegExpMatchArray,
    month: string,
    day: string,
    year: string | undefined,
  ) => {
    used.push([match.index!, match.index! + match[0].length]);
    const m = monthOf(month);
    // "3 March last year" names another year than the one that would be inferred.
    if (
      m < 0 ||
      // "I owe 3 May be more" is the verb.
      (month === "May" &&
        /^\s+(?:be|have|not|also)\b/u.test(
          sentence.slice(match.index! + match[0].length),
        )) ||
      (!year &&
        /^\W*(?:last|next) year\b/iu.test(
          sentence.slice(match.index! + match[0].length),
        ))
    )
      return;
    const date = year
      ? exact(Number(year), m, Number(day))
      : near(m, Number(day), saved);
    if (date)
      add(
        match[0],
        [["", date]],
        ` (${ORDINAL[Math.floor((date.getUTCDate() - 1) / 7)]} ${LONG[date.getUTCDay()]} of the month)`,
      );
  };
  for (const m of sentence.matchAll(monthDay)) explicit(m, m[1]!, m[2]!, m[3]);
  for (const m of sentence.matchAll(dayMonth))
    if (!used.some(([a, b]) => m.index! < b && m.index! + m[0].length > a))
      explicit(m, m[2]!, m[1]!, m[3]);
  for (const m of sentence.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/gu)) {
    const date = exact(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (date) add(m[0], [["", date]]);
  }
  const done = () => ({
    text: items.length ? `{${items.join("; ")}}` : "",
    dates,
  });
  if (!relativeWords) return done();
  for (const m of sentence.matchAll(relative)) {
    // "a month from today" or "the week before yesterday" is not the day named.
    if (
      !m[1] &&
      /\b(?:from|after|before|since)\s+$/iu.test(sentence.slice(0, m.index))
    )
      continue;
    const offset =
      (m[1] ? count(m[1]) * (m[2]!.toLowerCase() === "week" ? 7 : 1) : 0) *
      (m[3]?.toLowerCase() === "before" ? -1 : 1);
    add(m[0], [["", shift(saved, RELATIVE[m[4]!.toLowerCase()]! + offset)]]);
  }
  for (const m of sentence.matchAll(ahead)) {
    const before = sentence.slice(0, m.index);
    if (!m[3] && (!futureCue.test(before) || pastCue.test(before))) continue;
    const days = count(m[1]!) * (m[2]!.toLowerCase() === "week" ? 7 : 1);
    add(m[0], [["", shift(saved, days)]]);
  }
  for (const m of sentence.matchAll(weekday)) {
    const word = m[1]!;
    const lower = word.toLowerCase();
    const before = sentence.slice(0, m.index);
    const after = sentence.slice(m.index! + m[0].length);
    const day = WEEKDAYS.findIndex((w) => lower.startsWith(w.toLowerCase()));
    const named = /^\s*,?\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b(?!\s+of\b)/iu.exec(
      after,
    );
    // "sat", "sun", "wed" and "mon" are ordinary words; only a following date makes them days.
    if (
      ["sat", "sun", "wed"].includes(lower) &&
      (word === lower || !(named || monthAfter.test(after)))
    )
      continue;
    if (word === "mon") continue;
    if (named) {
      const matches = nthDays(saved, Number(named[1]), day);
      // "back Mar 16 (last day off is Fri the 13th)": a date written in the sentence settles the month.
      const close = matches.filter((d) =>
        dates.some(
          (known) => Math.abs(d.getTime() - known.getTime()) <= 7 * DAY,
        ),
      );
      either(`${word}${named[0]}`, close.length ? close : matches);
      continue;
    }
    if (
      qualifiedAfter.test(after) ||
      monthAfter.test(after) ||
      ordinalBefore.test(before) ||
      used.some(
        ([a, b]) => m.index! <= b + 2 && m.index! + m[0].length >= a - 2,
      )
    )
      continue;
    // On the same weekday it could mean today, last week or next week.
    if (day === saved.getUTCDay()) continue;
    const earlier = shift(saved, -((saved.getUTCDay() - day + 7) % 7));
    const later = shift(saved, (day - saved.getUTCDay() + 7) % 7);
    if (/\blast\s+$/iu.test(before)) add(`last ${word}`, [["", earlier]]);
    else
      add(word, [
        ["before", earlier],
        ["after", later],
      ]);
  }
  for (const m of sentence.matchAll(bareDay)) {
    const n = Number(m[1]);
    const before = sentence.slice(0, m.index);
    if (
      n < 1 ||
      n > 31 ||
      !dayCueBefore.test(before) ||
      !dayEndsAfter.test(sentence.slice(m.index! + m[0].length)) ||
      /\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sat|sun|wed|mon|tue|thu|fri)[a-z]*,?\s+$/iu.test(
        before,
      )
    )
      continue;
    either(m[0], nthDays(saved, n));
  }
  return done();
}
