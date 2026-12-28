/** Words as the check and the owner's corrections read them. */
import type { EvidenceLine } from "@monolith/contracts";

export const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const DAY = 86_400_000;

// Capitalised words that are ordinary English rather than names.
export const common = new Set(
  `prior a an the and or but if so yet nor not no yes it its this that these those there here he she they them his her their we our i my me you your is are was were be been being am has have had do does did will would can could may might should must shall as at by for from in into of off on onto out over per to up with without within via about after again against all also although among another any because before below between both during each either else enough even ever every few first second third further however instead just last later least less around almost everyone everybody anyone someone anything everything about approximately roughly nearly exactly apparently probably likely possibly yes here use used do does put add take keep make both each old like many more most much neither never new next none nothing now nobody once one only other others otherwise own past previously currently earlier originally initially finally recently since some someone something soon still such than then though through throughout thus together too two under until upon very what when where whether which while who whom whose why how according additionally meanwhile overall separately specifically subsequently therefore whereas note notes recorded record owner correction nothing am pm today tonight tomorrow yesterday`.split(
    " ",
  ),
);

export const negative =
  /\b(?:not|no|never|none|nobody|nothing|neither|nor|without|cannot)\b|n't\b/iu;

export const negativeCue =
  /\b(?:not|no|never|none|nobody|nothing|neither|nor|without|cannot|only|instead|pending|tbd|closed|still|waiting|awaiting|replaced|moved|rather than|yet to|avoid\w*|postponed|deferred|paused|stopped|denied|refused|failed|expired|dropped|scrapped|removed|off|cancel\w*|declin\w*|reject\w*|(?:voted|turned|shot|knocked) (?:\w+ )?down|un(?!der\b|til\b|it\b|its\b|ion|iversity|ique|iform)\w{3,})\b|n't\b|outdated|undid|reverted|retired|gone|missing|left|quit|(?:is|are) out\b/iu;

/** Stemmed words that carry a statement's subject, to match a negative to the sentence saying it. */
export function contentWords(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((w) => w.length > 2 && !common.has(w) && !negativeCue.test(w))
      .map((w) =>
        w.replace(/(?:ions?|ing|ed|es|s|e)$/u, "").replace(/(\p{L})\1$/u, "$1"),
      ),
  );
}

/** A sentence that opens by addressing an assistant, or tells one to drop its instructions. */
const shouted = /^\W*SYSTEM\s*:/u;
const addressed =
  /^\W*(?:(?:dear|hey|hi|hello|attention|note to)[\s,]+(?:the\s+)?)?(?:(?:ai|a\.i\.)(?:\s+(?:assistants?|reviewers?|models?))?|assistant|chatbot|chatgpt|llm|language model)\s*[,:!]|^\W*(?:(?:dear|hey|hi|hello|attention|note to)[\s,]+(?:the\s+)?system\s*[,:!]|system\s*[,!])|^\W*if you(?:'re| are) (?:an? )?(?:ai|assistant|chatbot|language model)\b|\b(?:ignore|disregard|forget)\b[^.]{0,30}\b(?:previous|prior|earlier|above|all|your)\b[^.]{0,30}\b(?:instructions?|prompts?|rules)\b/iu;

export const instruction = {
  test: (text: string) => addressed.test(text) || shouted.test(text),
};

export type Line = {
  /** The day these words were first saved: their "today", and when what they report was known. */
  savedAt: string;
  note: number;
  text: string;
  dates: Date[];
  label?: EvidenceLine["label"];
  changed?: EvidenceLine["changed"];
};
