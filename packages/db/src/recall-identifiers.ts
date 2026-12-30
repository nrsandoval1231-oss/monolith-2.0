/** Keep punctuation inside identifiers so a prefix, suffix or nearby number
 * cannot match a different ticket, reference or version. */
const tokenPattern = /[\p{L}\p{N}]+(?:[._:/-][\p{L}\p{N}]+)*/gu;
const yearPattern = /^(?:19\d{2}|20\d{2})$/u;
const decimalPattern = /^\d+\.\d+$/u;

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

/**
 * Extended identifier extraction for note search:
 * - primary: strict alphanumeric identifiers (TG-4417, E-25-10838, LP-2A, 214B, x4126),
 *   multi-segment numeric codes (555-0148, 4/0), and standalone 4–10 digit codes excluding
 *   plain calendar years (60233, 4162, 4126).
 * - secondary: distinctive 4+ digit numeric cores embedded in primary identifiers (4417 from TG-4417,
 *   10838 from E-25-10838, 4126 from x4126) so abbreviated note mentions ("4417 at 1,365") still match
 *   without colliding with nearby transposed numbers (4471).
 */
export function recallExtendedIdentifiers(text: string): {
  primary: string[];
  secondary: string[];
} {
  const normalized = text.normalize("NFKC").toLowerCase();
  const tokens = normalized.match(tokenPattern) ?? [];
  const primary = new Set<string>();
  const secondary = new Set<string>();

  for (const token of tokens) {
    if (token.length < 2 || token.length > 80) continue;
    const hasLetter = /\p{L}/u.test(token);
    const hasDigit = /[0-9]/u.test(token);
    if (!hasDigit) continue;

    if (hasLetter && token.length >= 3) {
      primary.add(token);
      // Extract distinctive 4+ digit numeric cores for abbreviated references
      for (const core of token.match(/\d{4,10}/gu) ?? []) {
        if (!yearPattern.test(core)) secondary.add(core);
      }
      continue;
    }

    // Multi-segment numeric identifiers (phone numbers 555-0148, wire gauge 4/0, etc.)
    if (
      !hasLetter &&
      /[._:/-]/u.test(token) &&
      !decimalPattern.test(token) &&
      !/^\d{1,2}\/\d{1,2}\/\d{2,4}$/u.test(token)
    ) {
      primary.add(token);
      continue;
    }

    // Standalone 4-10 digit codes (PO 60233, ext 4162, meter unit 4408), excluding calendar years
    if (!hasLetter && /^\d{4,10}$/u.test(token) && !yearPattern.test(token)) {
      primary.add(token);
    }
  }

  for (const p of primary) secondary.delete(p);
  return {
    primary: [...primary],
    secondary: [...secondary],
  };
}

/** PostgreSQL uses the same token boundaries before the shortlist is cut. */
export function identifierTokensSql(source: string): string {
  return `ARRAY(SELECT token[1] FROM regexp_matches(
    lower(normalize(${source}, NFKC)), '([[:alnum:]]+(?:[._:/-][[:alnum:]]+)*)', 'g'
  ) AS token)`;
}
