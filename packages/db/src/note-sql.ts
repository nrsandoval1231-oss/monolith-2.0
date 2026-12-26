/** SQL shared by the note indexer and note recall: which notes are eligible and what their current text is. */
import { githubEligibleSql } from "./github-sql";

/** `captures c` rows the owner may recall from. `approved` is the boolean parameter gating GitHub documents. */
export const eligibleNoteSql = (approved: string) =>
  `(c.source='web' OR (c.source='github' AND ${approved}::boolean AND EXISTS(SELECT 1 FROM (SELECT c.owner_id,c.id AS capture_id) m WHERE ${githubEligibleSql})))`;
/** The latest correction made to the current note version, as `cr`. */
export const currentTextJoin = `LEFT JOIN note_revisions n ON n.owner_id=c.owner_id AND n.capture_id=c.id AND n.version=c.note_version
  LEFT JOIN LATERAL (SELECT x.id,x.version,x.text,x.created_at FROM corrections x WHERE x.owner_id=c.owner_id AND x.capture_id=c.id AND x.note_version=c.note_version ORDER BY x.version DESC LIMIT 1) cr ON true`;
export const currentNoteFields = `c.id,c.note_version,COALESCE(n.text,c.original_text) AS text,cr.id AS correction_id,COALESCE(cr.version,0) AS correction_version,cr.text AS correction,cr.created_at AS correction_saved_at`;

export interface DecidedQuote {
  text: string;
  source: "capture" | "correction";
  /** Code point offsets into the note version or correction the quote was read from. */
  start: number;
  end: number;
  noteVersion: number | null;
  correctionId: string | null;
}

/** Latest owner decision per quoted text of capture `c`, mirroring the review predicates of memory recall. */
export const decidedQuotes = (decisions: string, wanted: string) =>
  `(SELECT jsonb_agg(jsonb_build_object('text',d.text,'source',d.source_kind,'start',d.span_start,'end',d.span_end,'noteVersion',d.note_version,'correctionId',d.correction_id))
    FROM (SELECT DISTINCT ON (m.text) m.text,m.source_kind,m.span_start,m.span_end,m.correction_id,j.note_version,r.decision FROM memory_reviews r
    JOIN memories m ON m.owner_id=r.owner_id AND m.id=r.memory_id
    LEFT JOIN processing_jobs j ON j.owner_id=m.owner_id AND j.id=m.job_id
    WHERE m.owner_id=c.owner_id AND m.capture_id=c.id AND r.decision IN (${decisions})
    ORDER BY m.text,r.review_order DESC) d WHERE d.decision='${wanted}')`;

const words = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const filler = new Set(
  "a an and are as at be been but by for he i in is it its of on or she that the they this to was we were with".split(
    " ",
  ),
);
const content = (text: string) => words(text).filter((w) => !filler.has(w));
const contains = (outer: string[], inner: string[]) =>
  ` ${outer.join(" ")} `.includes(` ${inner.join(" ")} `);

/** Does this text hold any part of an owner-reviewed quote: its words, or its offsets in the same text? */
export function holds(
  sentence: { text: string; start: number; end: number },
  where: {
    source: DecidedQuote["source"];
    noteVersion: number;
    correctionId?: string | null;
  },
  quotes: DecidedQuote[] | null,
) {
  return (quotes ?? []).some(
    (quote) =>
      (sameText(where, quote) &&
        Math.max(sentence.start, quote.start) <
          Math.min(sentence.end, quote.end)) ||
      (words(quote.text).length > 0 &&
        contains(words(sentence.text), words(quote.text))),
  );
}

/** Was the quote read from this very text, so that its offsets mean something here? */
const sameText = (
  where: {
    source: DecidedQuote["source"];
    noteVersion: number;
    correctionId?: string | null;
  },
  quote: DecidedQuote,
) =>
  quote.source === where.source &&
  (quote.source === "capture"
    ? quote.noteVersion === where.noteVersion
    : quote.correctionId === where.correctionId);

/**
 * Does an owner-reviewed quote cover this sentence? The rule:
 * - on the text the quote was read from, the stored offsets say which part of the sentence it is;
 * - otherwise words are compared whole: a sentence that lies inside the quote is covered, and a quote that
 *   lies inside the sentence is that part of it;
 * - a part covers the sentence only when it holds most of its content words, so a rejected statement does
 *   not survive with a few words around it, and a rejected fragment does not silence a long sentence.
 */
export function covers(
  sentence: { text: string; start: number; end: number },
  where: {
    source: DecidedQuote["source"];
    noteVersion: number;
    correctionId?: string | null;
  },
  quotes: DecidedQuote[] | null,
) {
  const own = words(sentence.text);
  if (!own.length) return false;
  return (quotes ?? []).some((quote) => {
    const from = Math.max(sentence.start, quote.start);
    const to = Math.min(sentence.end, quote.end);
    const theirs = words(quote.text);
    let part: string;
    if (sameText(where, quote) && from < to)
      part = Array.from(sentence.text)
        .slice(from - sentence.start, to - sentence.start)
        .join("");
    else if (contains(theirs, own)) return true;
    else if (theirs.length && contains(own, theirs)) part = quote.text;
    else return false;
    const total = content(sentence.text).length;
    return total
      ? content(part).length * 2 > total
      : words(part).length === own.length;
  });
}
