const flatten = (text: string) => text.trim().replace(/\s+/gu, " ");

/**
 * A single-line passage of a note that begins shortly before the searched
 * words, so it stays visible when the passage is clamped to a few lines.
 */
export function matchingPassage(text: string, query: string, limit = 160) {
  const plain = flatten(text);
  const lower = plain.toLowerCase();
  const wanted = flatten(query).toLowerCase();
  const match =
    [wanted, ...wanted.split(" ").filter((part) => part.length > 2)]
      .map((part) => (part ? lower.indexOf(part) : -1))
      .find((index) => index >= 0) ?? 0;
  const start = Math.max(0, [...plain.slice(0, match)].length - 30);
  return clip(plain, limit, start);
}

/** Cut by code point and mark whatever was left out. */
export function clip(text: string, limit = 160, start = 0) {
  const points = [...text];
  const end = start + limit;
  return (
    (start ? "…" : "") +
    points.slice(start, end).join("").trim() +
    (end < points.length ? "…" : "")
  );
}
