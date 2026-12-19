import type { Pool, PoolClient } from "pg";
import type {
  CollectionList,
  NoteCollection,
  NoteOrganization,
  OrganizationPatch,
} from "@monolith/contracts";
import { sourceHash } from "@monolith/memory";
import { queryWithDeadline, type ReadDeadline } from "./deadline";

export const organizationJoins = `
  LEFT JOIN current_note_organization org ON org.owner_id=c.owner_id AND org.capture_id=c.id
  LEFT JOIN note_organization_overrides choice ON choice.owner_id=c.owner_id AND choice.capture_id=c.id`;

export class OrganizationConflictError extends Error {}

const details = `SELECT c.note_version, org.title, org.tags, org.collections,
  choice.version AS operation_version, choice.title AS owner_title, choice.tags AS owner_tags,
  choice.excluded_collections, j.status, j.finished_at, j.processor_version
  FROM captures c ${organizationJoins}
  LEFT JOIN LATERAL (
    SELECT status,finished_at,processor_version FROM processing_jobs
    WHERE owner_id=c.owner_id AND capture_id=c.id AND note_version=c.note_version
      AND source_revision=COALESCE((SELECT max(r.version) FROM corrections r
        WHERE r.owner_id=c.owner_id AND r.capture_id=c.id),0)
    ORDER BY generation DESC LIMIT 1
  ) j ON true
  WHERE c.owner_id=$1 AND c.id=$2 AND c.source='web' AND c.type='text'`;

type OrganizationRow = {
  note_version: number;
  title: string | null;
  tags: string[] | null;
  collections: NoteCollection[] | null;
  operation_version: number | null;
  owner_title: string | null;
  owner_tags: string[] | null;
  excluded_collections: string[] | null;
  status: "pending" | "running" | "failed" | "completed" | null;
  finished_at: Date | null;
  processor_version: string | null;
};

function processingStatus(
  row: OrganizationRow,
  versions: readonly string[],
): NoteOrganization["status"] {
  if (!versions.length) return "disabled";
  if (!row.status) return "waiting";
  if (row.status === "completed") return row.collections ? "ready" : "waiting";
  if (row.status === "failed" && row.finished_at) return "failed";
  if (!versions.includes(row.processor_version ?? "")) return "unavailable";
  if (row.status === "running") return "processing";
  if (row.status === "failed") return "retrying";
  return "waiting";
}

function fromRow(
  row: OrganizationRow,
  versions: readonly string[],
): NoteOrganization {
  return {
    noteVersion: row.note_version,
    operationVersion: row.operation_version ?? 0,
    title: row.owner_title ?? row.title,
    tags: row.owner_tags ?? row.tags ?? [],
    collections: row.collections ?? [],
    overrides: {
      title: row.owner_title,
      tags: row.owner_tags,
      excludedCollections: row.excluded_collections ?? [],
    },
    status: processingStatus(row, versions),
  };
}

export class OrganizationRepository {
  constructor(
    private readonly pool: Pool,
    private readonly deadline?: ReadDeadline,
  ) {}

  async get(owner: string, id: string, versions: readonly string[]) {
    const { rows } = await queryWithDeadline<OrganizationRow>(
      this.pool,
      details,
      [owner, id],
      this.deadline,
    );
    return rows[0] ? fromRow(rows[0], versions) : null;
  }

  async patch(
    owner: string,
    id: string,
    input: OrganizationPatch,
    versions: readonly string[],
  ) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Same capture lock as revisions, corrections, deletion and job publication.
      await client.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND id=$2 AND source='web' AND type='text' FOR UPDATE",
        [owner, id],
      );
      const {
        rows: [row],
      } = await client.query<OrganizationRow>(details, [owner, id]);
      if (!row) {
        await client.query("COMMIT");
        return null;
      }
      const existing = fromRow(row, versions);
      if (
        existing.noteVersion !== input.noteVersion ||
        existing.operationVersion !== input.operationVersion
      )
        throw new OrganizationConflictError();
      const title =
        input.title === undefined ? existing.overrides.title : input.title;
      const tags =
        input.tags === undefined ? existing.overrides.tags : input.tags;
      const uniqueTags = tags && [
        ...new Map(
          tags.map((tag) => [tag.normalize("NFKC").toLowerCase(), tag]),
        ).values(),
      ];
      const excluded = [
        ...new Set(
          input.excludedCollections ?? existing.overrides.excludedCollections,
        ),
      ];
      if (
        excluded.some(
          (key) =>
            !existing.overrides.excludedCollections.includes(key) &&
            !existing.collections.some(({ id }) => id === key),
        )
      )
        throw new OrganizationConflictError();
      const operationVersion = existing.operationVersion + 1;
      await client.query(
        `INSERT INTO note_organization_overrides(owner_id,capture_id,version,title,tags,excluded_collections)
         VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (owner_id,capture_id) DO UPDATE
         SET version=EXCLUDED.version,title=EXCLUDED.title,tags=EXCLUDED.tags,excluded_collections=EXCLUDED.excluded_collections`,
        [owner, id, operationVersion, title, uniqueTags, excluded],
      );
      await client.query("COMMIT");
      return fromRow(
        {
          ...row,
          operation_version: operationVersion,
          owner_title: title,
          owner_tags: uniqueTags,
          excluded_collections: excluded,
        },
        versions,
      );
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async collections(
    owner: string,
    cursor: string | null,
  ): Promise<CollectionList> {
    const { rows } = await queryWithDeadline<
      CollectionList["collections"][number]
    >(
      this.pool,
      `SELECT m.id,min(m.kind) AS kind,min(m.label) AS label,count(*)::int AS "noteCount",
         CASE WHEN min(m.kind)='person' AND count(*)=1 THEN min(COALESCE(choice.title,org.title)) END AS context
       FROM current_note_organization org
       LEFT JOIN note_organization_overrides choice USING(owner_id,capture_id)
       CROSS JOIN LATERAL jsonb_to_recordset(org.collections) AS m(id text,kind text,label text)
       WHERE org.owner_id=$1 AND ($2::text IS NULL OR m.id>$2)
         AND NOT m.id=ANY(COALESCE(choice.excluded_collections,'{}'))
       GROUP BY m.id ORDER BY m.id LIMIT 31`,
      [owner, cursor],
      this.deadline,
    );
    const collections = rows.slice(0, 30);
    return {
      collections,
      nextCursor: rows.length > 30 ? collections[29].id : null,
    };
  }
}

type Generated = {
  title: string;
  tags: string[];
  collections: Array<{
    kind: Exclude<NoteCollection["kind"], "date">;
    label: string;
    key: string;
  }>;
};

/** Called only inside the leased job's fenced commit transaction. */
export async function publishOrganization(
  client: PoolClient,
  owner: string,
  job: {
    id: string;
    capture_id: string;
    note_version: number;
    source_revision: number;
  },
  capturedAt: string,
  generated: Generated,
) {
  const collections = new Map<string, NoteCollection>();
  for (const { kind, label, key } of generated.collections) {
    const id = `${kind}:${await sourceHash(key)}`;
    collections.set(id, { id, kind, label });
  }
  // The capture date is stable across edits. Never infer a date from speculative prose.
  const day = capturedAt.slice(0, 10);
  collections.set(`date:${day}`, {
    id: `date:${day}`,
    kind: "date",
    label: day,
  });
  await client.query(
    `INSERT INTO note_organization(owner_id,capture_id,note_version,source_revision,job_id,title,tags,collections)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(owner_id,capture_id) DO UPDATE
     SET note_version=EXCLUDED.note_version,source_revision=EXCLUDED.source_revision,job_id=EXCLUDED.job_id,
         title=EXCLUDED.title,tags=EXCLUDED.tags,collections=EXCLUDED.collections`,
    [
      owner,
      job.capture_id,
      job.note_version,
      job.source_revision,
      job.id,
      generated.title,
      generated.tags,
      JSON.stringify([...collections.values()]),
    ],
  );
}
