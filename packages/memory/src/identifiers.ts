/** Does a claim join two identifiers that the cited text joins differently? When unsure: no. */

/** Letters with a run of digits (TG-4417, CX9-208814), or a long run of digits alone. */
const TOKEN = /[\p{L}\p{N}]+(?:[._/-][\p{L}\p{N}]+)*/gu;
const measure =
  /^\d+(?:st|nd|rd|th|s|x|k|m|mm|cm|km|kg|mb|gb|tb|mw|kw|am|pm)$/u;
function identifiers(text: string) {
  return [
    ...new Set(
      (
        text
          .normalize("NFKC")
          .replace(/[\u2010-\u2015\u2212]/gu, "-")
          .match(TOKEN) ?? []
      )
        .map((t) => t.toLowerCase())
        .filter(
          (t) =>
            !measure.test(t) &&
            (/^\d{5,}$/u.test(t) || (/\p{L}/u.test(t) && /\d{2}/u.test(t))),
        ),
    ),
  ];
}
/** TG-4417 and TG-4471 are the same sort of thing; TG-4417 and CX9-208814 are not. */
const shape = (id: string) => id.replace(/\d+/gu, "#");

/**
 * The two-identifier statements of one sentence or line. A sentence listing several pairs counts only
 * when every clause that names an identifier names exactly two; otherwise nothing is concluded.
 */
function pairs(text: string): Array<[string, string]> {
  if (/\brespectively\b/iu.test(text)) return [];
  const clauses = text
    .split(/[;\n|,]|[.!?](?=\s)|\b(?:and|but|while|whereas)\b/iu)
    .map(identifiers)
    .filter((ids) => ids.length);
  const groups = clauses.every((ids) => ids.length === 2)
    ? clauses
    : [identifiers(text)];
  return groups.flatMap((ids) =>
    ids.length === 2 && shape(ids[0]!) !== shape(ids[1]!)
      ? [ids as [string, string]]
      : [],
  );
}

/** True only when the cited text clearly pairs one of two joined identifiers with another. */
export function mispaired(claim: string, cited: string[]): boolean {
  if (cited.some((text) => /\brespectively\b/iu.test(text))) return false;
  const links = cited.flatMap(pairs);
  const together = cited.map(identifiers);
  return pairs(claim).some(([a, b]) => {
    // Named side by side in a sentence with nothing else to choose from, or paired outright.
    if (
      together.some(
        (ids) => ids.length === 2 && ids.includes(a) && ids.includes(b),
      ) ||
      links.some((link) => link.includes(a) && link.includes(b))
    )
      return false;
    const elsewhere = (id: string, partner: string) =>
      links.some(
        (link) =>
          link.includes(id) &&
          link.some((o) => o !== id && shape(o) === shape(partner)),
      );
    return elsewhere(a, b) || elsewhere(b, a);
  });
}
