/** What completion-run.mjs checks for itself, taking none of the product's word for it. */
import type pg from "pg";

interface Reply {
  parts?: Array<{ kind?: string; passages?: number[] }>;
  directPassages?: Array<{
    captureId: string;
    noteVersion?: number;
    correctionId?: string | null;
    spanStart: number;
    spanEnd: number;
    quote: string;
  }>;
}

/**
 * How many citations open their passage, read again from the tables after the response: the current
 * revision of the note, or the latest correction of it. The passages the answer's sentences cite are
 * counted apart from the nearest notes listed when there is no answer.
 */
export async function openCitations(
  pool: pg.Pool,
  owner: string,
  reply: Reply,
) {
  const passages = reply.directPassages ?? [];
  const claims = (reply.parts ?? []).filter((part) => part.kind === "claim");
  const cited = new Set(claims.flatMap((part) => part.passages ?? []));
  const citations = { valid: 0, total: 0 };
  const nearest = { valid: 0, total: 0 };
  const listed = claims.length
    ? [...cited].map((n) => ({ passage: passages[n - 1], into: citations }))
    : passages.map((passage) => ({ passage, into: nearest }));
  for (const { passage, into } of listed) {
    into.total++;
    if (!passage) continue;
    const {
      rows: [row],
    } = await pool.query(
      `SELECT c.note_version,COALESCE(n.text,c.original_text) AS text,x.id AS correction_id,x.text AS correction
       FROM captures c
       LEFT JOIN note_revisions n ON n.owner_id=c.owner_id AND n.capture_id=c.id AND n.version=c.note_version
       LEFT JOIN LATERAL (SELECT id,text FROM corrections WHERE owner_id=c.owner_id AND capture_id=c.id
         AND note_version=c.note_version ORDER BY version DESC LIMIT 1) x ON true
       WHERE c.owner_id=$1 AND c.id=$2`,
      [owner, passage.captureId],
    );
    if (!row || row.note_version !== passage.noteVersion) continue;
    const text = passage.correctionId
      ? row.correction_id === passage.correctionId && row.correction
      : row.text;
    if (
      text &&
      Array.from(String(text))
        .slice(passage.spanStart, passage.spanEnd)
        .join("") === passage.quote
    )
      into.valid++;
  }
  return { citations, nearest };
}

/** Whether results already in an output file were recorded for exactly this run. */
export function sameRun(
  earlier: Record<string, unknown>,
  now: Record<string, unknown>,
) {
  const of = (receipt: Record<string, unknown>) =>
    JSON.stringify(
      ["sha256", "models", "gitSha", "dirty", "timeZone"].map(
        (key) => receipt[key],
      ),
    );
  return of(earlier) === of(now);
}
