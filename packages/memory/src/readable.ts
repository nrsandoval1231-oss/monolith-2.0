/** What is cut from a claim before the reader sees it: note references and remarks on what is missing. */
import { contentWords, negative, type Line } from "./text";

/** References to numbered notes and sentences mean nothing to the reader. */
const span = String.raw`(?:\s*(?:[-\u2010-\u2015\u2212]|to\b|through\b)\s*`;

const noteNumber = String.raw`\[?\d+${span}\d+)?\]?`;

const noteNumbers = String.raw`${noteNumber}(?:\s*(?:,\s*(?:and\b|&)?|and\b|&)\s*(?:notes?\s*)?${noteNumber})*`;

// Up to three digits: "[2024]" is a year, not a reference.
const bracket = String.raw`\[\s*\d{1,3}(?:\s*(?:[-\u2010-\u2015,&]|and\b|to\b)\s*\d{1,3})*\s*\]`;

const reference = String.raw`(?:(?:(?:notes?|lines?)\s*)?${bracket}(?:\s*(?:,\s*(?:and\s+|&\s*)?|and\s+(?:in\s+)?|&\s*|-\s*|to\s+)(?:notes?\s*)?${bracket})*|notes?\s*${noteNumbers}(?=\s*(?:[.,;:!?)\]]|$|(?:and|or|but|so|which|because|says?|states?)\b)))`;

const told = String.raw`(?:noted|stated|mentioned|recorded|described|listed|indicated|shown|reported|confirmed|outlined|documented|detailed|specified)`;

/** Words that only ever cite; the bare ones also carry meaning ("moved in [1]") and stay unless a comma precedes. */
const cite = String.raw`(?:(?:as\s+)?(?:(?:also|previously)\s+)?${told}\s+(?:in|by|on)|as\s+per|according\s+to|based\s+on|as\s+in|as\s+(?:seen|written)\s+(?:in|by)|see(?:\s+also)?|cf\.?)`;

const bare = String.raw`(?:from|in|via|per|by)`;

const leadIn = String.raw`(?:${cite}|${bare})`;

/** "Not mentioned in [1]" is about that note alone: it is neither shown nor counted as not recorded. */
const absentThere = new RegExp(
  String.raw`\b(?:not|never|nor)\s+(?:\p{L}+\s+)?${told}\s+(?:in|by|on)\s+${reference}|\bnot\s+(?:in|from)\s+${reference}|\bno\b[^.!?;]{0,40}\b(?:in|from)\s+${bracket}`,
  "iu",
);

const start = String.raw`(?<=^|[.!?]\s)`;

const headerMonth = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December)`;

const headerDate = String.raw`(?:\d{4}-\d\d-\d\d|${headerMonth}\s+\d{1,2}(?:st|nd|rd|th)?(?:,\s*\d{4})?)`;

/** The model points at a note by echoing its heading: "(note saved 2026-03-03)", "the March 3 note". */
const whichNote = String.raw`(?:initial|first|second|earlier|later|latest|original|previous|updated|${headerDate})`;

/** A reference goes with the words that lead up to it, leaving the sentence whole. */
const leadIns: Array<[string, string]> = [
  [
    String.raw`\s*\(\s*(?:(?:added|edited)\s+${headerDate}|sentences?\s+\d+(?:\s*(?:,|and|&|-)\s*\d+)*)\s*\)`,
    "",
  ],
  [
    String.raw`\s*\(\s*(?:(?:see\s+)?(?:the\s+)?(?:${whichNote}\s+)?notes?(?:\s+(?:saved|written|dated|edited|from|of))?(?:\s+on)?|saved|edited)\s+${headerDate}[^()]{0,60}\)`,
    "",
  ],
  [
    String.raw`(?<!\b(?:is|are|was|were|be|been)(?:\s+also)?\s*),?\s*\b(?:(?:as\s+)?(?:also\s+)?${told}\s+in|according\s+to|as\s+per|based\s+on|per)\s+the\s+${whichNote}\s+notes?(?:\s+(?:from|of|dated|saved)\s+${headerDate})?(?![\p{L}\p{N}'’-])`,
    "",
  ],
  // "is noted in [1]" keeps its verb and needs something to point at.
  [
    String.raw`\b((?:is|are|was|were|be|been)\s+(?:also\s+)?(?:(?:as\s+)?(?:noted|stated|mentioned|recorded|described|listed|indicated|reported|confirmed|outlined|documented|detailed|specified)\s+(?:in|by|on)|according\s+to|based\s+on))\s+${reference}(?:,?\s+and others)?`,
    "$1 the notes",
  ],
  [String.raw`\s*[([]\s*(?:${leadIn}\s+)?${reference}\s*[)\]]`, ""],
  [
    String.raw`${start}${reference}\s+(?=(?:says|states|notes|mentions|reports|records|indicates|shows|confirms)\b)`,
    "The note ",
  ],
  [
    String.raw`${start}${reference}\s+(?=(?:say|state|mention|report|record|indicate|show|confirm)\b)`,
    "The notes ",
  ],
  [String.raw`,\s*${leadIn}\s+${reference}\s*,(?!\s*(?:and|but|or|so)\b)`, ""],
  [
    String.raw`(?<=\b(?:agreed|said|says|wrote|confirms)\s)(?:in|by)\s+${reference}\s*`,
    "",
  ],
  [
    String.raw`(?<!\b(?:is|are|was|were|be|been)(?:\s+also)?\s*),?\s*(?<![\p{L}])(?:which\s+(?:is|was)\s+)?${cite}\s+${reference}(?:(?<=notes?[^[\]]{0,40}),?\s+and others)?`,
    "",
  ],
  [String.raw`,\s*${bare}\s+${reference}`, ""],
  // At the end of a clause, "per" can only be citing.
  [String.raw`\s*(?<![\p{L}])per\s+${reference}(?=\s*(?:[.;:!?)]|$))`, ""],
];

/** "According to [4], the pump…" loses its opening and keeps a capital letter. */
const opening = new RegExp(
  String.raw`${start}${leadIn}\s+${reference}\s*[,:]\s*(\p{L})`,
  "giu",
);

/** A lead-in left pointing at nothing. */
const hanging = new RegExp(
  String.raw`(?<!\b(?:is|are|was|were|be|been))[\s,]*\b(?:(?:as\s+)?${told}\s+(?:in|by)|as\s+per|according\s+to|based\s+on)(?=\s*(?:[.!?]|$))`,
  "giu",
);

const neverLast = /\b(?:and|or|but|because|than|the|an|per|as)\s*[.!?]?$/u;

// "Came by", "moved in" and "turned on" are whole; these are not.
const oftenNotLast =
  /\b(of|with|at|to|for|from|see|(?<=\b(?:waiting|depend\w*|rely|relies|relying|based)\s)on)\s*[.!?]?$/iu;

/** "Was seen by." and "is written in." are cut short; "came by." and "logged in." are not. */
const danglingLast =
  /(?<=\b(?:is|are|was|were|be|been|being)\s+\p{L}+\s+)(in|by)\s*[.!?]?$/iu;

/** Two words that cannot follow each other, or a verb left with nowhere to point. */
const broken =
  /\b(?:from|of|to|with|at|per|via)\s+(?:to|and|or|until|from|of|per|via)\b|\b(?:per|via|from|of)\s*[,;.]|\b(?:is|are|was|were)\s+(?:in|per|via)\s*[.!?]?$/giu;

/**
 * A claim as the reader sees it, or "" when removing its references cannot leave a whole sentence that
 * says the same. A claim without references is never touched.
 */
export function readable(claim: string): string {
  if (absentThere.test(claim)) return "";
  const cut = unreferenced(claim);
  const text = (cut.trim() === claim.trim() ? cut : cut.replace(hanging, ""))
    .replace(/\s+([,.;:!?])(?!\d)/gu, "$1")
    .replace(/,(?=[.!?;:])/gu, "")
    .trim();
  if (text === claim.trim()) return text;
  // "…kicking on, as noted in [1]" is whole: a word is left over only where the reference followed it.
  const last = (oftenNotLast.exec(text) ?? danglingLast.exec(text))?.[1];
  const orphaned =
    last &&
    new RegExp(String.raw`\b${last}\s+${reference}\s*[.!?]?$`, "iu").test(
      claim.trim(),
    );
  const garbled = (text.match(broken) ?? []).some(
    (found) => !claim.includes(found),
  );
  return neverLast.test(text) || orphaned || garbled ? "" : text;
}

const references: Array<[RegExp, string]> = (
  [
    // A bracket that does nothing but point at notes: "(implied by note 12)".
    [
      String.raw`\s*[([]\s*(?:(?:see|per|from|as|also|implied|inferred|stated|noted|mentioned|recorded|listed|in|by|and|cf\.?|via)\s+)*notes?\s*${noteNumbers}\s*[)\]]`,
      "",
    ],
    [String.raw`,\s*notes?\s+\d+(?=\))`, ""],
    // "(note 22, 2025-08-21)" keeps its date.
    [String.raw`(?<=\()\s*notes?\s+\d+,\s*`, ""],
    // "Note [11] rejects it" still needs a subject.
    [String.raw`(?<=^|[.!?]\s)[Nn]ote\s*\[\d+\]`, "The note"],
    [String.raw`\b([Tt]he\s+)note\s*\[\d+\]`, "$1note"],
    [String.raw`\bnote\s*\[\d+\]`, "the note"],
    [String.raw`\s*${bracket}`, ""],
  ] as Array<[string, string]>
).map(([source, by]) => [new RegExp(source, "gu"), by]);

const leading = leadIns.map(
  ([source, by]) => [new RegExp(source, "giu"), by] as const,
);

export function unreferenced(text: string): string {
  const opened = text.replace(opening, (_, first: string) =>
    first.toUpperCase(),
  );
  return [...leading, ...references].reduce(
    (value, [pattern, by]) => value.replace(pattern, by),
    opened,
  );
}

/** "not stated in the lease" reports what a document says, not what the notes lack. */
const elsewhere = String.raw`(?!\s+(?:in|on|by)\b(?!\s+(?:the|your|my|these|any) (?:notes?|records?)\b))`;

/** Statements about what the notes themselves lack. A note's own negatives are not these. */
const absence = new RegExp(
  [
    String.raw`\bthere (?:is|are|was|were) no (?:\p{L}+ )?(?:record|mention|information|indication|evidence|detail)s?\b`,
    String.raw`^no (?:record|mention|information|indication)\b`,
    String.raw`\b(?:notes?|records?|entries)\b[^.;]{0,40}?(?:\b(?:do|does|did) not|n't\b|\bnever\b|\bnot\b) (?:(?:explicitly|directly|specifically) )?(?:say|state|specify|mention|record|indicate|contain|include|give|show|name|list|provide)`,
    String.raw`\b(?:notes?|records?|entries)\b[^.;]{0,40}?\b(?:contains?|has|have|gives?|includes?|shows?) no\b`,
    String.raw`\bnot (?:mentioned|recorded|stated|specified|noted|listed|given|provided) in (?:the|your|my|these|any) (?:provided |available )?(?:notes?|records?)`,
    String.raw`\b(?:is|are) (?:missing|absent) from (?:the|your|these|my) (?:notes?|records?)`,
    String.raw`(?:\b(?:is|are|was|were|has been|have been) (?:not|never)(?: been)?|\b(?:isn't|aren't|wasn't|weren't|hasn't been|haven't been))(?: (?:explicitly|directly|specifically))? (?:specified|recorded|mentioned|stated|documented|indicated)\b${elsewhere}`,
    String.raw`\bno [^.;]{1,80}?\b(?:is|are|was|were|has been) (?:specified|recorded|mentioned|stated|given|provided|noted|documented)\b${elsewhere}`,
    String.raw`\bunspecified\b`,
    String.raw`\b(?:this|that|it) (?:was|is|has been) (?:not|never) (?:explicitly )?(?:cited|given|listed|named|identified|described|linked|mentioned) as\b`,
  ].join("|"),
  "iu",
);

/** The stem of the word a sentence negates: "no known allergies" negates "allergi". */
function negatedWord(text: string) {
  const at = negative.exec(text);
  return at
    ? text
        .slice(at.index + at[0].length)
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu)
        ?.find((w) => !/^(?:a|an|the|any|been|yet|ever|known)$/u.test(w))
        ?.replace(/(?:ions?|ing|ed|es|s|e)$/u, "")
    : undefined;
}

/** A cited line that negates the same thing makes an absence statement the note's own. */
function echoed(claim: string, cited: Line[], all: Line[] = cited) {
  const words = contentWords(claim);
  const negatedHere = negatedWord(claim);
  // What the claim is about must be in the cited notes: "no recording" of something they speak of.
  const about = contentWords(claim.slice(0, negative.exec(claim)?.index));
  const theirNotes = contentWords(all.map((line) => line.text).join(" "));
  const known = [...about].filter((w) => theirNotes.has(w)).length;
  return cited.some((line) => {
    if (!negatedHere || negatedWord(line.text) !== negatedHere) return false;
    const theirs = contentWords(line.text);
    const shared = [...words].filter((w) => theirs.has(w)).length;
    return (
      shared >= Math.max(1, Math.min(2, words.size, theirs.size)) ||
      (about.size > 0 && known >= Math.min(2, about.size))
    );
  });
}

/**
 * Turn the untrusted model reply into claims backed by supplied lines. A malformed reply throws;
 * an unsupported claim is dropped, and an answer with nothing left is a full abstention.
 */
/** A copied "{tomorrow = Fri Mar 6, 2026}" reads as "(Fri Mar 6, 2026)". */
export const unbraced = (text: string) =>
  text
    .replace(/\{([^{}]*)\}/gu, (_, inner: string) => {
      const single = /^[^=;:]*=\s*([^=;]*)$/u.exec(inner);
      return `(${(single ? single[1]! : inner).replace(/\s*\([^()]*of the month\)/u, "")})`;
    })
    .replace(/[{}]/gu, "");

export const UNNAMED = "part of what you asked";

/** The phrase a statement says is not recorded, for the list of what is missing. */
function unrecorded(clause: string) {
  const found =
    /\b(?:do|does|did) not (?:(?:explicitly|directly|specifically) )?(?:say|state|specify|mention|record|indicate|contain|include|give|show|name|list|provide) (.+?)(?: in (?:the|your|these) notes)?$/iu.exec(
      clause,
    )?.[1] ??
    /^no (.+?) (?:is|are|was|were|has been) (?:specified|recorded|mentioned|stated|given|provided|noted)/iu.exec(
      clause,
    )?.[1] ??
    /^(.+?) (?:is|are|was|were|has been) (?:not|never|missing|unspecified)\b/iu.exec(
      clause,
    )?.[1];
  return (found ?? clause).replace(/[.\s]+$/u, "");
}

/** Cut absence sentences and clauses off a claim: what remains, and what they say is not recorded. */
export function withoutAbsence(
  text: string,
  cited: Line[],
  theirNotes: Line[],
) {
  const absent = (part: string) =>
    absence.test(part) && !echoed(part, cited, theirNotes);
  const gone: string[] = [];
  const kept = text.split(/(?<=[.!?])\s+(?=\p{Lu})/u).flatMap((sentence) => {
    if (!absent(sentence)) return [sentence];
    const split =
      /^(.*?)(?:[,;]\s*(?:but|although|though|however|yet|and)\b,?|;)\s*(.*)$/u.exec(
        sentence,
      );
    if (split && !absent(split[1]!) && absent(split[2]!)) {
      gone.push(unrecorded(split[2]!));
      return [`${split[1]!.replace(/[.\s]+$/u, "")}.`];
    }
    const only = /^(.*?),\s*only that\s+(.*)$/iu.exec(sentence);
    if (only && absent(only[1]!)) {
      gone.push(unrecorded(only[1]!));
      return [only[2]!];
    }
    gone.push(unrecorded(sentence));
    return [];
  });
  return { text: kept.join(" "), absent: gone };
}
