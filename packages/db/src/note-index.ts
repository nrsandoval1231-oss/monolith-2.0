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
/** A failed embedding call keeps its usage reservation, so do not retry on every worker tick. */
const COOLDOWN_MS = 60_000;
const cooling = new WeakMap<Pool, Map<string, number>>();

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
  ) {}

  /** Index up to `limit` notes whose current version has no rows. Failures never affect the notes. */
  async indexPending(owner: string, limit = 8): Promise<number> {
    let waits = cooling.get(this.pool);
    if (!waits) cooling.set(this.pool, (waits = new Map()));
    if ((waits.get(owner) ?? 0) > Date.now()) return 0;
    const pending = await this.pool.query(
      `SELECT ${currentNoteFields} FROM captures c ${currentTextJoin}
       WHERE c.owner_id=$1 AND ${eligibleNoteSql("$5")} AND NOT EXISTS(
         SELECT 1 FROM note_passages p WHERE p.owner_id=c.owner_id AND p.capture_id=c.id AND p.model=$2 AND p.dimensions=$3
           AND p.note_version=c.note_version AND p.correction_version=COALESCE(cr.version,0))
       ORDER BY COALESCE(c.edited_at,c.created_at) DESC,c.id LIMIT $4`,
      [
        owner,
        this.model.embeddingModel,
        this.model.dimensions,
        limit,
        this.githubApproved,
      ],
    );
    let indexed = 0;
    let failures = 0;
    for (const note of pending.rows) {
      const windows = passageWindows(note.text, note.correction);
      const vectors: number[][] = [];
      try {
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
        failures = 0;
      } catch (error) {
        // Quota exhaustion or a provider that is down: defer quietly. One bad note does not block the rest.
        const code = (error as Error).message;
        if (/quota|over_budget/u.test(code) || ++failures >= 2) {
          waits.set(owner, Date.now() + COOLDOWN_MS);
          break;
        }
        continue;
      }
      if (await this.publish(owner, note, windows, vectors)) indexed++;
    }
    return indexed;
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
