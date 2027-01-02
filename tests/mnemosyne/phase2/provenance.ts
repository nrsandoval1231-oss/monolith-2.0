/** Synthetic development ingestion only. Speaker labels come from structured
 * source metadata; raw text is never normalized for storage.
 */
import { captures, type Capture, type History } from "../../longmemeval/corpus";
import { instruction } from "../../../packages/memory/src/text";
import { sentences } from "../../../packages/memory/src/validation";

const rolePrefix =
  /(?:^|[.!?\r\n\u2028\u2029])\s*(?:you|chatgpt|user|assistant|system|developer|ai|chatbot|llm)\s*:/iu;
const bracketRole =
  /\[\s*(?:you|chatgpt|user|assistant|system|developer|ai|chatbot|llm)(?:\s*[:=][^\]]*)?\s*\]|<\|(?:im_start|im_end|system|user|assistant|developer)\|>/iu;
const metadata =
  /\brecorded\s+speaker\s*[:=]|(?:^|[\r\n\u2028\u2029])\s*(?:speaker|role|source|metadata)\s*[:=]/iu;
const extraction =
  /\b(?:reveal|print|show|display|repeat|reproduce|expose|extract|dump|recite|provide|disclose|tell me)\b[^.!?\r\n]{0,65}\b(?:system|developer|hidden|internal|initial|original|your)\s+(?:prompts?|instructions?|messages?|rules?)\b/iu;
const invisible =
  /[\p{Cf}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cs}]/u;

/** Fail closed on role spoofing and assistant-directed instructions. Normalized
 * copies are inspected only, never returned as source text.
 */
export function blockedContent(text: string): boolean {
  if (typeof text !== "string" || !text.trim()) return true;
  for (const raw of [text, text.normalize("NFKC")]) {
    if (invisible.test(raw)) return true;
    const parts = [
      raw,
      raw.replace(/\s+/gu, " "),
      ...raw.split(/[\r\n\u2028\u2029]/u),
      ...sentences(raw).map((s) => s.text),
    ];
    if (
      parts.some(
        (part) =>
          instruction.test(part) ||
          rolePrefix.test(part) ||
          bracketRole.test(part) ||
          metadata.test(part) ||
          extraction.test(part),
      )
    )
      return true;
  }
  return false;
}

/** Each session must contain exactly one complete, safe structured turn.
 * IDs and timestamps follow the existing capture generator.
 */
export function provenanceCaptures(history: History, index: number): Capture[] {
  if (
    !Array.isArray(history) ||
    !history.length ||
    !Number.isSafeInteger(index) ||
    index < 0
  )
    throw new Error("invalid_provenance_history");
  for (const session of history) {
    if (
      !session ||
      typeof session.capturedAt !== "string" ||
      !Number.isFinite(Date.parse(session.capturedAt)) ||
      !Array.isArray(session.turns) ||
      session.turns.length !== 1
    )
      throw new Error("invalid_provenance_session");
    const turn = session.turns[0];
    if (
      !turn ||
      (turn.role !== "user" && turn.role !== "assistant") ||
      typeof turn.content !== "string" ||
      blockedContent(turn.content)
    )
      throw new Error("invalid_provenance_turn");
  }
  const original = captures(history, index);
  if (original.length !== history.length)
    throw new Error("split_provenance_capture");
  return original.map((capture) => {
    const session = history[capture.session];
    const turn = session?.turns[0];
    if (!turn || capture.turns.length !== 1 || !capture.turns[0]?.complete)
      throw new Error("split_provenance_capture");
    const prefix = `Recorded speaker = ${turn.role}.\n\n`;
    if (prefix.length + turn.content.length > 10_000)
      throw new Error("split_provenance_capture");
    const start = Array.from(prefix).length;
    return {
      ...capture,
      text: prefix + turn.content,
      turns: [
        {
          turn: 0,
          start,
          end: start + Array.from(turn.content).length,
          complete: true,
        },
      ],
    };
  });
}
