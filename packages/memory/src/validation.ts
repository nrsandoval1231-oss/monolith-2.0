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
  // One malformed candidate is dropped; a reply with none that is well-formed is a failure.
  let invalid = 0;
  const check = (c: CandidateInput) => {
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
  };
  const valid = inputs.flatMap((c) => {
    try {
      return [check(c)];
    } catch {
      invalid++;
      return [];
    }
  });
  if (invalid && !valid.length) throw new Error("invalid_provenance");
  return valid.filter(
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
