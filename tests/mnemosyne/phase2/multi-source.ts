import { captures, type Capture, type History } from "../../longmemeval/corpus";
import { blockedContent } from "./provenance";

/** Preserve each complete synthetic session as one source with attributed turns. */
export function multiCaptures(history: History, index: number): Capture[] {
  if (
    !Array.isArray(history) ||
    !history.length ||
    !Number.isSafeInteger(index) ||
    index < 0
  )
    throw new Error("invalid_multi_history");
  for (const session of history) {
    if (
      !session ||
      typeof session.capturedAt !== "string" ||
      !Number.isFinite(Date.parse(session.capturedAt)) ||
      !Array.isArray(session.turns) ||
      !session.turns.length
    )
      throw new Error("invalid_multi_session");
    for (const turn of session.turns) {
      if (
        !turn ||
        (turn.role !== "user" && turn.role !== "assistant") ||
        typeof turn.content !== "string" ||
        blockedContent(turn.content)
      )
        throw new Error("invalid_multi_turn");
    }
  }
  const original = captures(history, index);
  if (original.length !== history.length)
    throw new Error("split_multi_capture");
  return original.map((capture, sessionIndex) => {
    const session = history[sessionIndex]!;
    if (
      capture.session !== sessionIndex ||
      capture.turns.length !== session.turns.length ||
      capture.turns.some((span, turn) => !span.complete || span.turn !== turn)
    )
      throw new Error("split_multi_capture");
    let text = "";
    const turns: Capture["turns"] = [];
    for (const [turn, source] of session.turns.entries()) {
      if (turn) text += "\n\n";
      text += `Recorded speaker = ${source.role}.\n\n`;
      const start = Array.from(text).length;
      text += source.content;
      turns.push({
        turn,
        start,
        end: start + Array.from(source.content).length,
        complete: true,
      });
    }
    if (text.length > 10_000) throw new Error("split_multi_capture");
    return { ...capture, text, turns };
  });
}
