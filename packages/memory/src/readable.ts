/** What is cut from a claim before the reader sees it: references to numbered notes, and braces. */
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
    String.raw`(?<!\b(?:is|are|was|were|be|been)(?:\s+also)?\s*)(?:,?\s*(?:and\s+)?(?<![\p{L}])${cite}\s+notes?\s*${noteNumbers})+(?!\s*,?\s*and others)`,
    "",
  ],
  // "…as measured in note 8." points nowhere the reader can look.
  [
    String.raw`(?<!\b(?:is|are|was|were|be|been)(?:\s+also)?\s*),?\s*(?<![\p{L}])(?:in|from|via|per)\s+notes?\s+${noteNumbers}(?=\s*(?:[.;!?)]|$))`,
    "",
  ],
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

/** A copied "{tomorrow = Fri Mar 6, 2026}" reads as "(Fri Mar 6, 2026)". */
export const unbraced = (text: string) =>
  text
    .replace(/\{([^{}]*)\}/gu, (_, inner: string) => {
      const single = /^[^=;:]*=\s*([^=;]*)$/u.exec(inner);
      return `(${(single ? single[1]! : inner).replace(/\s*\([^()]*of the month\)/u, "")})`;
    })
    .replace(/[{}]/gu, "");

export const UNNAMED = "part of what you asked";
