const roleLabels: Record<string, string> = {
  lead: "(?:team |project )?(?:lead|leader|head)",
  leads: "(?:team |project )?(?:lead|leader|head)",
  supervise: "supervisor",
  supervises: "supervisor",
  maintain: "(?:primary )?maintainer",
  maintains: "(?:primary )?maintainer",
  manage: "(?:team |project )?manager",
  manages: "(?:team |project )?manager",
  managed: "(?:team |project )?manager",
  own: "(?:owner|proprietor)",
  owns: "(?:owner|proprietor)",
  create: "creator",
  creates: "creator",
  created: "creator",
  design: "designer",
  designs: "designer",
  designed: "designer",
};

const normalized = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’]/gu, "'")
    .replace(/\s+/gu, " ")
    .trim();
const escapePattern = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** Bind a possessive role to an explicit subject in the same source,
 * including an adjacent definition with an aside about other entities. */
export function supportsPossessiveRole(
  quote: string,
  requested: readonly string[],
  role: string,
  historical = false,
): boolean {
  const label = roleLabels[role.toLowerCase()];
  if (!label) return false;
  const sentences = quote.match(/[^.!?;\n]+[.!?;]?/gu) ?? [];
  return requested.some((entity) => {
    const name = escapePattern(normalized(entity));
    if (!name) return false;
    const definition = new RegExp(
      `^(?:the )?${name} (?:is|was) (?:a|an|the) \\S`,
      "u",
    );
    const explicitRole = new RegExp(
      `^(?:(?:the )?${name}'s|the ${name}) ${label} ${historical ? "was" : "is"} [\\p{L}][\\p{L}' -]*(?:[.!;]|$)`,
      "u",
    );
    const pronounRole = new RegExp(
      `^its ${label} ${historical ? "was" : "is"} [\\p{L}][\\p{L}' -]*(?:[.!;]|$)`,
      "u",
    );
    return sentences.some((sentence, index) => {
      const claim = normalized(sentence);
      if (
        claim.includes("?") ||
        /\b(?:not|never|unassigned|unknown|unclear|pending|tentative|undecided|vacant|to be|no one|nobody)\b/u.test(
          claim,
        )
      )
        return false;
      if (explicitRole.test(claim)) return true;
      const prior = normalized(sentences[index - 1] ?? "");
      return (
        pronounRole.test(claim) &&
        definition.test(prior) &&
        prior.endsWith(".") &&
        !/\b(?:while|whereas|but|unless|if|until|although)\b/u.test(prior)
      );
    });
  });
}
