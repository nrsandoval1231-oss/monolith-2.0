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
