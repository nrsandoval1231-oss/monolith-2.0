/**
 * The one check on an answer sentence: every identifier, proper name, date and number (with its unit) it
 * states must be written in the passages it cites, or be worked out by the server from what they write.
 * Connecting prose is not judged.
 */
import { calendarNote, near } from "./calendar";
import { everyday } from "./everyday";
import { isEveryday, missingNames, namesSomething } from "./names";
import { current, pastAfter, pastBefore, type Read } from "./owner-control";
import {
  fits,
  ofKind,
  sameDay,
  span,
  workOut,
  type Figure,
  type Worked,
} from "./sums";
import { contentWords, DAY, WEEKDAYS, type Line } from "./text";
import {
  atoms,
  bareWord,
  isMoney,
  normalise,
  sameUnit,
  weekdayOf,
  type Atom,
  type Day,
} from "./values";

type NumberAtom = Extract<Atom, { kind: "number" }>;
type CodeAtom = Extract<Atom, { kind: "code" }>;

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
function daysOf({ line, atoms, undated }: Read): Date[] {
  const written = atoms.flatMap((atom) => {
    if (atom.kind !== "date") return [];
    if (atom.year) return [dateIn(atom.year, atom)];
    const named = yearsNamed(line);
    if (named.length) return named.map((year) => dateIn(year, atom));
    const settled = near(atom.month - 1, atom.day, utc(line.savedAt));
    return settled ? [settled] : [];
  });
  if (undated) return written;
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
  // "bbq sat", "arrives mon": lower case, where the clause ends.
  for (const [token] of text.matchAll(
    /\b(?:mon|sat)\b(?=\s*(?:[.,;|)\d]|$))/gu,
  ))
    out.add(token === "mon" ? 1 : 6);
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

/** Words after which a bare figure is a time of day: "at 3". */
const timeLead = /\b(?:at|by|till|until|from|to|around|before|after)\s+§?$/iu;
/**
 * A figure that says which or when rather than how much: "the 30th", "in 2026", "at 3", "Room 12",
 * "turned 21". Bare, it lends itself to no unit, currency or sum.
 */
function labels(atom: NumberAtom, text: string) {
  if (atom.unit) return false;
  const { value, noun, at } = atom;
  const before = text.slice(0, at);
  return (
    atom.ordinal ||
    (!noun && Number.isInteger(value) && value >= 1900 && value <= 2099) ||
    // "at 3" is an hour; "temp at 12.0" is not.
    (value <= 24 &&
      !atom.text.includes(".") &&
      /\b(?:at|by)\s+§?$/iu.test(before)) ||
    /\b(?:room|unit|route|flight|line|gate|page|floor|house|door|suite|flat|apartment|bay|platform|turned|aged?)\s+#?§?$/iu.test(
      before,
    )
  );
}

/** A list of cited sentences, as the values they hold. */
function passageOf(reads: Read[], supporting: Set<Line>) {
  const all = reads.flatMap((r) => r.atoms);
  const known = reads.flatMap(daysOf);
  // The day a cited item was saved is part of the record, and counts for a sentence that bears on the
  // claim. None when an edit hides it.
  const bearing = reads.filter((r) => supporting.has(r.line));
  const hidden = new Set(
    bearing.filter((r) => r.line.changed).map((r) => r.line.note),
  );
  const saved = bearing
    .filter((r) => !hidden.has(r.line.note))
    .map((r) => utc(r.line.savedAt));
  const numbers: Figure[] = [];
  /** Times of day known to the half, and those of a twelve-hour clock that leave it out. */
  const times = new Set<number>();
  const clock = new Set<number>();
  const spans = new Set<string>();
  const words = new Set<string>();
  const plain = new Set<string>();
  const capitals = new Set<string>();
  const months = new Set<number>();
  const links = new Set<string>();
  const proper = new Set<string>();
  const bare = (value: number) =>
    numbers.push({ value, unit: null, noun: false });
  for (const { text, atoms } of reads) {
    for (const atom of atoms) {
      if (atom.kind === "word" && /^\p{Lu}/u.test(atom.text)) {
        const word = bareWord(atom.text);
        if (namesSomething(word)) proper.add(word);
      }
      if (atom.kind === "number") {
        numbers.push(labels(atom, text) ? { ...atom, labelled: true } : atom);
        const length = span(atom);
        if (length) spans.add(length);
        const hour = atom.value;
        if (
          Number.isInteger(hour) &&
          hour >= 1 &&
          hour <= 12 &&
          !atom.unit &&
          timeLead.test(text.slice(0, atom.at))
        )
          clock.add((hour % 12) * 60);
      } else if (atom.kind === "code") {
        // "-18C" may be a temperature as well as a label.
        if (atom.alt)
          numbers.push({
            unit: atom.alt.unit,
            noun: false,
            value: text[atom.at - 1] === "-" ? -atom.alt.value : atom.alt.value,
          });
        // Two short groups are two figures, "60/40"; a piece of anything longer is none.
        const groups = atom.parts.map(Number);
        if (
          atom.parts.length === 2 &&
          atom.parts.every((p) => /^\d{1,3}$/u.test(p))
        )
          for (const value of groups) {
            bare(value);
            // They may split a whole into percentages.
            if (groups[0]! + groups[1]! === 100)
              numbers.push({ value, unit: "%", noun: false });
          }
      } else if (atom.kind === "time") {
        (atom.half ? times : clock).add(atom.minutes);
        if (!atom.half) spans.add(`s${atom.minutes * 60}`);
      } else if (atom.kind === "duration") spans.add(`s${atom.minutes * 60}`);
      else if (atom.kind === "month") months.add(atom.month);
      else if (atom.kind === "link") {
        links.add(atom.value);
        links.add(atom.value.split("/")[0]!);
      }
    }
    for (const [token] of text.matchAll(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu)) {
      (/^\p{Ll}/u.test(token) ? plain : words).add(bareWord(token));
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
    clock,
    spans,
    words,
    plain,
    capitals,
    months,
    links,
    proper: [...proper],
    text: reads.map((r) => r.text).join(" | "),
    days,
    /** Every day written, settled or saved on. */
    dates,
    weekdays: new Set([
      ...weekdaysNamed(raw),
      ...known.map((d) => d.getUTCDay()),
    ]),
    years: new Set([
      ...dates.map((d) => d.getUTCFullYear()),
      ...reads.map((r) => utc(r.line.savedAt).getUTCFullYear()),
      ...reads.flatMap((r) => yearsNamed(r.line)),
    ]),
    raw: raw.toLowerCase(),
    codes: canonical(raw),
  };
}
export type Passage = ReturnType<typeof passageOf>;

/** A sentence being checked. */
export interface Sentence {
  text: string;
  passage: Passage;
  worked: Worked;
  /** Words some supplied note writes in lower case, and those it or the question capitalises mid-way. */
  lower: Set<string>;
  names: Set<string>;
  /** Names that open a sentence of a supplied note. */
  openers: Set<string>;
  /** The words of the question. */
  asked: Set<string>;
  /** The identifiers of the question, and the sentences of each supplied note. */
  question: string;
  notes: Read[][];
}

/**
 * A numbered label such as "L2" that the question names and the cited passage leaves out: it stands when
 * one supplied note writes both it and a name the passage writes, and the passage names no other of its
 * kind. The sentences of that note which show the tie.
 */
function labelTie(parts: string[], { question, passage, notes }: Sentence) {
  const [prefix, number] = parts;
  if (
    parts.length !== 2 ||
    !/^\p{L}+$/u.test(prefix!) ||
    !/^\d+$/u.test(number!) ||
    !writes(question, parts) ||
    new RegExp(`(?<![\\p{L}\\p{N}])${prefix}[·_]?\\p{N}`, "u").test(
      passage.codes,
    )
  )
    return;
  const named = (read: Read) =>
    read.atoms.some(
      (a) =>
        a.kind === "word" &&
        /^\p{Lu}/u.test(a.text) &&
        !everyday.has(bareWord(a.text)) &&
        passage.words.has(bareWord(a.text)),
    );
  for (const note of notes) {
    const label = note.find((r) => writes(canonical(r.text), parts));
    const name = note.find(named);
    if (label && name) return [label.line, name.line];
  }
}

/** "16x25x4 … not x1" also says "not 16x25x1", and only that. */
function shortened(atom: CodeAtom, sentence: Sentence) {
  const found = /^(\d+(?:x\d+)*x)(\d+)$/iu.exec(atom.text);
  if (!found) return false;
  const [, head, last] = found;
  const no = String.raw`\b(?:not|no|never)\b`;
  return (
    new RegExp(`${head}\\d+.{0,40}?${no}\\s+x${last}(?!\\d)`, "iu").test(
      sentence.passage.raw,
    ) &&
    new RegExp(`${no}[^.;,]{0,20}$`, "iu").test(sentence.text.slice(0, atom.at))
  );
}

const near2 = (a: number, b: number) => Math.abs(a - b) < 0.005;

/** "two changes: a new lock and a key", "the two stalls combined": a count the sentence makes good. */
function listed(atom: NumberAtom, text: string) {
  const after = text.slice(atom.at);
  // "the last four digits are 8820" shows them.
  if (
    /^\S+\s+digits\b/u.test(after) &&
    new RegExp(`(?<!\\d)\\d{${atom.value}}(?!\\d)`, "u").test(text)
  )
    return true;
  if (/^\S+(?:\s\p{L}+){1,2}\s(?:combined|together)\b/u.test(after))
    return true;
  const found = /(:|,|\bare\b|\bwere\b|\bnamely\b)\s*([^.!?]+)/u.exec(after);
  const items = found?.[2]!.split(/,\s*(?:and\s+)?|;|\band\b/u);
  // Without a colon each entry must be a name or a value.
  return (
    items?.length === atom.value &&
    (found![1] === ":" || items.every((item) => /[\p{Lu}\p{N}]/u.test(item)))
  );
}

function holdsNumber(atom: NumberAtom, sentence: Sentence) {
  const { passage, worked, text } = sentence;
  const { value, unit } = atom;
  if (passage.numbers.some((n) => near2(n.value, value) && fits(atom, n)))
    return true;
  if (
    worked.amounts.some(
      (n) => near2(n.value, value) && (!unit || sameUnit(unit, n.unit)),
    )
  )
    return true;
  if (worked.values.some((v) => near2(v, value)) && ofKind(atom, worked.kinds))
    return true;
  const length = span(atom);
  if (
    length &&
    (passage.spans.has(length) ||
      worked.times.some((m) => `s${m * 60}` === length))
  )
    return true;
  if (!unit && !atom.noun) {
    if (passage.years.has(value)) return true;
    // "at 3" is 3pm with the half left out.
    const at = (value % 12) * 60;
    if (
      value >= 1 &&
      value <= 12 &&
      timeLead.test(text.slice(0, atom.at)) &&
      (passage.clock.has(at) ||
        passage.times.has(at) ||
        passage.times.has(at + 720))
    )
      return true;
  }
  if (atom.ordinal && passage.dates.some((d) => d.getUTCDate() === value))
    return true;
  // The calendar's own "(2nd Friday of the month)".
  const nth = /^\S+\s+(\p{L}+) of the month/u.exec(text.slice(atom.at))?.[1];
  if (
    atom.ordinal &&
    nth &&
    passage.dates.some(
      (d) =>
        d.getUTCDay() === weekdayOf(nth) &&
        Math.ceil(d.getUTCDate() / 7) === value,
    )
  )
    return true;
  return !isMoney(unit) && listed(atom, text);
}

function holdsTime(
  { minutes, half }: Extract<Atom, { kind: "time" }>,
  { passage, worked }: Sentence,
) {
  const { times, clock, spans, raw } = passage;
  if (worked.times.includes(minutes) || times.has(minutes)) return true;
  if (!half)
    return (
      clock.has(minutes) ||
      times.has(minutes + 720) ||
      spans.has(`s${minutes * 60}`)
    );
  // A half the note leaves out is stated only where the note says which part of the day.
  const part =
    minutes < 720 ? /\bmorning\b/u : /\b(?:afternoon|evening|night|tonight)\b/u;
  return clock.has(minutes % 720) && part.test(raw);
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
      return unless(holdsTime(atom, sentence));
    case "duration":
      return unless(
        passage.spans.has(`s${atom.minutes * 60}`) ||
          worked.times.includes(atom.minutes),
      );
    case "link":
      return unless(passage.links.has(atom.value));
    case "code":
      return unless(
        writes(passage.codes, atom.parts) ||
          shortened(atom, sentence) ||
          !!labelTie(atom.parts, sentence) ||
          passage.numbers.some(
            (n) => n.value === atom.alt?.value && n.unit === atom.alt?.unit,
          ),
      );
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

export interface Checked {
  /**
   * Values the cited passages do not hold. Note text: for the benchmark and tests only, never a response
   * or a log.
   */
  missing: string[];
  /** The cited sentences that hold the claim's values or bear most on it. */
  lines: Line[];
}

/** The sentences of each note, in order. */
function byNote(lines: Line[]) {
  const notes = new Map<number, Read[]>();
  for (const line of lines)
    notes.set(line.note, [...(notes.get(line.note) ?? []), readLine(line)]);
  return [...notes.values()];
}

/** "UA 212" for a note's "UA212", and "5 pounds" for its "£5": only where the note writes it so. */
const respelled = (claim: string, raw: string) =>
  claim
    .replace(/\b(\p{Lu}{2}) (\d{2,4})\b/gu, (found, letters, digits) =>
      raw.includes(`${letters}${digits}`) ? `${letters}${digits}` : found,
    )
    .replace(/\b(\d+(?:\.\d+)?) pounds\b/giu, (found, amount) =>
      new RegExp(`£\\s?${amount}(?!\\.?\\d)`, "u").test(raw)
        ? `£${amount}`
        : found,
    );

/** Ordinal words whose noun the passage numbers otherwise: "the fourth quote" for its "second quote". */
function reordered(claim: string, passage: string) {
  const ordinals = (text: string) =>
    [...text.matchAll(/(\d+)(?:st|nd|rd|th)\s+(\p{L}+)/gu)].map(
      (m) => [m[1]!, m[2]!.toLowerCase().replace(/s$/u, ""), m[0]] as const,
    );
  const theirs = ordinals(passage);
  return ordinals(normalise(claim))
    .filter(
      ([n, noun]) =>
        theirs.some(([, other]) => other === noun) &&
        !theirs.some(([m, other]) => other === noun && m === n),
    )
    .map(([, , said]) => said.replaceAll("§", ""));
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
  const opening = new Set<string>();
  const asked = normalise(question);
  for (const read of [
    ...supplied.map(readLine),
    { atoms: atoms(asked) },
  ] as Read[])
    for (const atom of read.atoms) {
      if (atom.kind !== "word") continue;
      if (/^\p{Ll}/u.test(atom.text)) lower.add(bareWord(atom.text));
      else (atom.opens ? opening : capital).add(bareWord(atom.text));
    }
  const names = new Set(
    [...capital].filter((w) => !lower.has(w) && !everyday.has(w)),
  );
  const openers = new Set(
    [...opening].filter((w) => !isEveryday(w, lower) && namesSomething(w)),
  );
  const notes = byNote(supplied);
  const ever = byNote(cited).flat();
  const now = byNote(
    cited.filter((l) => l.label !== "marked outdated by owner"),
  ).flatMap(current);
  const raw = now.map((r) => r.line.text).join(" | ");
  return (claim: string): Checked => {
    const supporting = bearing(claim, cited);
    const text = normalise(respelled(claim, raw), true);
    const stated = atoms(text);
    const sentenceOver = (reads: Read[]): Sentence => {
      const passage = passageOf(reads, supporting);
      return {
        text,
        passage,
        worked: workOut(calc, claim, passage),
        lower,
        names,
        openers,
        asked: new Set(asked.toLowerCase().match(/\p{L}+/gu)),
        question: canonical(asked),
        notes,
      };
    };
    const present = sentenceOver(now);
    const past = sentenceOver(ever);
    /** A value presented as old is looked for in everything the note ever said. */
    const over = (atom: Atom) =>
      pastBefore.test(text.slice(Math.max(0, atom.at - 40), atom.at)) ||
      pastAfter.test(text.slice(atom.at + atom.text.length))
        ? past
        : present;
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
    const missing = [
      ...stated.flatMap((atom, i) => missingFrom(atom, beside(i), over(atom))),
      ...reordered(claim, past.passage.text),
    ];
    // Shown with the claim: what holds one of its values, what bears most on it, and corrections.
    const reads = [
      ...now,
      ...ever.filter((r) => r.line.label === "marked outdated by owner"),
    ];
    const holds = (read: Read, atom: Atom) => {
      const own = { ...present, passage: passageOf([read], new Set()) };
      return (
        !missingFrom(atom, undefined, own).length &&
        (atom.kind !== "word" ||
          own.passage.words.has(bareWord(atom.text)) ||
          own.passage.plain.has(bareWord(atom.text)))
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
    const tied: Line[] = [];
    for (const atom of stated) {
      if (atom.kind === "word" && (atom.opens || !/^\p{Lu}/u.test(atom.text)))
        continue;
      if (atom.kind === "code" && !writes(present.passage.codes, atom.parts))
        tied.push(...(labelTie(atom.parts, present) ?? []));
      if ([...shown].some((read) => holds(read, atom))) continue;
      const found = reads.find((read) => holds(read, atom));
      if (found) shown.add(found);
    }
    const kept = shown.size ? reads.filter((r) => shown.has(r)) : reads;
    return {
      missing: [...new Set(missing)],
      lines: [...new Set([...kept.map((r) => r.line), ...tied])],
    };
  };
}
