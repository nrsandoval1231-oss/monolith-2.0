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

/**
 * A correction quote's offsets belong to the correction text, not to a note
 * revision, so it opens the note itself rather than highlighting the wrong words.
 */
export function directLocation(
  passage: Parameters<typeof passageLocation>[0] & { correctionId?: string },
) {
  return passage.correctionId ? undefined : passageLocation(passage);
}
