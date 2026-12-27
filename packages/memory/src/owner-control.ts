/** What the owner's corrections and rejections rule out, whatever the cited sentences say. */
import {
  contentWords,
  MONTHS,
  negative,
  negativeCue,
  normal,
  properNames,
  written,
  type Line,
} from "./text";

const cancellation =
  /\b(?:cancell?(?:ed|s|ation)?|called off|scrapped|(?:vot|turn|shoot|shot|knock)(?:ed)? (?:\w+ )?down)\b/iu;

/** Phrases that look negative but leave the statement affirmative. */
const affirmative =
  /\b(?:(?:do not|don't) (?:forget|miss)|not (?:only|just)|no (?:later|more|less|earlier|sooner) than|nothing but|can't wait|no problem)\b|\b(?:not|never)\b[^.;,]*?\b(?:until|unless)\b/giu;

/** Saying no without a "not": what was declined or voted down was not allowed. */
const prohibition =
  /\b(?:(?:failed|yet) to|avoid(?:s|ed|ing)?(?!\s*(?:[).,;]|too\b|$))|declin\w*|refus\w*|den(?:y|ied|ies)|forbid\w*|forbade|prohibit\w*|banned|vetoed|reject\w*|disallow\w*|unapproved|unauthori[sz]ed|(?:voted|turned|shot|knocked) (?:\w+ )?down)\b/iu;

/** Words that only say whether something was permitted; the action follows them. */
const modal =
  /^(?:allow|permit|authoris|authoriz|approv|abl|been|yet|actual|ever|supposed|given)/u;

/** Wording that leaves something possible or intended. "May 5" and "in May" name the month. */
const hedge =
  /\b(?:might|could|(?:plan(?:s|ned|ning)?|hop(?:es?|ed|ing)|want(?:s|ed|ing)?|intend(?:s|ed|ing)?) to|consider(?:s|ing)|thinking (?:of|about))\b|(?<!\b(?:in|by|of|on|until|till|since|from|next|last|early|late|mid|this)\s)\bmay\b(?!\s+\d)/iu;

/** Wording with which a claim keeps that open. */
const keepsHedge =
  /\b(?:may|might|could|can|should|would|will|if|whether|plan\w*|hop\w+|want\w*|intend\w*|consider\w*|think\w*|expect\w*|possib\w+|potential\w*|propos\w+|option\w*|maybe|perhaps|tentative\w*|estimat\w+|offer\w*|allow\w*|permit\w*|pending|need\w*)\b/iu;

/**
 * Does the cited text say the opposite of the claim? Only the clauses closest to the claim are asked, so
 * that a sentence which merely shares a name cannot outvote the one about the same action.
 */
export function contradicted(claim: string, evidence: Line[], least = 3) {
  // "$30, not $40" holds both sides on purpose.
  if (/,\s*not\s+\$?\d/iu.test(claim)) return false;
  const words = contentWords(claim);
  const names = contentWords(properNames(claim).join(" "));
  const clauses = evidence
    .flatMap((line) =>
      normal(line.text).split(
        /[.;!?]\s|,\s|;|[()]|\b(?:but|instead|so|although)\b/iu,
      ),
    )
    .map((clause) => {
      const theirs = contentWords(clause);
      const score = [...words]
        // Whether it was allowed is what is being compared; it does not say what the sentence is about.
        .filter((w) => theirs.has(w) && !/^(?:allow|permit)/u.test(w))
        .reduce((sum, w) => sum + (names.has(w) ? 1 : 2), 0);
      return { clause, theirs, score };
    });
  const closest = (list: typeof clauses, least: (clause: string) => number) => {
    const best = Math.max(0, ...list.map((c) => c.score));
    return list.filter((c) => c.score === best && best >= least(c.clause));
  };
  const denial = negative.exec(claim) ?? prohibition.exec(claim);
  if (!denial) {
    // Calling something off contradicts any claim about it taking place.
    const matching = closest(clauses, (c) =>
      cancellation.test(c) ? 1 : least,
    );
    return (
      matching.length > 0 &&
      matching.every(({ clause }) => {
        const plain = clause.replace(affirmative, " ");
        if (cancellation.test(plain) && !cancellation.test(claim)) return true;
        // What might or is meant to happen has not happened.
        if (hedge.test(plain) && !keepsHedge.test(claim)) return true;
        // The negation must be of something the claim says, not of an aside.
        const not = negative.exec(plain);
        const at = not ?? prohibition.exec(plain);
        if (!at) return false;
        // "declined the request to paint it": what was declined can be further on than what was "not".
        const next = contentWords(
          plain
            .slice(at.index + at[0].length)
            .split(/\s+/u)
            .filter(Boolean)
            .slice(0, not ? 3 : 8)
            .join(" "),
        );
        const denied = next.size
          ? next
          : contentWords(plain.slice(0, at.index));
        return [...denied].some((w) => words.has(w));
      })
    );
  }
  // A denial, against a sentence that says the same action may or did happen.
  const action = [
    ...contentWords(
      claim
        .slice(denial.index + denial[0].length)
        .split(/\s+/u)
        .filter(Boolean)
        .slice(0, 3)
        .join(" "),
    ),
  ].find((w) => !modal.test(w));
  if (!action) return false;
  const matching = closest(
    clauses.filter((c) => c.theirs.has(action)),
    () => least,
  );
  return (
    matching.length > 0 &&
    !matching.some(
      ({ clause }) => negativeCue.test(clause) || prohibition.test(clause),
    )
  );
}

/** Wording that presents an old value as old. */
export const history =
  /\b(?:previous(?:ly)?|original(?:ly)?|earlier|former(?:ly)?|used to|initial(?:ly)?|at first|before|old(?:er)?|no longer|had been|changed from|replaced|superseded|outdated|corrected from)\b/iu;

/** The hard values a statement turns on, by kind. */
function values(text: string) {
  const plain = normal(text.replace(/ \((?:owner|marked)[^)]*\)$/u, ""));
  return [
    new Set(plain.match(/\d+(?:\.\d+)?/gu)),
    new Set(
      plain
        .toLowerCase()
        .match(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gu),
    ),
    new Set(properNames(plain.replace(/^\W*\p{Lu}\p{Ll}+/u, ""))),
  ];
}

/** What a correction sets aside: "not 11", "instead of Tuesday", "no longer 40", "was 11, now 2". */
const setAside =
  /\b(?:not|instead of|rather than|no longer(?: (?:at|on|in|with|the))?)\s+[^,.;()]+|\bwas\s+[^,.;()]+(?=[,;]?\s*(?:but\s+)?(?:it(?: is|'s) )?now\b)/giu;

/**
 * Does the claim give as current a value its note's correction only names to deny it? "2 pm, not 11" is no
 * support for 11.
 */
export function denied(claim: string, corrections: Line[]) {
  if (history.test(claim)) return false;
  const bare = (text: string) =>
    normal(text.replace(/ \((?:owner|marked)[^)]*\)$/u, ""));
  // Numbers, weekdays and names, the opening one included.
  const given = (text: string) => [
    ...values(text).slice(0, 2),
    new Set(properNames(text)),
  ];
  // The claim may itself say "2 pm, not 11".
  const stated = given(bare(claim).replace(setAside, " "));
  return corrections.some((correction) => {
    const text = bare(correction.text);
    const aside = text.match(setAside);
    if (!aside) return false;
    const gone = given(aside.join(" . "));
    const stands = given(text.replace(setAside, " "));
    return stated.some((kind, k) =>
      [...kind].some((v) => gone[k]!.has(v) && !stands[k]!.has(v)),
    );
  });
}

/** The figures, days and months a text states. */
function hardFacts(text: string) {
  const [numbers, weekdays] = values(text);
  const months = normal(text)
    .match(/\b[\p{L}]+\b/gu)
    ?.filter((w) => w !== "may" && MONTHS.includes(w.toLowerCase()));
  return new Set([
    ...numbers!,
    ...weekdays!,
    ...(months ?? []).map((w) => w.toLowerCase()),
  ]);
}

/**
 * Most of the claim is something the owner rejected in a note it cites. A claim with another figure or day
 * in the place of the rejected one says something else.
 */
export function restates(
  claim: string,
  cited: Line[],
  rejected: Array<{ note: number; text: string }>,
) {
  const words = [...contentWords(claim)];
  const stated = hardFacts(claim);
  return rejected.some(({ note, text }) => {
    if (!cited.some((line) => line.note === note)) return false;
    const theirs = contentWords(text);
    const facts = hardFacts(text);
    const replaced =
      [...stated].some((v) => !facts.has(v)) &&
      [...facts].some((v) => !stated.has(v));
    return (
      !replaced && words.filter((w) => theirs.has(w)).length * 2 > words.length
    );
  });
}

/** Does the claim say only what the correction says: every figure, name, letter and telling word of it? */
export function agrees(claim: string, corrections: Line[]) {
  const text = corrections
    .map((line) => line.text.replace(/ \([^()]*\)$/u, ""))
    .join(" ");
  const theirs = contentWords(text);
  const facts = hardFacts(text);
  const names = new Set(properNames(claim));
  return (
    [...hardFacts(claim)].every((v) => facts.has(v)) &&
    [...names].every((name) => written(name, text)) &&
    [...contentWords(claim)].every((w) => theirs.has(w) || names.has(w)) &&
    // "type A" and "type O" differ by a letter.
    [...claim.matchAll(/(?<=\s)\p{Lu}(?![\p{L}\p{N}'])/gu)].every(([letter]) =>
      written(letter, text),
    )
  );
}
