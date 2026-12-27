/**
 * The one hard check on a claim: every figure, date, time, identifier and name it states must be written in
 * a note it cites, or be worked out by the server from what those notes write. It never judges wording;
 * whether the notes mean what the claim says is the model check's question.
 */
import type { NoteAnswerInput } from "@monolith/contracts";
import { checkCalc } from "./calc";
import {
  between,
  daysIn,
  evidenceOf,
  lasting,
  span,
  spelledDates,
  weekdaysNamed,
  type Day,
  type Evidence,
} from "./evidence";
import { unreferenced } from "./readable";
import {
  clock,
  clockPattern,
  common,
  contentWords,
  DAY,
  instruction,
  MONTHS,
  normal,
  number,
  singular,
  SMALL,
  supportSet,
  tokens,
  variant,
  WEEKDAYS,
  withoutConversions,
  written,
  type Line,
} from "./text";

export interface Support {
  /** Facts no cited note holds. */
  missing: string[];
  /** Facts only the model check can vouch for: a count, an unknown opening word, an unasked calculation. */
  unsure: string[];
  /** The server recomputed a figure the claim states. */
  verified: boolean;
}

/** One claim being read: each fact accounted for is blanked, so later steps see what is left. */
interface Reading {
  text: string;
  missing: string[];
  unsure: string[];
  verified: boolean;
  /** Results of the sums checked for this claim. */
  worked: Set<string>;
}

const blank = (part: string) => " ".repeat(Math.max(1, part.length));

/** Sums written inside the claim itself, such as "1200 - 850 = 350". */
const inlineSum =
  /\$?\d[\d,.]*(?:\s*[-+*x×÷]\s*\$?\d[\d,.]*%?)+\s*=\s*\$?\d[\d,.]*\d/gu;
const clockText = String.raw`\d{1,2}(?::\d\d)?\s?[ap]\.?m\.?|\d{1,2}:\d\d`;
const spanOfTime = new RegExp(
  String.raw`(${clockText})\s+to\s+(${clockText})\s*=`,
  "giu",
);
/** The calculation as the checker reads it, with any sum the claim itself shows. */
const arithmeticText = (calc: string, claim: string) =>
  [unreferenced(calc), ...(claim.match(inlineSum) ?? [])]
    .filter(Boolean)
    .map((part) => normal(part).replace(spanOfTime, "$2 - $1 ="))
    .join("; ")
    // A duration is read as h:mm.
    .replace(
      lasting,
      (_, h: string, m: string) => `${h}:${m.padStart(2, "0")}`,
    );

/** The results of the claim's sums whose operands the notes hold, or "wrong". */
function sums(calc: string, claim: string, from: Evidence) {
  const { plain, support, anchors, times, lengths } = from;
  const sum = arithmeticText(calc, claim);
  const figures = (plain.match(/\d+(?:\.\d+)?/gu) ?? []).map(Number);
  return checkCalc(
    sum,
    ({ value, time }) =>
      time
        ? times.has(value) || lengths.has(value)
        : support.numbers.has(String(value)) ||
          lengths.has(value) ||
          anchors.some((d) => d.getUTCFullYear() === value) ||
          // 0.15 for 15%.
          (value > 0 &&
            value < 1 &&
            support.numbers.has(String(Math.round(value * 1e4) / 100))),
    // A plain addition takes a figure no more often than the notes write it: "$40 + $40" needs two.
    /[-*/×÷%]/u.test(sum)
      ? undefined
      : (value) => Math.max(1, figures.filter((f) => f === value).length),
  );
}

const sameDay = (date: Date, day: Day) =>
  date.getUTCMonth() + 1 === day.month &&
  date.getUTCDate() === day.day &&
  (!day.year || date.getUTCFullYear() === day.year);

/** Each date the claim writes must be one the notes give, or one an interval of theirs reaches. */
function checkDates(reading: Reading, from: Evidence) {
  const stated: Date[] = [];
  for (const day of daysIn(reading.text, false)) {
    const written = from.anchors.find((d) => sameDay(d, day));
    const counted = written
      ? undefined
      : from.moved.find((d) => sameDay(d, day));
    const hit = written ?? counted;
    if (hit) stated.push(hit);
    else reading.missing.push(day.text);
    if (counted) reading.unsure.push(day.text);
    reading.text = reading.text.replace(day.text, blank(day.text));
  }
  // "(2nd Wednesday of the month)" beside a date that is one.
  reading.text = reading.text.replace(
    /\b([1-5])(?:st|nd|rd|th)? (\p{Lu}\p{Ll}+day)\b/gu,
    (all, week: string, weekday: string) =>
      stated.some(
        (d) =>
          Math.ceil(d.getUTCDate() / 7) === +week &&
          WEEKDAYS[d.getUTCDay()] === weekday,
      )
        ? blank(all)
        : all,
  );
  return stated;
}

/** Lengths between known dates: "1 year, 3 months and 16 days", "56 days". */
function checkIntervals(reading: Reading, from: Evidence) {
  const known = [...from.anchors, ...from.moved.slice(0, 40)];
  const gaps = () =>
    known.flatMap((a) =>
      known.filter((b) => b > a).map((b) => [a, b] as const),
    );
  reading.text = reading.text.replace(
    /(?:(\d+) years?(?:,| and|, and)? )?(?:(\d+) months?(?:,| and|, and)? )(\d+) days?\b|(\d+) years?(?:,| and|, and) (\d+) months?\b/giu,
    (all, years, months, days, alone, after) => {
      const want = [Number(years ?? alone ?? 0), Number(months ?? after ?? 0)];
      const holds = gaps().some(([a, b]) => {
        const [y, m, d] = between(a, b);
        return (
          y === want[0] &&
          m === want[1] &&
          (days === undefined || d === Number(days))
        );
      });
      (holds ? reading.unsure : reading.missing).push(all);
      return blank(all);
    },
  );
  reading.text = reading.text.replace(
    span,
    (all, count: string, unit: string) => {
      // A count the notes or a sum give is left to the figure check.
      if (
        from.support.numbers.has(number(count)) ||
        reading.worked.has(number(count))
      )
        return all;
      const holds = gaps().some(([a, b]) => {
        const days = Math.round((b.getTime() - a.getTime()) / DAY);
        const [years, months] = between(a, b);
        switch (unit.toLowerCase()) {
          case "day":
            return days === +count;
          case "week":
            return days % 7 === 0 && days / 7 === +count;
          case "month":
            return years * 12 + months === +count;
          default:
            return years === +count;
        }
      });
      if (!holds) return all;
      reading.unsure.push(all);
      return blank(all);
    },
  );
}

/** Durations and times of day. */
function checkTimes(reading: Reading, from: Evidence) {
  const { times, lengths } = from;
  /** The minutes between two of the notes' times, or the sum or difference of two of their durations. */
  const gap = (minutes: number) => {
    const at = [...times];
    const long = [...lengths];
    return (
      at.some((a) => at.some((b) => (b - a + 1440) % 1440 === minutes)) ||
      long.some((a, i) =>
        long.some(
          (b, j) =>
            i !== j && (Math.abs(a - b) === minutes || a + b === minutes),
        ),
      )
    );
  };
  reading.text = reading.text.replace(lasting, (all, h: string, m: string) => {
    const minutes = +h * 60 + +m;
    if (lengths.has(minutes)) return blank(all);
    const summed =
      reading.worked.has(number(h)) && reading.worked.has(number(m));
    if (!gap(minutes) && !summed) return all;
    reading.verified = true;
    return blank(all);
  });
  reading.text = reading.text.replace(clockPattern, (...args) => {
    const match = args as unknown as RegExpMatchArray;
    const [all, hour12, minute12, half, hour24, minute24] = match;
    const length = hour24 ? +hour24 * 60 + +minute24! : undefined;
    if (
      clock(match).some((at) => times.has(at)) ||
      (length !== undefined && lengths.has(length))
    )
      return blank(all!);
    if (!half) return all!;
    // "10 to 3 pm" where the note says 10 to 3.
    const marked = new RegExp(
      `(?<![\\d:])${hour12}(?::\\d\\d)?\\s*[ap]\\.?m`,
      "iu",
    );
    const bare =
      !minute12 &&
      from.support.numbers.has(number(hour12!)) &&
      !marked.test(from.plain);
    (bare ? reading.unsure : reading.missing).push(all!);
    return blank(all!);
  });
}

/** Words after a figure that make it a measure, not part of an identifier. */
const unitWord =
  /^(?:s|sec|second|min|mins?|minute|h|hr|hour|day|wk|week|mo|month|yr|year|mm|cm|m|km|in|inch|ft|foot|mi|mile|g|kg|lb|oz|ml|l|gal|w|kw|kwh|v|a|psi|ppb|ppm|c|f|x|pm|am|st|nd|rd|th|k|percent|pound|liter|litre|gallon|page|piece|person|way|bed|room|seat|point|step|part|story|storey|year-old|day-old|mg|mcg|ma|hz|rpm|db|dba|gb|mb|tb)s?$/iu;

/** Spacing and dashes aside, an identifier is written in the note or it is not. */
function checkIdentifier(
  reading: Reading,
  token: string,
  word: string,
  from: Evidence,
) {
  const bare = word.toLowerCase().replace(/[\s._/:-]/gu, "");
  const spelled = [...bare]
    .map((c) => c.replace(/[^\p{L}\p{N}]/u, "\\$&"))
    .join("[\\s._/:-]*");
  if (
    new RegExp(`(?<![\\p{L}\\p{N}])${spelled}(?![\\p{L}\\p{N}])`, "iu").test(
      from.plain,
    )
  )
    return;
  // "TG-4417" where the note writes only 4417.
  const number = /^\p{Lu}{1,4}-(\d{3,})$/u.exec(token)?.[1];
  if (
    number &&
    written(number, from.plain) &&
    !new RegExp(`\\p{L}-${number}`, "u").test(from.plain)
  )
    reading.unsure.push(token);
  else reading.missing.push(token);
}

/** A token with a digit: an identifier, or a figure the notes write or that follows from theirs. */
function checkFigure(
  reading: Reading,
  token: string,
  word: string,
  before: string,
  from: Evidence,
  cited: Line[],
) {
  const { support } = from;
  if (support.words.has(word)) return;
  const digits = [...word.matchAll(/\d+(?:\.\d+)?/gu)].map(([d]) => number(d));
  const letters = word.match(/\p{L}+/gu) ?? [];
  const identifier =
    letters.some((l) => !unitWord.test(l)) &&
    !/^\d+(?:\.\d+)?-\p{L}+(?:-\p{L}+)*$/u.test(word);
  if (identifier) return checkIdentifier(reading, token, word, from);
  if (digits.every((d) => support.numbers.has(d) || reading.worked.has(d))) {
    if (digits.some((d) => !support.numbers.has(d))) reading.verified = true;
    return;
  }
  if (/^(?:19|20)\d\d$/u.test(word) && from.years.has(Number(word))) return;
  const money = /[$£€]\s?$/u.test(before);
  if (digits.length === 1 && derivable(Number(digits[0]), cited, money)) {
    reading.unsure.push(token);
    reading.verified = true;
    return;
  }
  reading.missing.push(token);
}

/** "1 1/4" is 1.25. */
const decimals = (text: string) =>
  text.replace(
    /\b(\d+) (\d)\/(\d)\b/gu,
    (_, whole: string, top: string, under: string) =>
      String(Number(whole) + Number(top) / Number(under)),
  );

/**
 * Is the number a sum or difference of two or three quantities in the cited sentences, or a stated
 * percentage of one? Money is only made from money.
 */
function derivable(wanted: number, cited: Line[], money: boolean) {
  const text = decimals(
    normal(cited.map((line) => line.text).join("\n")).replace(
      /(\d),(?=\d{3})/gu,
      "$1",
    ),
  );
  const amounts = [
    ...new Set(
      [
        ...text.matchAll(
          money
            ? /\$\s?(\d+(?:\.\d+)?)/gu
            : /(?<![\p{L}\p{N}.:/-])(\d+(?:\.\d+)?)(?![\p{N}/:])/gu,
        ),
      ].map((m) => Number(m[1])),
    ),
  ].slice(0, 24);
  const shares = [
    ...[...text.matchAll(/(?<!\d)(\d+(?:\.\d+)?)\s?%/gu)].map((m) =>
      Number(m[1]),
    ),
    // "60/40" splits a whole.
    ...[...text.matchAll(/\b(\d\d)\/(\d\d)\b/gu)].flatMap((m) =>
      Number(m[1]) + Number(m[2]) === 100 ? [Number(m[1]), Number(m[2])] : [],
    ),
  ];
  const is = (value: number) => Math.abs(value - wanted) < 0.005;
  return amounts.some(
    (a, i) =>
      shares.some((p) => is((a * p) / 100)) ||
      amounts.some(
        (b, j) =>
          i !== j &&
          (is(a - b) ||
            is(a + b) ||
            amounts.some((c, k) => k > j && j > i && is(a + b + c))),
      ),
  );
}

/** What names are read against. */
interface Words {
  from: Evidence;
  /** Days of the week the claim's own dates fall on, those of any known date, and those the notes name. */
  weekdays: Set<string>;
  months: Set<string>;
  /** The question with any previous one. */
  asked: string;
  /** Every supplied sentence, and the words any of them writes in lower case. */
  all: string;
  lower: Set<string>;
}

/** A capitalised word, or a count in words, must be the notes' own. */
function checkWord(
  reading: Reading,
  token: string,
  word: string,
  opens: boolean,
  words: Words,
) {
  const { from, weekdays, months, asked, all, lower } = words;
  const { support, anchors } = from;
  const has = (w: string) =>
    support.words.has(w) ||
    support.words.has(singular(w)) ||
    support.words.has(`${w}s`);
  const count = SMALL.indexOf(word);
  if (count > 1) {
    if (
      !support.numbers.has(String(count)) &&
      !reading.worked.has(String(count)) &&
      !has(word)
    )
      reading.unsure.push(word);
    return;
  }
  if (!/^\p{Lu}/u.test(token) || token.length < 2) return;
  for (const part of word.split(/[-./:'_]/u)) {
    if (
      part.length < 2 ||
      common.has(part) ||
      SMALL.includes(part) ||
      has(part)
    )
      continue;
    const weekday = WEEKDAYS.map((d) => d.toLowerCase()).find(
      (d) => d === part || d.slice(0, 3) === part,
    );
    if (weekday) {
      if (!weekdays.has(weekday)) reading.missing.push(token);
      continue;
    }
    const month = MONTHS.find(
      (m) =>
        m === part ||
        m.slice(0, 3) === part ||
        (part === "sept" && m === "september"),
    );
    if (month && !(opens && part === "may")) {
      const held =
        months.has(month) ||
        has(month.slice(0, 3)) ||
        (month === "september" && has("sept"));
      if (!held) reading.missing.push(token);
      continue;
    }
    // Types of thing, not facts.
    if (/^(?:ip|id|url)$/u.test(part)) continue;
    if (
      part === "christmas" &&
      (has("xmas") ||
        anchors.some((d) => d.getUTCMonth() === 11 && d.getUTCDate() >= 18))
    ) {
      reading.unsure.push(token);
      continue;
    }
    // "Install" for "installed".
    if (
      part.length >= 5 &&
      [...support.words].some(
        (o) => o.length >= 5 && (o.startsWith(part) || part.startsWith(o)),
      )
    )
      continue;
    // The question's misspelling of a name the notes have.
    if (written(part, asked) && variant(part, support.words)) continue;
    const capital = part[0]!.toUpperCase() + part.slice(1);
    const isName =
      new RegExp(`(?<![\\p{L}\\p{N}])${capital}(?![\\p{L}\\p{N}])`, "u").test(
        all,
      ) && !lower.has(part);
    // A word the notes write in lower case is an ordinary one, wherever it is capitalised.
    if (!isName && lower.has(part)) continue;
    (opens && !isName ? reading.unsure : reading.missing).push(token);
  }
}

/** Whether a token at this place begins a sentence or a clause. */
const opensAt = (text: string, start: number) =>
  start === 0 ||
  /[.!?:;]["”’)]*\s+["“‘(]*$|\n\s*$|^["“‘(]+$/u.test(text.slice(0, start));

export function supportOf(
  claim: string,
  calc: string,
  cited: Line[],
  input: NoteAnswerInput,
  supplied: Line[],
  dated: Line[],
): Support {
  const from = evidenceOf(cited, dated);
  const results = sums(calc, claim, from);
  if (results === "wrong")
    return {
      missing: ["a sum that does not add up"],
      unsure: [],
      verified: false,
    };
  const reading: Reading = {
    text: normal(spelledDates(withoutConversions(claim))),
    missing: [],
    unsure: [],
    verified: false,
    worked: new Set(results),
  };
  const stated = checkDates(reading, from);
  checkIntervals(reading, from);
  checkTimes(reading, from);

  const all = supplied.map((l) => l.text).join("\n");
  const fallOn = [...from.anchors, ...from.moved];
  const words: Words = {
    from,
    weekdays: new Set([
      ...[...stated, ...fallOn].map((d) =>
        WEEKDAYS[d.getUTCDay()]!.toLowerCase(),
      ),
      ...weekdaysNamed(from.text),
    ]),
    months: new Set(fallOn.map((d) => MONTHS[d.getUTCMonth()]!)),
    asked: `${input.context ?? ""} ${input.question}`,
    all,
    lower: new Set(all.match(/(?<![\p{L}\p{N}])\p{Ll}+/gu) ?? []),
  };
  let at = 0;
  for (const token of tokens(reading.text)) {
    const start = reading.text.indexOf(token, at);
    at = start + token.length;
    const word = token.toLowerCase().replace(/'(?:s|re|ve|ll|d|m)$/u, "");
    const before = reading.text.slice(0, start);
    if (/\d/u.test(token))
      checkFigure(reading, token, word, before, from, cited);
    else checkWord(reading, token, word, opensAt(reading.text, start), words);
  }
  const summed = [...normal(claim).matchAll(/\d+(?:\.\d+)?/gu)].some(
    ([d]) =>
      reading.worked.has(number(d)) && !from.support.numbers.has(number(d)),
  );
  return {
    missing: [...new Set(reading.missing)],
    unsure: [...new Set(reading.unsure)],
    verified: reading.verified || summed,
  };
}

const bareName = (item: string) => item.toLowerCase().replace(/'s$/u, "");

/**
 * Whether another note may supply this missing item: it is the question's own name for its subject, or the
 * rest of a name the cited notes use in part. Never a figure, date or identifier.
 */
function nameable(
  item: string,
  claimWords: string[],
  asked: string,
  elsewhere: string,
  own: Set<string>,
) {
  const word = bareName(item);
  /** The two-word names the claim puts this word in, with the other word of each. */
  const pairs = claimWords.flatMap((w, i) =>
    w.toLowerCase() !== word
      ? []
      : ([
          [claimWords[i - 1], w, claimWords[i - 1]],
          [w, claimWords[i + 1], claimWords[i + 1]],
        ] as Array<[string?, string?, string?]>),
  );
  const joined = (text: string, fromCited: boolean) =>
    pairs.some(
      ([a, b, other]) =>
        a &&
        b &&
        other &&
        (!fromCited || own.has(other.toLowerCase())) &&
        /^\p{Lu}|^\d/u.test(other) &&
        new RegExp(
          `(?<![\\p{L}\\p{N}])${a}\\s+${b}(?![\\p{L}\\p{N}])`,
          "iu",
        ).test(text),
    );
  // "Line 2": a short number that is part of the question's name.
  if (/\d/u.test(word)) return /^\d{1,2}$/u.test(word) && joined(asked, false);
  return written(word, asked) || joined(elsewhere, true);
}

/** Whether a sentence writes a missing item. */
function holds(line: Line, item: string) {
  const own = supportSet([line.text]);
  const digits = item.match(/\d+(?:\.\d+)?/gu);
  if (digits) return digits.every((d) => own.numbers.has(number(d)));
  const word = bareName(item);
  return own.words.has(word) || own.words.has(singular(word));
}

/**
 * One or two other supplied sentences that write the names the cited notes lack and are about the claim,
 * to be cited as well. Null when a missing item may not be supplied or nothing supplies it.
 */
export function repair(
  claim: string,
  calc: string,
  cited: Line[],
  input: NoteAnswerInput,
  supplied: Line[],
  dated: Line[],
  first: Support,
) {
  const notes = new Set(cited.map((c) => c.note));
  const asked = normal(`${input.context ?? ""} ${input.question}`);
  const claimWords =
    normal(claim)
      .replace(/'s\b/gu, "")
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  const own = supportSet(
    supplied.filter((l) => notes.has(l.note)).map((l) => l.text),
  ).words;
  const elsewhere = supplied.map((l) => l.text).join("\n");
  if (
    !first.missing.every((item) =>
      nameable(item, claimWords, asked, elsewhere, own),
    )
  )
    return null;
  const words = contentWords(claim);
  const about = (line: Line) =>
    [...contentWords(line.text)].filter((w) => words.has(w)).length;
  const options = supplied
    .filter(
      (l) =>
        !notes.has(l.note) &&
        !instruction.test(l.text) &&
        first.missing.some((item) => holds(l, item)) &&
        about(l) >= 1,
    )
    .sort((a, b) => about(b) - about(a))
    .slice(0, 6);
  const tries = [
    ...options.map((one) => [one]),
    ...options.flatMap((a, i) => options.slice(i + 1).map((b) => [a, b])),
  ];
  for (const added of tries) {
    const whole = supplied.filter(
      (l) => notes.has(l.note) || added.includes(l),
    );
    const support = supportOf(claim, calc, whole, input, supplied, [
      ...dated,
      ...added,
    ]);
    if (!support.missing.length) return { support, added };
  }
  return null;
}
