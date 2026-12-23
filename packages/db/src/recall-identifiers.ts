/** Keep punctuation inside identifiers so a prefix, suffix or nearby number
 * cannot match a different ticket, reference or version. */
const tokenPattern = /[\p{L}\p{N}]+(?:[._:/-][\p{L}\p{N}]+)*/gu;

export function recallIdentifiers(text: string): string[] {
  const tokens = text.normalize("NFKC").toLowerCase().match(tokenPattern) ?? [];
  return [
    ...new Set(
      tokens.filter(
        (token) =>
          token.length >= 3 &&
          token.length <= 80 &&
          /\p{L}/u.test(token) &&
          /[0-9]/u.test(token),
      ),
    ),
  ];
}

/** A request for the record itself is answered by the verified quotation. */
export function asksForIdentifierRecord(
  question: string,
  ids: readonly string[],
): boolean {
  if (!ids.length) return false;
  const text = question
    .normalize("NFKC")
    .toLowerCase()
    .replace(tokenPattern, (token) => (ids.includes(token) ? "<ref>" : token))
    .replace(/[?.!]+$/u, "")
    .trim();
  const request = text.replace(
    /^(?:please |(?:can|could|would) you (?:please )?)/u,
    "",
  );
  const reference = String.raw`(?:the )?(?:(?:record|reference|note|entry|item|issue|ticket|incident|invoice|tag|code|case|report)\s+(?:(?:for|with|about|on|under|labeled|named) )?)?<ref>`;
  return new RegExp(
    String.raw`^(?:(?:find|show|open|locate|pull up|look up|retrieve|read)(?: me)? ${reference}|what (?:is|was) ${reference}(?: (?:about|for))?|what (?:does|did) ${reference} (?:refer to|identify|denote|mean)|what (?:happened|did i (?:write|record|note)) (?:with|for|about|under|on) ${reference}|(?:which|what) (?:note|record|entry) (?:mentions|contains|has|records|is for) ${reference})$`,
    "u",
  ).test(request);
}

export function identifierStatusClaims(
  quote: string,
  ids: readonly string[],
  includePast = false,
): Array<{ identifier: string; state: string }> {
  const state = String.raw`(?:open|closed|resolved|pending|blocked|paused|approved|rejected|declined|cancelled|canceled|completed|withdrawn|retired|active|inactive|archived|shipped|on hold|in progress)`;
  const declaration = new RegExp(
    String.raw`(?<![\p{L}\p{N}._:/-])(${tokenPattern.source})( (?:status|state)(?: is| was|\s*[:=–—])?| (?:is|was|remains|has been)|\s*[:=–—])\s*(${state})\b(?![\p{L}\p{N}_\u2010\u2011-])`,
    "giu",
  );
  return quote
    .split(/(?<=[.!?])\s+|[;\n]/u)
    .flatMap((clause, index, assertions) => {
      if (
        clause.trimEnd().endsWith("?") ||
        /\b(?:not|never|no longer|if|unless|might|may|could|should|proposed|tentative|hypothetical|rumou?red|illustrative)\b/iu.test(
          clause,
        ) ||
        /^(?:this|that|it) (?:is no longer true|(?:was|is) (?:only a proposal|withdrawn|incorrect))\b/iu.test(
          assertions[index + 1]?.trim() ?? "",
        )
      )
        return [];
      return [
        ...clause.normalize("NFKC").toLowerCase().matchAll(declaration),
      ].flatMap(([, identifier, connector, value]) =>
        identifier &&
        connector &&
        value &&
        ids.includes(identifier) &&
        (includePast || !/\bwas\b/iu.test(connector))
          ? [{ identifier, state: value.replace(/^cancelled$/u, "canceled") }]
          : [],
      );
    });
}

/** PostgreSQL uses the same token boundaries before the shortlist is cut. */
export function identifierTokensSql(source: string): string {
  return `ARRAY(SELECT token[1] FROM regexp_matches(
    lower(normalize(${source}, NFKC)), '([[:alnum:]]+(?:[._:/-][[:alnum:]]+)*)', 'g'
  ) AS token)`;
}
