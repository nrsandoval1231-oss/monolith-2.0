import type { MemoryEvidence } from "@monolith/contracts";

const normalized = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ") ?? "";
const declaration =
  /\b(?:also known as|formerly known as|formerly called|renamed to|aka)\b/iu;
const disqualified =
  /\b(?:not|might|may|could|should|would|if|unless|proposed|possibly|tentative|candidate)\b/iu;
const retractedName =
  /^(?:this|that|it|the (?:name|alias|label))\s+(?:was|is)\s+(?:only |just |merely )?(?:(?:an? )?(?:draft|proposal|placeholder|proposed name|tentative name)|withdrawn|retracted|incorrect)\b/iu;

function edges(source: MemoryEvidence) {
  if (
    source.attribution !== "owner" ||
    source.temporalState !== "current" ||
    !declaration.test(source.quote)
  )
    return [];
  const names = new Map(
    source.entities.map((name) => [normalized(name), name]),
  );
  return (source.quote.match(/[^.!?;\n]+[.!?;]?/gu) ?? []).flatMap(
    (clause, index, assertions) => {
      if (
        clause.endsWith("?") ||
        disqualified.test(clause) ||
        retractedName.test(assertions[index + 1]?.trim() ?? "")
      )
        return [];
      const parts = clause.split(declaration);
      if (parts.length !== 2) return [];
      const before = normalized(parts[0]!).replace(/ (?:is|was)$/u, "");
      const after = normalized(parts[1]!);
      const left = [...names.keys()].filter(
        (name) => name && ` ${before}`.endsWith(` ${name}`),
      );
      const right = [...names.keys()].filter(
        (name) => name && `${after} `.startsWith(`${name} `),
      );
      if (left.length !== 1 || right.length !== 1 || left[0] === right[0])
        return [];
      return [[names.get(left[0]!)!, names.get(right[0]!)!] as const];
    },
  );
}

/** Use explicitly declared alternate names for candidate recall only.
 * Refuse an alias that points to multiple other names in the eligible sources. */
export function declaredAliases(sources: readonly MemoryEvidence[]) {
  const related = new Map<string, Map<string, string>>();
  for (const [from, to] of sources.flatMap(edges)) {
    for (const [name, alias] of [
      [from, to],
      [to, from],
    ]) {
      const key = normalized(name!);
      const options = related.get(key) ?? new Map<string, string>();
      options.set(normalized(alias!), alias!);
      related.set(key, options);
    }
  }
  return (name: string) => {
    const options = related.get(normalized(name));
    if (options?.size !== 1) return undefined;
    const [key, alias] = options.entries().next().value!;
    return related.get(key)?.size === 1 ? alias : undefined;
  };
}
