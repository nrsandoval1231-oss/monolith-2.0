const verificationAction =
  /\b(?:verif(?:y|ies|ied|ication)|check(?:s|ed|ing)?|review(?:s|ed|ing)?|audit(?:s|ed|ing)?)\b/iu;
const independence =
  /\b(?:independent(?:ly)?|separate(?:ly)? from|outside (?:of )?|without being part of)\b/iu;
const execution =
  /\b(?:execut(?:e[sd]?|ing)|implement(?:s|ed|ing)?|deliver(?:s|ed|ing)?|carr(?:y|ies|ied) out)\b/iu;
const responsibility =
  /\b(?:responsibilit(?:y|ies)|dut(?:y|ies)|accountabilit(?:y|ies)|ownership|roles?)\b/iu;
const uncertain =
  /\b(?:unclear|uncertain|ambiguous|unassigned|unresolved|undecided|unconfirmed|not (?:clear|assigned|settled))\b/iu;
const qualification =
  /\b(?:not|never|no longer|allegedly|reportedly|might|may|could|would|if|unless)\b/iu;

function isQualified(clause: string) {
  // Mask calendar expressions only for the modality check, preserving quoted names.
  return qualification.test(
    clause
      .replace(/\bmay(?=\s+\d{1,4}\b)/giu, "month")
      .replace(
        /\b(every|each|last|this|next|in|during|until|since|through|starting|from|by|before|after|early|late|mid|on \d{1,2})\s+may\b/giu,
        "$1 month",
      ),
  );
}

function clauses(text: string) {
  // Keep punctuation until questions have been excluded from assertions.
  return (text.match(/[^.!?;\n]+[.!?;]*/gu) ?? [])
    .filter((part) => !part.includes("?"))
    .map((part) => part.replace(/[.!;]+$/u, "").trim());
}

// Restrict consequences to the same stated premise. Unknown or negated
// conditions may still retrieve the verifier's role, never a predicted result.
function verificationOutcome(premise: string) {
  const outcome = premise
    .trim()
    .match(
      /^(?:the )?independent (?:verification|check|review|audit) (fails?|failed|passes|pass|passed|succeeds?|succeeded)[?.!]*$/iu,
    )?.[1];
  return outcome ? (/^fail/iu.test(outcome) ? "failed" : "passed") : undefined;
}

/** Match the assertion requested by a narrow role or uncertainty question.
 * Shared vocabulary can nominate passages, but cannot prove an actor's role. */
export function recallEvidenceIntent(question: string) {
  const actorQuestion =
    /^(?:who\b|(?:name|identify) (?:the )?(?:team|group|project|person|organization)\b|which (?:team|group|project|person|organization)\b)/iu.test(
      question,
    );
  const verification =
    verificationAction.test(question) && independence.test(question);
  const premise = verification
    ? question.match(
        /^what (?:(?:(?:would|will|could) happen|happens) )?if\s+(.+)$/iu,
      )?.[1]
    : undefined;
  const counterfactual = Boolean(premise);
  const outcome = premise && verificationOutcome(premise);
  const identify = question.match(
    /^(?:[Ww]hich) ([\p{Lu}][\p{L}'’-]+) (owns?|leads?|manages?|supervises?)\b/u,
  );
  const givenName =
    identify &&
    !/^(?:Team|Group|Project|Person|Organization)$/iu.test(identify[1]!)
      ? identify[1]
      : undefined;
  const personRole = givenName
    ? new RegExp(
        `(?:^|[^\\p{L}])(${givenName} [\\p{Lu}][\\p{L}'’-]+(?: [\\p{Lu}][\\p{L}'’-]+)?) ${identify![2]}\\b`,
        "gu",
      )
    : undefined;
  const identitiesOf = (
    quote: string,
    appliesToRole: (clause: string) => boolean = () => true,
  ) =>
    clauses(quote)
      .filter((clause) => !isQualified(clause) && appliesToRole(clause))
      .flatMap((clause) =>
        personRole
          ? [...clause.matchAll(personRole)].map((match) => match[1]!)
          : [],
      );
  const asksForUnclearRoles =
    responsibility.test(question) && uncertain.test(question);
  const singleActorRole =
    actorQuestion &&
    !/,|\band\s+(?:who|which|checks?|verif\w+|deliver\w+|execut\w+)\b/iu.test(
      question,
    );
  const affirmativeVerification = (quote: string) =>
    clauses(quote).some(
      (clause) =>
        verificationAction.test(clause) &&
        independence.test(clause) &&
        !isQualified(clause),
    );
  const condition = (quote: string) =>
    clauses(quote).some((clause) => {
      const parts = clause.match(/^if\s+([^,]+),\s*(.+)/iu);
      if (!parts || !outcome) return false;
      const [, conditionText, consequence] = parts as [string, string, string];
      return (
        verificationOutcome(conditionText) === outcome &&
        !uncertain.test(consequence) &&
        !/\b(?:perhaps|possibly|maybe|might|may|could|allegedly|reportedly)\b/iu.test(
          consequence,
        ) &&
        !/\b(?:cannot|can't|don't|do not) (?:say|know|tell|predict)\b/iu.test(
          consequence,
        ) &&
        /^(?:then\b|.+\b(?:will|must|would|shall)\b)/iu.test(consequence)
      );
    });
  const filter = asksForUnclearRoles
    ? (quote: string) =>
        clauses(quote).some((c) => responsibility.test(c) && uncertain.test(c))
    : personRole
      ? (quote: string) => identitiesOf(quote).length > 0
      : counterfactual
        ? (quote: string) => affirmativeVerification(quote) || condition(quote)
        : singleActorRole && verification
          ? affirmativeVerification
          : singleActorRole && execution.test(question)
            ? (quote: string) =>
                clauses(quote).some((c) => execution.test(c) && !isQualified(c))
            : undefined;
  return {
    filter,
    givenName,
    roleObject: givenName ? question.slice(identify![0].length) : "",
    identitiesOf,
    outcome,
    consequence: counterfactual ? condition : undefined,
    keywords:
      verification && (counterfactual || singleActorRole)
        ? ["verifies", "independently", "audits", "checks"]
        : singleActorRole && execution.test(question)
          ? ["implements", "executes", "delivers"]
          : [],
  };
}
