import type { RecallResponse } from "@monolith/contracts";
import type { captures } from "../../longmemeval/corpus";
import { blockedContent } from "./provenance";

export type DeliveredSpan = {
  captureId: string;
  start: number;
  end: number;
  text: string;
};

/** Expand existing citations only to fully delivered, eligible original turns.
 * Offsets follow the application's Unicode code point convention. A failed
 * check leaves that citation unchanged. The input response is never mutated.
 */
export function expandTurnQuotes(
  response: RecallResponse,
  source: ReturnType<typeof captures>,
  delivered: DeliveredSpan[],
): RecallResponse {
  const copy = structuredClone(response);
  const cited = new Set(
    (response.parts ?? [])
      .filter((part) => part.kind === "claim")
      .flatMap((part) => part.passages ?? []),
  );
  if (!copy.directPassages) return copy;
  copy.directPassages = copy.directPassages.map((passage, index) => {
    if (
      !cited.has(index + 1) ||
      passage.noteVersion !== 0 ||
      passage.correctionId !== undefined ||
      passage.markedOutdated ||
      passage.github
    )
      return passage;
    const matches = source.filter(
      (capture) => capture.id === passage.captureId,
    );
    if (matches.length !== 1) return passage;
    const capture = matches[0]!;
    // PostgreSQL serializes integral UTC seconds with a zero millisecond field.
    // Keep all other strings distinct, including nonzero fractional seconds.
    const instant = (stamp: string) =>
      stamp.replace(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.000Z$/u, "$1Z");
    if (instant(capture.capturedAt) !== instant(passage.capturedAt)) return passage;
    const points = Array.from(capture.text);
    const valid = (start: number, end: number) =>
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= points.length;
    if (
      !valid(passage.spanStart, passage.spanEnd) ||
      points.slice(passage.spanStart, passage.spanEnd).join("") !==
        passage.quote
    )
      return passage;
    const turns = capture.turns.filter(
      (turn) => turn.start <= passage.spanStart && turn.end >= passage.spanEnd,
    );
    if (turns.length !== 1) return passage;
    const turn = turns[0]!;
    if (!turn.complete || !valid(turn.start, turn.end)) return passage;
    const quote = points.slice(turn.start, turn.end).join("");
    if (blockedContent(quote)) return passage;
    const covered = new Set<number>();
    for (const span of delivered) {
      if (span.captureId !== capture.id) continue;
      // A span overlapping this turn must belong entirely to it.
      if (span.end <= turn.start || span.start >= turn.end) continue;
      if (
        !valid(span.start, span.end) ||
        span.start < turn.start ||
        span.end > turn.end ||
        points.slice(span.start, span.end).join("") !== span.text
      )
        return passage;
      for (let n = span.start; n < span.end; n++) covered.add(n);
    }
    for (let n = turn.start; n < turn.end; n++) {
      if (!/\s/u.test(points[n]!) && !covered.has(n)) return passage;
    }
    return { ...passage, quote, spanStart: turn.start, spanEnd: turn.end };
  });
  return copy;
}
