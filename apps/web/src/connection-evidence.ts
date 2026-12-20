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
