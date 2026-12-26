import type { DirectRecallPassage } from "@monolith/contracts";
import type { Pool, PoolClient } from "pg";
import { sentences } from "@monolith/memory";
import { covers, decidedQuotes, holds, type DecidedQuote } from "./note-sql";
import { identifierTokensSql, recallIdentifiers } from "./recall-identifiers";

type RawMatch = {
  id: string;
  version: number;
  captured_at: Date;
  saved_at: Date;
  body: string;
  /** Set when `body` is the owner's correction of this version. */
  correction_id: string | null;
};

const ignored = new Set([
  "about",
  "after",
  "and",
  "before",
  "can",
  "could",
  "does",
  "find",
  "from",
  "how",
  "into",
  "know",
  "notes",
  "relate",
  "related",
  "responsibilities",
  "role",
  "roles",
  "should",
  "tell",
  "the",
  "their",
  "these",
  "they",
  "together",
  "what",
  "when",
  "where",
  "which",
  "who",
  "with",
  "would",
  "you",
]);

function terms(query: string) {
  return [
    ...new Set(
      query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? [],
    ),
  ]
    .filter((term) => term.length >= 3 && !ignored.has(term))
    .slice(0, 24);
}

type PassageWindow = { key: string; quote: string; start: number; end: number };
/** A note and its correction are two sources, each with its own windows. */
const sourceKey = (row: RawMatch) => row.correction_id ?? row.id;

function passageWindows(row: RawMatch): PassageWindow[] {
  const windows: PassageWindow[] = [];
  let position = 0;
  // Preserve original Unicode offsets. Keep paragraph and sentence boundaries
  // where possible, with overlapping windows for an unusually long sentence.
  for (const section of row.body.split(/(?<=\n)(?=\s*\n|#{1,6}\s)/u)) {
    let relative = 0;
    for (const paragraph of section.split(/(?<=[.!?])(?=\s)|(?<=\n)/u)) {
      const points = [...paragraph];
      for (let i = 0; i < points.length; i += 320) {
        const window = points.slice(i, i + 500).join("");
        const quote = window.trim();
        if (!quote) continue;
        const start =
          position +
          relative +
          i +
          [...window.slice(0, window.indexOf(quote))].length;
        windows.push({
          key: sourceKey(row),
          quote,
          start,
          end: start + [...quote].length,
        });
      }
      relative += points.length;
    }
    position += [...section].length;
  }
  return windows;
}

/** Direct current owner text, and the owner's correction of that version, are
 * an independent retrieval channel. A correction is labelled as one, and comes
 * with any passage of the note it corrects. Spans
 * are excerpts and never silently promoted into extracted claims. */
export async function readDirectPassages(
  client: Pool | PoolClient,
  owner: string,
  question: string,
  limit: number,
): Promise<DirectRecallPassage[]> {
  const keywords = terms(question);
  const identifiers = recallIdentifiers(question);
  if (!keywords.length && !identifiers.length) return [];
  const matches = (source: string, document: string) =>
    `CASE WHEN cardinality($5::text[])>0
       THEN ${identifierTokensSql(source)} && $5::text[]
       ELSE ${document} @@ q.lexemes END`;
  const rows = await client.query<RawMatch>(
    `WITH q AS (SELECT websearch_to_tsquery('english', $2) AS lexemes,
                        phraseto_tsquery('english', $3) AS phrase),
      corrected AS (
        SELECT DISTINCT ON (x.capture_id) x.capture_id, x.id, x.text,
               x.created_at, x.note_version
        FROM corrections x WHERE x.owner_id=$1
        ORDER BY x.capture_id, x.version DESC
      ),
      candidates AS (
        SELECT c.id, 0 AS version, c.captured_at, c.created_at AS saved_at,
               c.original_text AS body, NULL::uuid AS correction_id,
               to_tsvector('english', c.original_text) AS document
        FROM captures c, q
        WHERE c.owner_id=$1 AND c.source='web' AND c.note_version=0
          AND ${matches("c.original_text", "to_tsvector('english', c.original_text)")}
        UNION ALL
        SELECT c.id, n.version, c.captured_at, n.created_at, n.text, NULL::uuid,
               to_tsvector('english', n.text) AS document
        FROM note_revisions n
        JOIN captures c ON (c.owner_id,c.id,c.note_version)=(n.owner_id,n.capture_id,n.version), q
        WHERE n.owner_id=$1 AND c.source='web'
          AND ${matches("n.text", "to_tsvector('english', n.text)")}
        UNION ALL
        SELECT c.id, c.note_version, c.captured_at, k.created_at, k.text, k.id,
               to_tsvector('english', k.text) AS document
        FROM corrected k
        JOIN captures c ON (c.owner_id,c.id,c.note_version)=($1,k.capture_id,k.note_version), q
        WHERE c.owner_id=$1 AND c.source='web' AND btrim(k.text)<>''
          AND ${matches("k.text", "to_tsvector('english', k.text)")}
      )
      SELECT id,version,captured_at,saved_at,body,correction_id FROM candidates, q
      ORDER BY (document @@ q.phrase) DESC, ts_rank_cd(document,q.lexemes) DESC, captured_at DESC,id
      LIMIT $4`,
    [
      owner,
      keywords.join(" OR "),
      question,
      Math.min(30, limit * 3),
      identifiers,
    ],
  );
  if (!rows.rows.length) return [];
  // What the owner rejected is not offered back as a matching passage, even inside a longer sentence that
  // says more: a passage cannot mark the rejected part. Such windows are left out before the best one of each note is chosen.
  const decided = await client.query<{
    id: string;
    version: number;
    correction_id: string | null;
    correction: string | null;
    correction_saved_at: Date | null;
    rejected: DecidedQuote[] | null;
    superseded: DecidedQuote[] | null;
  }>(
    `SELECT c.id,c.note_version AS version,k.id AS correction_id,k.text AS correction,
       k.created_at AS correction_saved_at,
       ${decidedQuotes("'accepted','rejected'", "rejected")} AS rejected,
       ${decidedQuotes("'active','superseded'", "superseded")} AS superseded
     FROM captures c LEFT JOIN LATERAL (
       SELECT x.id,x.text,x.created_at FROM corrections x
       WHERE x.owner_id=c.owner_id AND x.capture_id=c.id AND x.note_version=c.note_version
       ORDER BY x.version DESC LIMIT 1
     ) k ON true WHERE c.owner_id=$1 AND c.id=ANY($2::uuid[])`,
    [owner, rows.rows.map((row) => row.id)],
  );
  const reviews = new Map(decided.rows.map((row) => [row.id, row]));
  // One entry per note, best match first, with its current correction.
  const notes = new Map<string, { note?: RawMatch; correction?: RawMatch }>();
  for (const row of rows.rows) {
    const entry = notes.get(row.id) ?? {};
    notes.set(row.id, entry);
    entry[row.correction_id ? "correction" : "note"] = row;
  }
  // A passage of a corrected note is never offered without the correction.
  const unmatched = new Set<string>();
  for (const [id, entry] of notes) {
    const current = reviews.get(id);
    if (
      entry.correction ||
      !entry.note ||
      entry.note.version !== current?.version ||
      !current.correction?.trim()
    )
      continue;
    entry.correction = {
      ...entry.note,
      saved_at: current.correction_saved_at!,
      body: current.correction,
      correction_id: current.correction_id,
    };
    unmatched.add(current.correction_id!);
  }
  const sources = [...notes.values()].flatMap((entry) =>
    [entry.correction, entry.note].filter((row) => row !== undefined),
  );
  const bySource = new Map(sources.map((row) => [sourceKey(row), row]));
  const textOf = (window: PassageWindow) => {
    const { version, correction_id } = bySource.get(window.key)!;
    return {
      source: correction_id ? ("correction" as const) : ("capture" as const),
      noteVersion: version,
      correctionId: correction_id,
    };
  };
  const covered = (window: PassageWindow, quotes: DecidedQuote[] | null) =>
    Boolean(quotes) &&
    sentences(window.quote).some((sentence) =>
      covers(
        {
          text: sentence.text,
          start: window.start + sentence.start,
          end: window.start + sentence.end,
        },
        textOf(window),
        quotes,
      ),
    );
  const reviewOf = (window: PassageWindow) =>
    reviews.get(bySource.get(window.key)!.id);
  const windows = sources
    .flatMap(passageWindows)
    .filter(
      (w) =>
        !holds(
          { text: w.quote, start: w.start, end: w.end },
          textOf(w),
          reviewOf(w)?.rejected ?? null,
        ),
    );
  const ranked = await client.query<PassageWindow>(
    `WITH q AS (SELECT websearch_to_tsquery('english',$1) AS lexemes,
                        phraseto_tsquery('english',$2) AS phrase),
           windows AS (
             SELECT w.*,to_tsvector('english',w.quote) AS document
             FROM jsonb_to_recordset($3::jsonb) w(key uuid,quote text,start integer,"end" integer)
           )
      SELECT DISTINCT ON (key) key,quote,start,"end"
      FROM windows,q WHERE CASE WHEN cardinality($4::text[])>0
        THEN ${identifierTokensSql("quote")} && $4::text[]
        ELSE document @@ q.lexemes END
      ORDER BY key,(document @@ q.phrase) DESC,ts_rank_cd(document,q.lexemes) DESC,start`,
    [keywords.join(" OR "), question, JSON.stringify(windows), identifiers],
  );
  const best = new Map(ranked.rows.map((passage) => [passage.key, passage]));
  for (const key of unmatched) {
    const first = windows.find((window) => window.key === key);
    if (first) best.set(key, first);
  }
  return sources
    .flatMap((row) => {
      const match = best.get(sourceKey(row));
      // A correction stands alone only when it matched by itself.
      if (!match || (unmatched.has(sourceKey(row)) && !best.has(row.id)))
        return [];
      const corrected = !row.correction_id && notes.get(row.id)!.correction;
      return [
        {
          captureId: row.id,
          noteVersion: row.version,
          capturedAt: row.captured_at.toISOString(),
          savedAt: row.saved_at.toISOString(),
          quote: match.quote,
          spanStart: match.start,
          spanEnd: match.end,
          ...(row.correction_id ? { correctionId: row.correction_id } : {}),
          ...(corrected ? { hasOwnerCorrection: true } : {}),
          ...(covered(match, reviews.get(row.id)?.superseded ?? null)
            ? { markedOutdated: true as const }
            : {}),
        },
      ];
    })
    .slice(0, limit);
}
