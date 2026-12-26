import type { Pool, PoolClient } from "pg";
import type {
  CollectionList,
  NoteCollection,
  NoteOrganization,
  OrganizationPatch,
} from "@monolith/contracts";
import { sourceHash } from "@monolith/memory";
import { queryWithDeadline, type ReadDeadline } from "./deadline";

/** `org.collections` holds the machine's memberships followed by the owner's, which may repeat one. */
export const organizationJoins = `
  LEFT JOIN note_organization_overrides choice ON choice.owner_id=c.owner_id AND choice.capture_id=c.id
  LEFT JOIN LATERAL (
    SELECT g.title,g.tags,g.collections IS NOT NULL AS organized,
      coalesce(g.collections,'[]'::jsonb)||coalesce(choice.added_collections,'[]'::jsonb) AS collections
    FROM (SELECT 1) one
    LEFT JOIN current_note_organization g ON g.owner_id=c.owner_id AND g.capture_id=c.id
  ) org ON true`;

export class OrganizationConflictError extends Error {}

type AddedCollection = Pick<NoteCollection, "id" | "kind" | "label"> & {
  name?: string;
  byRename?: boolean;
};
const MAX_ADDED = 32;

/** Owner names live with the memberships a rename set, so deleting those notes forgets them. */
const ownerNamesSql = `SELECT DISTINCT ON (e->>'id') e->>'id' AS id,e->>'name' AS name
  FROM note_organization_overrides o CROSS JOIN LATERAL jsonb_array_elements(o.added_collections) e
  WHERE o.owner_id=$1 AND e->>'name' IS NOT NULL ORDER BY e->>'id',o.capture_id`;
type NameRow = { id: string; name: string };
const nameMap = (rows: NameRow[]) =>
  new Map(rows.map(({ id, name }) => [id, name]));

const details = `SELECT c.note_version, org.title, org.tags, org.collections, org.organized,
  choice.added_collections,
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
  collections: NoteCollection[];
  organized: boolean;
  added_collections: AddedCollection[] | null;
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
  if (row.status === "completed") return row.organized ? "ready" : "waiting";
  if (row.status === "failed" && row.finished_at) return "failed";
  if (!versions.includes(row.processor_version ?? "")) return "unavailable";
  if (row.status === "running") return "processing";
  if (row.status === "failed") return "retrying";
  return "waiting";
}

function fromRow(
  row: OrganizationRow,
  versions: readonly string[],
  names: ReadonlyMap<string, string>,
): NoteOrganization {
  const collections = new Map<string, NoteCollection>();
  for (const { id, kind, label } of row.collections)
    if (!collections.has(id)) {
      const name = names.get(id);
      collections.set(id, {
        id,
        kind,
        label: name ?? label,
        ...(name ? { renamed: true } : {}),
      });
    }
  return {
    noteVersion: row.note_version,
    operationVersion: row.operation_version ?? 0,
    title: row.owner_title ?? row.title,
    tags: row.owner_tags ?? row.tags ?? [],
    collections: [...collections.values()],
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
    return rows[0] ? fromRow(rows[0], versions, await this.names(owner)) : null;
  }

  private async names(owner: string) {
    const { rows } = await queryWithDeadline<NameRow>(
      this.pool,
      ownerNamesSql,
      [owner],
      this.deadline,
    );
    return nameMap(rows);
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
      const names = nameMap(
        (await client.query<NameRow>(ownerNamesSql, [owner])).rows,
      );
      const existing = fromRow(row, versions, names);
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
      let excluded = [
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
      let added = row.added_collections ?? [];
      const target = input.addCollection;
      if (target !== undefined) {
        const {
          rows: [known],
        } = await client.query<AddedCollection>(
          `SELECT e->>'id' AS id,e->>'kind' AS kind,e->>'label' AS label
           FROM captures c ${organizationJoins},jsonb_array_elements(org.collections) e
           WHERE c.owner_id=$1 AND c.source='web' AND c.type='text' AND e->>'id'=$2 LIMIT 1`,
          [owner, target],
        );
        // Dates record when a note was captured and are never assigned by hand.
        if (!known || known.kind === "date")
          throw new OrganizationConflictError();
        const name = names.get(target);
        added = [
          ...added.filter(({ id }) => id !== target),
          { ...known, ...(name ? { name } : {}) },
        ];
        if (added.length > MAX_ADDED) throw new OrganizationConflictError();
        excluded = excluded.filter((id) => id !== target);
      }
      const operationVersion = existing.operationVersion + 1;
      await client.query(
        `INSERT INTO note_organization_overrides(owner_id,capture_id,version,title,tags,excluded_collections,added_collections)
         VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (owner_id,capture_id) DO UPDATE
         SET version=EXCLUDED.version,title=EXCLUDED.title,tags=EXCLUDED.tags,excluded_collections=EXCLUDED.excluded_collections,added_collections=EXCLUDED.added_collections`,
        [
          owner,
          id,
          operationVersion,
          title,
          uniqueTags,
          excluded,
          JSON.stringify(added),
        ],
      );
      const {
        rows: [saved],
      } = await client.query<OrganizationRow>(details, [owner, id]);
      await client.query("COMMIT");
      return fromRow(saved!, versions, names);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Name a collection for all of its notes, or return it to the automatic name. Naming also
   * keeps those notes in it when later processing words the collection differently.
   */
  async rename(
    owner: string,
    collectionId: string,
    name: string | null,
  ): Promise<boolean> {
    const client = await this.pool.connect();
    const members = `SELECT c.id,choice.added_collections,m.entry
      FROM captures c ${organizationJoins}
      LEFT JOIN LATERAL (
        SELECT e AS entry FROM jsonb_array_elements(org.collections) e WHERE e->>'id'=$2 LIMIT 1
      ) m ON true
      WHERE c.owner_id=$1 AND c.source='web' AND c.type='text' AND m.entry IS NOT NULL
        AND (NOT $2=ANY(COALESCE(choice.excluded_collections,'{}'))
          OR choice.added_collections @> jsonb_build_array(jsonb_build_object('id',$2::text)))`;
    try {
      await client.query("BEGIN");
      const found = await client.query<{ id: string }>(members, [
        owner,
        collectionId,
      ]);
      // Lock in id order, then read again: a note may have changed or gone meanwhile.
      await client.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE",
        [owner, found.rows.map(({ id }) => id)],
      );
      const { rows } = await client.query<{
        id: string;
        added_collections: AddedCollection[] | null;
        entry: AddedCollection;
      }>(members, [owner, collectionId]);
      for (const row of rows) {
        const added = row.added_collections ?? [];
        const current = added.find(({ id }) => id === collectionId);
        const others = added.filter(({ id }) => id !== collectionId);
        let next = others;
        if (name !== null)
          next = [
            ...others,
            current
              ? { ...current, name }
              : {
                  id: collectionId,
                  kind: row.entry.kind,
                  label: row.entry.label,
                  name,
                  byRename: true,
                },
          ];
        else if (current && !current.byRename) {
          const { name: _name, ...kept } = current;
          next = [...others, kept];
        } else if (!current) continue;
        if (next.length > MAX_ADDED) throw new OrganizationConflictError();
        await client.query(
          `INSERT INTO note_organization_overrides(owner_id,capture_id,version,excluded_collections,added_collections)
           VALUES($1,$2,1,'{}',$3) ON CONFLICT (owner_id,capture_id) DO UPDATE
           SET version=note_organization_overrides.version+1,added_collections=EXCLUDED.added_collections`,
          [owner, row.id, JSON.stringify(next)],
        );
      }
      await client.query("COMMIT");
      return rows.length > 0;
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
      `WITH member AS (
         SELECT DISTINCT ON (c.id,e->>'id') e->>'id' AS id,e->>'kind' AS kind,e->>'label' AS label,
           COALESCE(choice.title,org.title) AS title
         FROM captures c ${organizationJoins},jsonb_array_elements(org.collections) e
         WHERE c.owner_id=$1 AND c.source='web' AND c.type='text' AND ($2::text IS NULL OR e->>'id'>$2)
           AND NOT e->>'id'=ANY(COALESCE(choice.excluded_collections,'{}'))
       )
       SELECT id,min(kind) AS kind,min(label) AS label,count(*)::int AS "noteCount",
         CASE WHEN min(kind)='person' AND count(*)=1 THEN min(title) END AS context
       FROM member GROUP BY id ORDER BY id LIMIT 31`,
      [owner, cursor],
      this.deadline,
    );
    const names = await this.names(owner);
    const collections = rows.slice(0, 30).map((collection) => {
      const name = names.get(collection.id);
      return name ? { ...collection, label: name, renamed: true } : collection;
    });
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
