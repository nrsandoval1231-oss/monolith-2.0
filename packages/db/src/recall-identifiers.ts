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

/** PostgreSQL uses the same token boundaries before the shortlist is cut. */
export function identifierTokensSql(source: string): string {
  return `ARRAY(SELECT token[1] FROM regexp_matches(
    lower(normalize(${source}, NFKC)), '([[:alnum:]]+(?:[._:/-][[:alnum:]]+)*)', 'g'
  ) AS token)`;
}
