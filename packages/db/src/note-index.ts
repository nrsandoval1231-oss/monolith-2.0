import type { Pool } from "pg";
import type { OwnerModel } from "@monolith/contracts";
import { sentences, validateVectors } from "@monolith/memory";
import {
  currentNoteFields,
  currentTextJoin,
  eligibleNoteSql,
} from "./note-sql";

const MAX_WINDOWS = 40;
const WINDOW_CHARS = 1500;
/** After this many failures a note is retried only once a day, until it changes or is reprocessed. */
const MAX_ATTEMPTS = 3;
const USED_UP_SECONDS = 86_400;
/** Wait after a note's first and second failure; also the pause after the budget is spent. */
const RETRY_SECONDS = [60, 300];
const MAX_PAUSE_SECONDS = 3600;
/** Outage failures after which an owner's indexing stops for the day; each keeps its budget reservation. */
const MAX_DAILY_FAILURES = 5;
/** No further note is started once a tick has spent this long indexing. */
const TICK_MS = 15_000;

/** The provider was unreachable or refusing everyone, as opposed to rejecting this one note. */
function isOutage(error: unknown) {
  const { name, status } = error as { name?: string; status?: number };
  if (status !== undefined)
    return [401, 403, 408, 429].includes(status) || status >= 500;
  // fetch reports a network failure as a TypeError.
  return error instanceof TypeError || name === "TimeoutError";
}

/** Lets the indexer try a skipped note again. */
export async function resetIndexAttempts(
  pool: Pool,
  owner: string,
  capture: string,
) {
  await pool.query(
    "DELETE FROM note_index_attempts WHERE owner_id=$1 AND capture_id=$2",
    [owner, capture],
  );
}

export interface PassageWindow {
  text: string;
  /** Code point offsets into the current note text (without the correction). */
  start: number;
  end: number;
}

/** The whole note (with any correction first), then every two-sentence sliding window. */
export function passageWindows(
  text: string,
  correction: string | null,
): PassageWindow[] {
  const points = Array.from(text);
  const clip = (value: string) =>
    Array.from(value).slice(0, WINDOW_CHARS).join("");
  const spans = sentences(text);
  return [
    {
      text: clip(correction ? `${correction}\n${text}` : text),
      start: 0,
      end: Math.min(points.length, WINDOW_CHARS),
    },
    ...spans.slice(1, MAX_WINDOWS).map((next, i) => ({
      text: clip(points.slice(spans[i]!.start, next.end).join("")),
      start: spans[i]!.start,
      end: next.end,
    })),
  ];
}

/** Keeps `note_passages` in step with the current text of an owner's notes. */
export class NoteIndex {
  constructor(
    readonly pool: Pool,
    readonly model: OwnerModel,
    readonly githubApproved = model.mode === "fixture",
    /** The owner's daily budget, of which indexing may use up to half, and its time for one tick. */
    private readonly limits: {
      dailyTokens?: number;
      dailyCost?: number;
      tickMs?: number;
    } = {},
  ) {}

  /**
   * Index up to `limit` notes whose current version has no rows. Failures never affect the notes; they are
   * counted per note and version in the database, so backoff holds across restarts and short-lived workers.
   */
  async indexPending(owner: string, limit = 8): Promise<number> {
    const pause = await this.pause(owner);
    if (pause.wait) return 0;
    const pending = await this.pool.query(
      `SELECT ${currentNoteFields},COALESCE(a.attempts,0) AS attempts FROM captures c ${currentTextJoin}
       LEFT JOIN note_index_attempts a ON a.owner_id=c.owner_id AND a.capture_id=c.id AND a.model=$2
         AND a.note_version=c.note_version AND a.correction_version=COALESCE(cr.version,0)
       WHERE c.owner_id=$1 AND ${eligibleNoteSql("$5")}
         AND (a.capture_id IS NULL OR a.retry_after<=now())
         AND NOT EXISTS(
         SELECT 1 FROM note_passages p WHERE p.owner_id=c.owner_id AND p.capture_id=c.id AND p.model=$2 AND p.dimensions=$3
           AND p.note_version=c.note_version AND p.correction_version=COALESCE(cr.version,0))
       ORDER BY COALESCE(a.attempts,0),COALESCE(c.edited_at,c.created_at) DESC,c.id LIMIT $4`,
      [
        owner,
        this.model.embeddingModel,
        this.model.dimensions,
        // While the provider looks down, one note finds out whether it is back.
        pause.suspect ? 1 : limit,
        this.githubApproved,
      ],
    );
    let indexed = 0;
    let failures = 0;
    let failed = 0;
    const deadline = Date.now() + (this.limits.tickMs ?? TICK_MS);
    for (const [started, note] of pending.rows.entries()) {
      if (started && Date.now() >= deadline) break;
      // The rest of the day's budget is left to extraction and questions.
      if (await this.halfSpent(owner)) break;
      try {
        const windows = passageWindows(note.text, note.correction);
        const vectors: number[][] = [];
        for (let i = 0; i < windows.length; i += 8) {
          const batch = windows.slice(i, i + 8).map((w) => w.text);
          const result = await this.model.embed(owner, batch, "document");
          vectors.push(
            ...validateVectors(
              result.vectors,
              batch.length,
              this.model.dimensions,
            ),
          );
        }
        if (await this.publish(owner, note, windows, vectors)) indexed++;
        failures = 0;
      } catch (error) {
        const budget = /quota/u.test((error as Error).message);
        const outage = !budget && isOutage(error);
        await this.failed(owner, note, budget, outage);
        // A spent budget, two outage failures in a row or the day's last allowed one end the tick. A note
        // the provider rejects does not hold back the others.
        if (
          budget ||
          (outage && (++failures >= 2 || ++failed >= pause.allowance))
        )
          break;
      }
    }
    return indexed;
  }

  /** Whether today's usage, counted as the budget ledger counts it, has passed half of either limit. */
  private async halfSpent(owner: string) {
    const { dailyTokens = Infinity, dailyCost = Infinity } = this.limits;
    if (dailyTokens === Infinity && dailyCost === Infinity) return false;
    const recorded =
      "status='completed' AND input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND embedding_tokens IS NOT NULL AND cost_microusd IS NOT NULL";
    const {
      rows: [used],
    } = await this.pool.query<{ tokens: number; cost: number }>(
      `SELECT coalesce(sum(CASE WHEN ${recorded} THEN input_tokens+output_tokens+embedding_tokens ELSE reserved_tokens END),0)::float AS tokens,
         coalesce(sum(CASE WHEN ${recorded} THEN cost_microusd ELSE reserved_cost END),0)::float AS cost
       FROM model_usage WHERE owner_id=$1 AND created_at>=date_trunc('day',now())`,
      [owner],
    );
    return used!.tokens > dailyTokens / 2 || used!.cost > dailyCost / 2;
  }

  /**
   * Owner-wide pause: after a spent budget, after the day's allowed outage failures, or while several notes
   * have met an outage and nothing has succeeded since, doubling up to an hour, whatever their attempts.
   * A note the provider rejects pauses only itself. The day's count comes from the rows still present, so a
   * note since indexed, reprocessed or deleted no longer counts.
   */
  private async pause(owner: string) {
    const {
      rows: [row],
    } = await this.pool.query<{
      budget: boolean;
      notes: number;
      failures: number;
      age: number | null;
      today: number;
    }>(
      `SELECT COALESCE(bool_or(attempts=0 AND retry_after>now()),false) AS budget,
         count(*) FILTER (WHERE fresh)::int AS notes,
         COALESCE(sum(attempts) FILTER (WHERE fresh),0)::int AS failures,
         EXTRACT(EPOCH FROM now()-max(failed_at) FILTER (WHERE fresh))::float AS age,
         (SELECT COALESCE(sum(day_calls),0)::int FROM note_index_attempts
           WHERE owner_id=$1 AND failed_at>=date_trunc('day',now())) AS today
       FROM (SELECT a.*,a.outage AND a.failed_at>COALESCE(
           (SELECT max(p.created_at) FROM note_passages p WHERE p.owner_id=$1 AND p.model=$2),'-infinity') AS fresh
         FROM note_index_attempts a WHERE a.owner_id=$1 AND a.model=$2) rows`,
      [owner, this.model.embeddingModel],
    );
    const suspect = row!.notes >= 2;
    const seconds = Math.min(
      MAX_PAUSE_SECONDS,
      RETRY_SECONDS[0]! * 2 ** Math.min(20, row!.failures - 2),
    );
    const allowance = MAX_DAILY_FAILURES - row!.today;
    return {
      suspect,
      allowance,
      wait:
        row!.budget ||
        allowance <= 0 ||
        (suspect && (row!.age ?? Infinity) < seconds),
    };
  }

  private async failed(
    owner: string,
    note: {
      id: string;
      note_version: number;
      correction_version: number;
      attempts: number;
    },
    budget: boolean,
    outage: boolean,
  ) {
    const attempts = Math.min(MAX_ATTEMPTS, note.attempts + (budget ? 0 : 1));
    const wait =
      attempts >= MAX_ATTEMPTS
        ? USED_UP_SECONDS
        : budget
          ? RETRY_SECONDS[0]!
          : RETRY_SECONDS[attempts - 1]!;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Deletion locks the capture too; a deleted note leaves no row behind.
      const locked = await client.query(
        "SELECT 1 FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, note.id],
      );
      if (locked.rowCount) {
        const {
          rows: [earlier],
        } = await client.query<{ calls: number }>(
          `DELETE FROM note_index_attempts WHERE owner_id=$1 AND capture_id=$2 AND model=$3
           RETURNING CASE WHEN failed_at>=date_trunc('day',now()) THEN day_calls ELSE 0 END AS calls`,
          [owner, note.id, this.model.embeddingModel],
        );
        await client.query(
          `INSERT INTO note_index_attempts(owner_id,capture_id,model,note_version,correction_version,attempts,retry_after,outage,day_calls)
           VALUES($1,$2,$3,$4,$5,$6,now()+make_interval(secs=>$7),$8,$9)`,
          [
            owner,
            note.id,
            this.model.embeddingModel,
            note.note_version,
            note.correction_version,
            attempts,
            wait,
            outage,
            (earlier?.calls ?? 0) + (outage ? 1 : 0),
          ],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /** Replace a note's rows only if it is still the version that was embedded. */
  private async publish(
    owner: string,
    note: { id: string; note_version: number; correction_version: number },
    windows: PassageWindow[],
    vectors: number[][],
  ) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Edits, corrections and deletion all lock the capture, so this check holds until commit.
      const locked = await client.query(
        "SELECT 1 FROM captures WHERE owner_id=$1 AND id=$2 FOR UPDATE",
        [owner, note.id],
      );
      const current =
        locked.rowCount &&
        (
          await client.query(
            `SELECT 1 FROM captures c ${currentTextJoin} WHERE c.owner_id=$1 AND c.id=$2 AND c.note_version=$3 AND COALESCE(cr.version,0)=$4`,
            [owner, note.id, note.note_version, note.correction_version],
          )
        ).rowCount;
      if (current) {
        await client.query(
          "DELETE FROM note_passages WHERE owner_id=$1 AND capture_id=$2 AND model=$3",
          [owner, note.id, this.model.embeddingModel],
        );
        await client.query(
          "DELETE FROM note_index_attempts WHERE owner_id=$1 AND capture_id=$2 AND model=$3",
          [owner, note.id, this.model.embeddingModel],
        );
        await client.query(
          `INSERT INTO note_passages(owner_id,capture_id,note_version,correction_version,ordinal,span_start,span_end,model,dimensions,embedding)
           SELECT $1,$2,$3,$4,w.i-1,(w.value->>'start')::int,(w.value->>'end')::int,$5,$6,(w.value->>'embedding')::vector
           FROM jsonb_array_elements($7::jsonb) WITH ORDINALITY w(value,i)`,
          [
            owner,
            note.id,
            note.note_version,
            note.correction_version,
            this.model.embeddingModel,
            this.model.dimensions,
            JSON.stringify(
              windows.map((w, i) => ({
                start: w.start,
                end: w.end,
                embedding: JSON.stringify(vectors[i]),
              })),
            ),
          ],
        );
      }
      await client.query("COMMIT");
      return Boolean(current);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
