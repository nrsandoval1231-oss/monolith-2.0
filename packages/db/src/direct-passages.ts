import type { DirectRecallPassage } from "@monolith/contracts";
import type { Pool, PoolClient } from "pg";

type RawMatch = {
  id: string;
  version: number;
  captured_at: Date;
  body: string;
  headline: string;
  rank: number;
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

function strongestPassage(
  body: string,
  headline: string,
  keywords: readonly string[],
) {
  let best:
    | { quote: string; spanStart: number; spanEnd: number; score: number }
    | undefined;
  let position = 0;
  // Markdown blank lines and headings delimit sections. Long prose is evaluated
  // one sentence or bounded overlapping window at a time. Keep original offsets.
  for (const section of body.split(/(?<=\n)(?=\s*\n|#{1,6}\s)/u)) {
    let relative = 0;
    for (const paragraph of section.split(/(?<=[.!?])(?=\s)|(?<=\n)/u)) {
      const points = [...paragraph];
      for (let i = 0; i < points.length; i += 320) {
        const window = points.slice(i, i + 500).join("");
        const cleaned = window.trim();
        const matched = new Set(
          cleaned.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? [],
        );
        const score = keywords.reduce(
          (count, term) => count + Number(matched.has(term)),
          0,
        );
        if (!score || (best && best.score >= score)) continue;
        const spanStart =
          position +
          relative +
          i +
          [...window.slice(0, window.indexOf(cleaned))].length;
        best = {
          quote: cleaned,
          spanStart,
          spanEnd: spanStart + [...cleaned].length,
          score,
        };
      }
      relative += points.length;
    }
    position += [...section].length;
  }
  // Candidate admission is decided by PostgreSQL's English dictionary. Its
  // stems (for example turbine/turbines) intentionally differ from the exact
  // surface tokens above. Keep a bounded, original-text excerpt for such a
  // candidate instead of discarding a database-confirmed match.
  if (best) return best;
  const quote = headline
    .replaceAll("zzmonolithstartzz", "")
    .replaceAll("zzmonolithendzz", "")
    .trim();
  if (!quote) return undefined;
  const codeUnitStart = body.indexOf(quote);
  if (codeUnitStart < 0) return undefined;
  const spanStart = [...body.slice(0, codeUnitStart)].length;
  return { quote, spanStart, spanEnd: spanStart + [...quote].length, score: 0 };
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
  if (!keywords.length) return [];
  const rows = await client.query<RawMatch>(
    `WITH q AS (SELECT websearch_to_tsquery('english', $2) AS lexemes,
                        phraseto_tsquery('english', $3) AS phrase),
      candidates AS (
        SELECT c.id, 0 AS version, c.captured_at, c.original_text AS body,
               to_tsvector('english', c.original_text) AS document
        FROM captures c, q
        WHERE c.owner_id=$1 AND c.source='web' AND c.note_version=0
          AND to_tsvector('english', c.original_text) @@ q.lexemes
        UNION ALL
        SELECT c.id, n.version, c.captured_at, n.text AS body,
               to_tsvector('english', n.text) AS document
        FROM note_revisions n
        JOIN captures c ON (c.owner_id,c.id,c.note_version)=(n.owner_id,n.capture_id,n.version), q
        WHERE n.owner_id=$1 AND c.source='web'
          AND to_tsvector('english', n.text) @@ q.lexemes
      )
      SELECT id,version,captured_at,body,
             ts_headline('english',body,q.lexemes,
               'StartSel=zzmonolithstartzz,StopSel=zzmonolithendzz,MaxFragments=1,MinWords=8,MaxWords=45') AS headline,
             ts_rank_cd(document,q.lexemes) AS rank FROM candidates, q
      ORDER BY (document @@ q.phrase) DESC, ts_rank_cd(document,q.lexemes) DESC, captured_at DESC,id
      LIMIT $4`,
    [owner, keywords.join(" OR "), question, Math.min(30, limit * 3)],
  );
  return rows.rows
    .flatMap((row) => {
      const match = strongestPassage(row.body, row.headline, keywords);
      return match ? [{ row, match }] : [];
    })
    .sort(
      (a, b) =>
        b.match.score - a.match.score ||
        b.row.rank - a.row.rank ||
        b.row.captured_at.getTime() - a.row.captured_at.getTime() ||
        a.row.id.localeCompare(b.row.id),
    )
    .slice(0, limit)
    .map(({ row, match }) => ({
      captureId: row.id,
      noteVersion: row.version,
      capturedAt: row.captured_at.toISOString(),
      quote: match.quote,
      spanStart: match.spanStart,
      spanEnd: match.spanEnd,
    }));
}
