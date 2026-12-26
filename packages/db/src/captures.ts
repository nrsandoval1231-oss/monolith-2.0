import { githubEvidenceSql, githubEligibleSql } from "./github-sql";
import { queryWithDeadline, type ReadDeadline } from "./deadline";
import type { Pool, PoolClient } from "pg";
import type {
  Capture,
  CreateCapture,
  NoteEdit,
  NoteRevision,
} from "@monolith/contracts";
import { enqueueJob } from "./jobs";
import { DeletedCaptureError, lockSubmission } from "./lifecycle";
import { lockGithub } from "./github-lock";
import { organizationJoins } from "./organization";
export class NoteConflictError extends Error {}
export class ConflictError extends Error {}
type CaptureRow = {
  id: string;
  state: Capture["state"];
  source: Capture["source"];
  github?: Capture["github"];
  original_text: string;
  current_text?: string;
  title?: string;
  note_version?: number;
  edited_at?: Date;
  exact_match?: boolean;
  captured_at: Date;
  created_at: Date;
};
function fromRow(row: CaptureRow): Capture {
  return {
    id: row.id,
    type: "text",
    originalText: row.original_text,
    currentText: row.current_text ?? row.original_text,
    ...(row.title ? { title: row.title } : {}),
    noteVersion: row.note_version ?? 0,
    updatedAt: (row.edited_at ?? row.created_at).toISOString(),
    capturedAt: row.captured_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    source: row.source,
    ...(row.exact_match === undefined ? {} : { exactMatch: row.exact_match }),
    ...(row.github ? { github: row.github } : {}),
    state: row.state,
  };
}
const currentNoteJoin = `LEFT JOIN note_revisions n ON n.owner_id=c.owner_id AND n.capture_id=c.id AND n.version=c.note_version`;
const currentNoteText = "COALESCE(n.text,c.original_text)";
const activity = "COALESCE(c.edited_at,c.created_at)";
/** A literal ILIKE substring pattern: the owner's wildcards are ordinary text. */
const containing = (text: string) =>
  "%" + text.replace(/[\\%_]/g, "\\$&") + "%";
/** The words a keyword search must all find, without the punctuation around them. */
const searchWords = (query: string) => [
  ...new Set(
    query
      .split(/\s+/u)
      .map((word) =>
        word.replace(/^[,.;:!?"'()[\]{}“”‘’…]+|[,.;:!?"'()[\]{}“”‘’…]+$/gu, ""),
      )
      .filter(Boolean),
  ),
];
/** Current text, effective title and effective tags, as one searchable value. */
const searchedText = `(${currentNoteText} || E'\\n' || COALESCE(choice.title,org.title,'') || E'\\n' || COALESCE(array_to_string(COALESCE(choice.tags,org.tags),E'\\n'),''))`;
type RevisionRow = { version: number; text: string; created_at: Date | string };
function noteRevision(row: RevisionRow): NoteRevision {
  return {
    version: row.version,
    text: row.text,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class CaptureRepository {
  constructor(
    readonly pool: Pool,
    readonly options: {
      processingVersion?: string;
      readDeadline?: ReadDeadline;
    } = {},
  ) {}
  async create(
    owner: string,
    input: CreateCapture,
  ): Promise<{ capture: Capture; created: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await createCaptureInTransaction(
        client,
        owner,
        input,
        this.options.processingVersion,
      );
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async revise(
    owner: string,
    id: string,
    input: NoteEdit,
  ): Promise<NoteRevision | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await lockGithub(client, owner);
      const capture = (
        await client.query(
          "SELECT note_version FROM captures WHERE owner_id=$1 AND id=$2 AND source='web' AND type='text' FOR UPDATE",
          [owner, id],
        )
      ).rows[0];
      if (!capture) {
        const deleted = await client.query(
          "SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND capture_id=$2",
          [owner, id],
        );
        if (deleted.rowCount) throw new DeletedCaptureError();
        await client.query("COMMIT");
        return null;
      }
      const replay = (
        await client.query(
          "SELECT * FROM note_revisions WHERE owner_id=$1 AND operation_id=$2",
          [owner, input.operationId],
        )
      ).rows[0];
      if (replay) {
        if (
          replay.capture_id !== id ||
          replay.version !== input.expectedVersion + 1 ||
          replay.text !== input.text
        )
          throw new NoteConflictError();
        await client.query("COMMIT");
        return noteRevision(replay);
      }
      if (capture.note_version !== input.expectedVersion)
        throw new NoteConflictError();
      const version = input.expectedVersion + 1;
      const row = (
        await client.query<RevisionRow>(
          "INSERT INTO note_revisions(owner_id,capture_id,version,text,operation_id) VALUES ($1,$2,$3,$4,$5) RETURNING *",
          [owner, id, version, input.text, input.operationId],
        )
      ).rows[0];
      await client.query(
        "UPDATE captures SET note_version=$3,edited_at=$4,state='stored' WHERE owner_id=$1 AND id=$2",
        [owner, id, version, row.created_at],
      );
      await client.query(
        "UPDATE memories SET is_current=false WHERE owner_id=$1 AND capture_id=$2 AND is_current",
        [owner, id],
      );
      if (this.options.processingVersion)
        await enqueueJob(client, owner, id, this.options.processingVersion);
      await client.query("COMMIT");
      return noteRevision(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async revisions(owner: string, id: string, before: number) {
    const result = await queryWithDeadline<{ versions: RevisionRow[] }>(
      this.pool,
      `SELECT COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.version DESC) FROM
        (SELECT version,text,created_at FROM note_revisions WHERE owner_id=$1 AND capture_id=$2 AND version<$3 ORDER BY version DESC LIMIT 31) r
      ),'[]'::jsonb) AS versions FROM captures WHERE owner_id=$1 AND id=$2`,
      [owner, id, before],
      this.options.readDeadline,
    );
    if (!result.rows[0]) return null;
    const rows = result.rows[0].versions;
    return {
      revisions: rows.slice(0, 30).map(noteRevision),
      nextVersion: rows.length > 30 ? rows[29].version : null,
    };
  }

  async revision(owner: string, id: string, version: number) {
    const result = await queryWithDeadline<RevisionRow>(
      this.pool,
      `SELECT version,text,created_at FROM note_revisions WHERE owner_id=$1 AND capture_id=$2 AND version=$3
       UNION ALL SELECT 0,original_text,created_at FROM captures WHERE owner_id=$1 AND id=$2 AND $3=0 AND type='text'`,
      [owner, id, version],
      this.options.readDeadline,
    );
    return result.rows[0] ? noteRevision(result.rows[0]) : null;
  }

  async get(owner: string, id: string): Promise<Capture | null> {
    // Bounded by a server-side deadline: opening a source must fail fast, never hang.
    const result = await queryWithDeadline<CaptureRow>(
      this.pool,
      `SELECT c.*,${currentNoteText} AS current_text,COALESCE(choice.title,org.title) AS title,${githubEvidenceSql} AS github FROM captures c ${currentNoteJoin} ${organizationJoins} CROSS JOIN LATERAL (SELECT c.owner_id,c.id AS capture_id) m WHERE c.owner_id=$1 AND c.id=$2`,
      [owner, id],
      this.options.readDeadline,
    );
    return result.rows[0] ? fromRow(result.rows[0]) : null;
  }
  async list(
    owner: string,
    query: string,
    cursor?: { createdAt: string; id: string; exact?: boolean },
    collection?: string,
  ): Promise<Capture[]> {
    // Literal matching, never semantic recall, and independent of any processing:
    // the whole query first, then notes holding every word in any order.
    const search = query.trim();
    const values: unknown[] = [owner];
    const bind = (value: unknown) => "$" + values.push(value);
    let exact = "";
    let matches = "";
    if (search) {
      exact = `${searchedText} ILIKE ${bind(containing(search))}::text`;
      const words = searchWords(search);
      // One JSON value, so the deadline read below can carry the list.
      matches = words.length
        ? `AND (${exact} OR ${searchedText} ILIKE ALL(ARRAY(SELECT jsonb_array_elements_text(${bind(JSON.stringify(words.map(containing)))}::jsonb))))`
        : `AND ${exact}`;
    }
    const after = cursor
      ? search
        ? `AND ((${exact}),${activity},c.id) < (${bind(cursor.exact ?? false)}::boolean,${bind(cursor.createdAt)}::timestamptz,${bind(cursor.id)}::uuid)`
        : `AND (${activity},c.id) < (${bind(cursor.createdAt)}::timestamptz,${bind(cursor.id)}::uuid)`
      : "";
    const inCollection = collection ? bind(collection) : "";
    // Scanning many notes is cheaper interpreted than JIT-compiled.
    const result = await queryWithDeadline<CaptureRow>(
      this.pool,
      `SELECT c.*,${currentNoteText} AS current_text,COALESCE(choice.title,org.title) AS title,${githubEvidenceSql} AS github${search ? `,${exact} AS exact_match` : ""} FROM captures c ${currentNoteJoin} ${organizationJoins} CROSS JOIN LATERAL (SELECT c.owner_id,c.id AS capture_id) m WHERE c.owner_id=$1 AND ${githubEligibleSql} ${matches} ${after}
      ${
        collection
          ? `AND org.collections @> jsonb_build_array(jsonb_build_object('id',${inCollection}::text))
      AND NOT ${inCollection}=ANY(COALESCE(choice.excluded_collections,'{}'))`
          : ""
      }
      ORDER BY ${search ? "exact_match DESC, " : ""}${activity} DESC, c.id DESC LIMIT 31`,
      values,
      this.options.readDeadline,
      { jit: false },
    );
    return result.rows.map(fromRow);
  }
}

/** Shared transactional insertion used by the native adapter; public web inputs cannot set source. */
export async function createCaptureInTransaction(
  client: PoolClient,
  owner: string,
  input: CreateCapture,
  processingVersion?: string,
  source: Capture["source"] = "web",
) {
  await client.query(
    "INSERT INTO users(id) VALUES ($1) ON CONFLICT DO NOTHING",
    [owner],
  );
  await lockSubmission(client, owner, input.idempotencyKey);
  if (
    (
      await client.query(
        "SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND idempotency_key=$2",
        [owner, input.idempotencyKey],
      )
    ).rowCount
  )
    throw new DeletedCaptureError();
  const inserted = await client.query<CaptureRow>(
    `INSERT INTO captures(id,owner_id,type,original_text,captured_at,idempotency_key,source)
        VALUES ($1,$2,'text',$3,$4,$5,$6) ON CONFLICT (owner_id,idempotency_key) DO NOTHING RETURNING *`,
    [
      crypto.randomUUID(),
      owner,
      input.originalText,
      input.capturedAt,
      input.idempotencyKey,
      source,
    ],
  );
  const row =
    inserted.rows[0] ??
    (
      await client.query<CaptureRow>(
        "SELECT * FROM captures WHERE owner_id=$1 AND idempotency_key=$2",
        [owner, input.idempotencyKey],
      )
    ).rows[0];
  if (
    row.original_text !== input.originalText ||
    row.captured_at.getTime() !== new Date(input.capturedAt).getTime()
  )
    throw new ConflictError("Idempotency key already used");
  if (inserted.rowCount)
    await client.query(
      "INSERT INTO audit_events(id,owner_id,capture_id,action) VALUES ($1,$2,$3,$4)",
      [crypto.randomUUID(), owner, row.id, "capture.created"],
    );
  if (inserted.rowCount && processingVersion)
    await enqueueJob(client, owner, row.id, processingVersion);
  if (inserted.rowCount && processingVersion) row.state = "queued";

  // A creation replay acknowledges the immutable first write, even after edits.
  return {
    capture: fromRow({ ...row, note_version: 0, edited_at: undefined }),
    created: Boolean(inserted.rowCount),
  };
}
