import type { DirectRecallPassage } from "@monolith/contracts";
import type { Pool, PoolClient } from "pg";
import { sentences } from "@monolith/memory";
import { covers, decidedQuotes, type DecidedQuote } from "./note-sql";
import { identifierTokensSql, recallIdentifiers } from "./recall-identifiers";

type RawMatch = {
  id: string;
  version: number;
  captured_at: Date;
  body: string;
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

type PassageWindow = { id: string; quote: string; start: number; end: number };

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
          id: row.id,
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

/** Direct current owner text is an independent retrieval channel. Its spans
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
      candidates AS (
        SELECT c.id, 0 AS version, c.captured_at, c.original_text AS body,
               to_tsvector('english', c.original_text) AS document
        FROM captures c, q
        WHERE c.owner_id=$1 AND c.source='web' AND c.note_version=0
          AND ${matches("c.original_text", "to_tsvector('english', c.original_text)")}
        UNION ALL
        SELECT c.id, n.version, c.captured_at, n.text AS body,
               to_tsvector('english', n.text) AS document
        FROM note_revisions n
        JOIN captures c ON (c.owner_id,c.id,c.note_version)=(n.owner_id,n.capture_id,n.version), q
        WHERE n.owner_id=$1 AND c.source='web'
          AND ${matches("n.text", "to_tsvector('english', n.text)")}
      )
      SELECT id,version,captured_at,body FROM candidates, q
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
  // What the owner rejected is not offered back as a matching passage, so such windows are left out
  // before the best one of each note is chosen.
  const decided = await client.query<{
    id: string;
    rejected: DecidedQuote[] | null;
    superseded: DecidedQuote[] | null;
  }>(
    `SELECT c.id,${decidedQuotes("'accepted','rejected'", "rejected")} AS rejected,
       ${decidedQuotes("'active','superseded'", "superseded")} AS superseded
     FROM captures c WHERE c.owner_id=$1 AND c.id=ANY($2::uuid[])`,
    [owner, rows.rows.map((row) => row.id)],
  );
  const reviews = new Map(decided.rows.map((row) => [row.id, row]));
  const versions = new Map(rows.rows.map((row) => [row.id, row.version]));
  const covered = (window: PassageWindow, quotes: DecidedQuote[] | null) =>
    Boolean(quotes) &&
    sentences(window.quote).some((sentence) =>
      covers(
        {
          text: sentence.text,
          start: window.start + sentence.start,
          end: window.start + sentence.end,
        },
        { source: "capture", noteVersion: versions.get(window.id)! },
        quotes,
      ),
    );
  const windows = rows.rows
    .flatMap(passageWindows)
    .filter((w) => !covered(w, reviews.get(w.id)?.rejected ?? null));
  const ranked = await client.query<PassageWindow>(
    `WITH q AS (SELECT websearch_to_tsquery('english',$1) AS lexemes,
                        phraseto_tsquery('english',$2) AS phrase),
           windows AS (
             SELECT w.*,to_tsvector('english',w.quote) AS document
             FROM jsonb_to_recordset($3::jsonb) w(id uuid,quote text,start integer,"end" integer)
           )
      SELECT DISTINCT ON (id) id,quote,start,"end"
      FROM windows,q WHERE CASE WHEN cardinality($4::text[])>0
        THEN ${identifierTokensSql("quote")} && $4::text[]
        ELSE document @@ q.lexemes END
      ORDER BY id,(document @@ q.phrase) DESC,ts_rank_cd(document,q.lexemes) DESC,start`,
    [keywords.join(" OR "), question, JSON.stringify(windows), identifiers],
  );
  const byId = new Map(ranked.rows.map((passage) => [passage.id, passage]));
  return rows.rows
    .flatMap((row) => {
      const match = byId.get(row.id);
      return match
        ? [
            {
              captureId: row.id,
              noteVersion: row.version,
              capturedAt: row.captured_at.toISOString(),
              quote: match.quote,
              spanStart: match.start,
              spanEnd: match.end,
              ...(covered(match, reviews.get(row.id)?.superseded ?? null)
                ? { markedOutdated: true as const }
                : {}),
            },
          ]
        : [];
    })
    .slice(0, limit);
}
