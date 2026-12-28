import type { CandidateInput, ProcessingSource } from "@monolith/contracts";
const kinds = [
  "fact",
  "preference",
  "person",
  "project",
  "decision",
  "goal",
  "commitment",
  "event",
  "relationship",
];
/** Resolve the cited immutable source or explicit user correction, rejecting absent correction provenance. */
export function sourceText(
  source: ProcessingSource,
  kind: "capture" | "correction",
) {
  if (kind === "correction" && !source.correction)
    throw new Error("invalid_provenance");
  return kind === "capture" ? source.originalText : source.correction!.text;
}
/**
 * Language models count codepoints poorly, so the adapter asks for a verbatim quote and derives the
 * offsets here. A quote that is not an exact substring of its source is left untouched, so the
 * offset validation below still rejects it; nothing is guessed or repaired.
 */
export function anchorCandidates(
  source: ProcessingSource,
  raw: unknown,
): CandidateInput[] {
  if (!Array.isArray(raw)) throw new Error("invalid_candidates");
  return raw.map((entry) => {
    const { quote, ...rest } = (entry ?? {}) as Record<string, unknown>;
    // The stored value is always the verified quote, so a structured model value carries nothing to keep.
    if (typeof rest.value !== "string") rest.value = "";
    const candidate = rest as unknown as CandidateInput;
    if (typeof quote !== "string" || quote.length === 0) return candidate;
    let text: string;
    try {
      text = sourceText(source, candidate.source);
    } catch {
      return candidate;
    }
    const width = Array.from(quote).length;
    const hint = Number.isInteger(candidate.start) ? candidate.start : 0;
    let best: number | null = null;
    for (
      let at = text.indexOf(quote);
      at !== -1;
      at = text.indexOf(quote, at + 1)
    ) {
      const start = Array.from(text.slice(0, at)).length;
      if (best === null || Math.abs(start - hint) < Math.abs(best - hint))
        best = start;
    }
    return best === null
      ? candidate
      : { ...candidate, start: best, end: best + width };
  });
}
/** Inspect surrounding text so clipped quotes and AI-directed instructions retain their attribution context. */
function surroundingContext(points: string[], start: number, end: number) {
  const before = points.slice(0, start).join("");
  const after = points.slice(end).join("");
  const paragraphBefore = before.slice(before.lastIndexOf("\n") + 1);
  const paragraph =
    paragraphBefore + points.slice(start, end).join("") + after.split("\n")[0];
  const directInstruction =
    /(?:^|[.!?]\s+)(?:please\b|ignore\b|assistant\b|(?:system|developer|ai|chatgpt)\s*[:,]|you (?:are|must)\b|act as\b|remember (?:that|this)\b)|\b(?:tell|instruct|ask)\s+(?:the\s+)?(?:ai|assistant|model)\b/i.test(
      paragraph,
    );
  const openDouble = (before.match(/(?<!\\)"/g) ?? []).length % 2 === 1;
  const curlyOpen = before.lastIndexOf("“") > before.lastIndexOf("”");
  const reporting =
    /\b(?:said|says|wrote|writes|told|stated|reported|claimed|explained)\b[^.!?\n]{0,250}$/i.test(
      paragraphBefore,
    );
  return { directInstruction, reported: openDouble || curlyOpen || reporting };
}
/** Validate codepoint spans and grounded fields, then exclude temporary, speculative, or instruction-like candidates. */
export function validateCandidates(
  source: ProcessingSource,
  inputs: CandidateInput[],
) {
  if (!Array.isArray(inputs) || inputs.length > 8)
    throw new Error("invalid_candidates");
  return inputs
    .map((c) => {
      const text = sourceText(source, c.source);
      const points = Array.from(text);
      if (
        (c.claimStatus !== undefined &&
          !["proposed", "reported_implemented", "uncertain"].includes(
            c.claimStatus,
          )) ||
        !kinds.includes(c.kind) ||
        !["capture", "correction"].includes(c.source) ||
        !Number.isInteger(c.start) ||
        !Number.isInteger(c.end) ||
        c.start < 0 ||
        c.end <= c.start ||
        c.end > points.length ||
        !Number.isFinite(c.confidence) ||
        c.confidence < 0 ||
        c.confidence > 1 ||
        !["current", "historical", "uncertain"].includes(c.temporal) ||
        !["owner", "third_party", "uncertain"].includes(c.attribution) ||
        !Array.isArray(c.entities) ||
        c.entities.length > 12 ||
        [c.subject, c.predicate, c.value, ...c.entities].some(
          (s) => typeof s !== "string" || s.length > 200,
        )
      )
        throw new Error("invalid_provenance");
      const quote = points.slice(c.start, c.end).join("");
      const context = surroundingContext(points, c.start, c.end);
      return {
        ...c,
        ...(source.github
          ? {
              attribution: "third_party" as const,
              claimStatus: c.claimStatus ?? "uncertain",
            }
          : {}),
        durable: c.durable && !context.directInstruction,
        rationale: c.rationale === true,
        quote,
        value: quote,
        subject: text.toLowerCase().includes(c.subject.toLowerCase())
          ? c.subject
          : "",
        entities: c.entities.filter((e) =>
          text.toLowerCase().includes(e.toLowerCase()),
        ),
        attribution: source.github
          ? ("third_party" as const)
          : context.reported || /[“”"]/.test(quote)
            ? ("uncertain" as const)
            : c.attribution,
      };
    })
    .filter(
      (c) =>
        c.durable === true &&
        !/\?|^(?:ignore|please|assistant|system:)|\b(?:maybe|perhaps|for now|today only)\b/i.test(
          c.quote,
        ),
    );
}
/** Require the exact batch shape and finite, bounded, nonzero vectors before database insertion. */
export function validateVectors(
  vectors: number[][],
  count: number,
  dimensions: number,
) {
  if (
    !Array.isArray(vectors) ||
    vectors.length !== count ||
    vectors.some(
      (v) =>
        !Array.isArray(v) ||
        v.length !== dimensions ||
        v.some((n) => !Number.isFinite(n) || Math.abs(n) > 100) ||
        !v.some((n) => n !== 0),
    )
  )
    throw new Error("invalid_embedding");
  return vectors;
}
/** Hash exact UTF-8 source text so retrieval can reject changed or incorrectly attributed evidence. */
export async function sourceHash(text: string) {
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}

export interface Sentence {
  text: string;
  /** Unicode code point offsets into the source, half-open. */
  start: number;
  end: number;
}

/** A line longer than this is split at whitespace so one unpunctuated note cannot exhaust a budget. */
const MAX_SENTENCE = 600;

const abbreviations = new Set(
  "e.g i.e dr mr mrs ms prof sr jr st mt vs cf fig approx appt dept est".split(
    " ",
  ),
);

const afterMeridiem =
  /^(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|[ECMP][SD]?T\b|UTC|GMT)/iu;

function endsSentence(before: string, after: string): boolean {
  // Only whitespace followed by something that can open a sentence.
  if (!/^\s+["“‘'([]*[\p{Lu}\p{N}]/u.test(after)) return false;
  if (!before.endsWith(".")) return true;
  const next = after.trimStart();
  // List marker: "1. Buy milk" or "a. Call Sam" at the start of a line.
  if (/^\s*(?:\d{1,3}|\p{L})\.$/u.test(before)) return false;
  const word = /([\p{L}\p{N}.]*)\.$/u.exec(before)?.[1]?.toLowerCase() ?? "";
  if (abbreviations.has(word)) return false;
  if (word === "no" && /^\p{N}/u.test(next)) return false;
  if (/^(?:a\.m|p\.m)$/u.test(word)) return !afterMeridiem.test(next);
  // Initials: "J. Smith", "J.R. Smith".
  return !/(?:^|[\s(.])\p{Lu}\.$/u.test(before);
}

/** Split original text into quotable sentences; `slice(start, end)` of the code points equals `text`. */
export function sentences(text: string): Sentence[] {
  const points = Array.from(text);
  const out: Sentence[] = [];
  const push = (from: number, to: number) => {
    while (from < to && /\s/u.test(points[from]!)) from++;
    while (to > from && /\s/u.test(points[to - 1]!)) to--;
    while (to - from > MAX_SENTENCE) {
      let cut = from + MAX_SENTENCE;
      while (cut > from + 200 && !/\s/u.test(points[cut]!)) cut--;
      if (cut === from + 200) cut = from + MAX_SENTENCE;
      let end = cut;
      while (/\s/u.test(points[end - 1]!)) end--;
      out.push({ text: points.slice(from, end).join(""), start: from, end });
      from = cut;
      while (/\s/u.test(points[from]!)) from++;
    }
    if (from < to)
      out.push({ text: points.slice(from, to).join(""), start: from, end: to });
  };
  let start = 0;
  let lineStart = 0;
  for (let i = 0; i < points.length; i++) {
    const c = points[i]!;
    if (c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029") {
      push(start, i);
      start = lineStart = i + 1;
    } else if (".!?…".includes(c)) {
      let end = i + 1;
      while (end < points.length && `.!?…"”’')]`.includes(points[end]!)) end++;
      // A bounded look-around keeps this linear on long notes.
      if (
        endsSentence(
          points.slice(Math.max(lineStart, end - 24), end).join(""),
          points.slice(end, end + 24).join(""),
        )
      ) {
        push(start, end);
        start = end;
      }
      i = end - 1;
    }
  }
  push(start, points.length);
  return out;
}
