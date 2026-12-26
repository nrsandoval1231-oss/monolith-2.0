type ConnectionSummary = {
  type: string;
  status: "accepted" | "rejected" | "suggested";
  provenance?: "explicit" | "inferred";
};

export function connectionSummary(connection: ConnectionSummary) {
  const review =
    connection.status === "accepted"
      ? "Confirmed by you"
      : connection.status === "rejected"
        ? "Rejected"
        : "Suggested";
  const basis =
    connection.provenance === "explicit"
      ? "Stated in the notes"
      : connection.provenance === "inferred"
        ? "Inferred from the passages"
        : undefined;
  return [connection.type.replaceAll("_", " "), review, basis]
    .filter(Boolean)
    .join(" · ");
}

export function passageLocation(passage: {
  noteVersion?: number;
  spanStart?: number;
  spanEnd?: number;
}) {
  const { noteVersion, spanStart, spanEnd } = passage;
  return noteVersion !== undefined &&
    spanStart !== undefined &&
    spanEnd !== undefined
    ? { version: noteVersion, start: spanStart, end: spanEnd }
    : undefined;
}

export type PassageLocation = {
  version: number;
  start: number;
  end: number;
  /** Set when the offsets are into this correction's text, not a revision's. */
  correctionId?: string;
};

export function directLocation(
  passage: Parameters<typeof passageLocation>[0] & { correctionId?: string },
): PassageLocation | undefined {
  const location = passageLocation(passage);
  return location && passage.correctionId
    ? { ...location, correctionId: passage.correctionId }
    : location;
}

/** Where an extracted statement was read from: a note revision or a correction. */
export function evidenceLocation(item: {
  sourceKind: "capture" | "correction";
  noteVersion?: number;
  spanStart: number;
  spanEnd: number;
  correctionId: string | null;
}): PassageLocation | undefined {
  const location = {
    version: item.noteVersion ?? 0,
    start: item.spanStart,
    end: item.spanEnd,
  };
  if (item.sourceKind === "capture") return location;
  return item.correctionId
    ? { ...location, correctionId: item.correctionId }
    : undefined;
}

const literal = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where a keyword query shows in a note's text, in code points: the whole query
 * if it is there, else the words found on the line holding most of them. Nothing
 * when the match is only in the title or a tag.
 */
export function keywordLocation(text: string, query: string) {
  const words = query.trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return undefined;
  const span = (from: number, to: number) => ({
    start: [...text.slice(0, from)].length,
    end: [...text.slice(0, to)].length,
  });
  const phrase = new RegExp(words.map(literal).join("\\s+"), "iu").exec(text);
  if (phrase) return span(phrase.index, phrase.index + phrase[0].length);
  const wanted = words
    .map((word) =>
      word.replace(/^[,.;:!?"'()[\]{}“”‘’…]+|[,.;:!?"'()[\]{}“”‘’…]+$/gu, ""),
    )
    .filter(Boolean)
    .map((word) => new RegExp(literal(word), "iu"));
  let best: { found: number; from: number; to: number } | undefined;
  for (const line of text.matchAll(/[^\r\n]+/gu)) {
    // Not flatMap: it would spread a match into its strings.
    const hits = wanted
      .map((pattern) => pattern.exec(line[0]))
      .filter((hit) => hit !== null);
    if (!hits.length || (best && best.found >= hits.length)) continue;
    best = {
      found: hits.length,
      from: line.index + Math.min(...hits.map((hit) => hit.index)),
      to:
        line.index + Math.max(...hits.map((hit) => hit.index + hit[0].length)),
    };
  }
  return best && span(best.from, best.to);
}
