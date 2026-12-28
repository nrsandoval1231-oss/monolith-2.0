import type { Pool } from "pg";
import type {
  Capture,
  GraphResponse,
  GraphCluster,
  MemoryKind,
  ModelMode,
  MemoryEvidence,
} from "@monolith/contracts";
import { eligibleSql, evidence, sourceFields, sourceJoin } from "./recall";
import {
  type MemoryConnectionRow,
  toMemoryConnection,
} from "./memory-connections";
export const graphKinds = [
  "fact",
  "preference",
  "person",
  "project",
  "decision",
  "goal",
  "commitment",
  "event",
  "relationship",
] as const;
const labels: Record<MemoryKind, string> = {
  fact: "Facts",
  preference: "Preferences",
  person: "People",
  project: "Projects",
  decision: "Decisions",
  goal: "Goals",
  commitment: "Commitments",
  event: "Events",
  relationship: "Relationships",
};
/** Read-only bounded projection: positions/grouping never create relationship evidence. */
export class GraphRepository {
  constructor(
    private readonly pool: Pool,
    private readonly mode: ModelMode = "disabled",
  ) {}
  async projection(
    owner: string,
    options: {
      scope?: "universe";
      cluster?: MemoryKind | "captures";
      focus?: string;
      ids?: string[];
      repositoryIds?: string[];
    } = {},
  ): Promise<GraphResponse | null> {
    if (
      options.repositoryIds &&
      (options.repositoryIds.length > 5 ||
        options.repositoryIds.some((id) => !/^\d{1,20}$/.test(id)))
    )
      throw new Error("invalid_graph_input");
    const client = await this.pool.connect();
    const universe = options.scope === "universe";
    const nodeLimit = universe ? 2500 : 120,
      edgeLimit = universe ? 20000 : 200;
    const originalLimit = universe ? 2500 : 30;
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await client.query("SET LOCAL statement_timeout='5000ms'");
      // Cold statistics can favor nested loops that pair all endpoint memories
      // before joining the persisted edges. Prefer set joins in this snapshot.
      // Required lateral loops still work, and their planner penalties must not
      // cause JIT compilation to dominate a bounded projection.
      await client.query("SET LOCAL enable_nestloop=off; SET LOCAL jit=off");
      const load = async (extra: string, params: unknown[]) =>
        (
          await client.query(
            `SELECT ${sourceFields} FROM memories m ${sourceJoin} WHERE m.owner_id=$1 AND ${eligibleSql} AND COALESCE((SELECT decision FROM memory_reviews r WHERE r.owner_id=m.owner_id AND r.memory_id=m.id AND decision IN ('accepted','rejected') ORDER BY version DESC LIMIT 1),m.review_state)<>'rejected' ${extra} AND ($${params.length + 2}::text[] IS NULL OR EXISTS(SELECT 1 FROM github_versions gv WHERE gv.owner_id=m.owner_id AND gv.capture_id=m.capture_id AND gv.repository_id=ANY($${params.length + 2}))) ORDER BY c.captured_at DESC,m.id LIMIT ${nodeLimit + 1}`,
            [owner, ...params, options.repositoryIds ?? null],
          )
        ).rows;
      let rows: any[] = [];
      const requested = (
        options.ids ?? (options.focus ? [options.focus] : [])
      ).map((id) => id.toLowerCase());
      if (requested.length) {
        if (
          requested.length > 20 ||
          new Set(requested).size !== requested.length ||
          (options.focus && options.ids)
        )
          throw new Error("invalid_graph_input");
        const requestedRows = await load("AND m.id=ANY($2::uuid[])", [
          requested,
        ]);
        const requestedById = new Map(
          requestedRows.map((row) => [row.id, row]),
        );
        for (const id of requested) {
          const item = requestedById.has(id)
            ? await evidence(requestedById.get(id))
            : null;
          if (!item || item.reviewState === "rejected") {
            await client.query("COMMIT");
            return null;
          }
        }
        rows = await load(
          `AND (m.id=ANY($2::uuid[]) OR m.id IN (SELECT to_memory_id FROM memory_connection_projection WHERE owner_id=$1 AND from_memory_id=ANY($2::uuid[]) AND status<>'rejected' UNION SELECT from_memory_id FROM memory_connection_projection WHERE owner_id=$1 AND to_memory_id=ANY($2::uuid[]) AND status<>'rejected'))`,
          [requested],
        );
        // Preserve every explicit source, including disconnected or older evidence.
        rows = [
          ...requested.map((id) => requestedById.get(id)!),
          ...rows.filter((row) => !requestedById.has(row.id)),
        ];
      } else if (options.cluster !== "captures") {
        rows = await load(
          options.cluster ? "AND m.memory_type=$2" : "",
          options.cluster ? [options.cluster] : [],
        );
      }
      const valid: MemoryEvidence[] = [];
      const noteCharacters = new Map<string, number>();
      for (const row of rows) {
        const item = await evidence(row);
        if (item && item.reviewState !== "rejected") {
          valid.push(item);
          // sourceFields returns the entire note at the extraction revision;
          // do not size a note by the length of an extracted passage.
          noteCharacters.set(
            item.id,
            Array.from(row.original_text as string).length,
          );
        }
      }
      let truncated = rows.length > nodeLimit;
      const selected = valid.slice(0, nodeLimit);
      const byId = new Map(selected.map((m) => [m.id, m]));
      const relationRows = selected.length
        ? (
            await client.query<MemoryConnectionRow>(
              `SELECT * FROM memory_connection_projection WHERE owner_id=$1 AND status<>'rejected' AND from_memory_id=ANY($2::uuid[]) AND to_memory_id=ANY($2::uuid[]) ORDER BY grounded DESC,created_at,id LIMIT ${edgeLimit + 1}`,
              [owner, [...byId.keys()]],
            )
          ).rows
        : [];
      truncated ||= relationRows.length > edgeLimit;
      const edges = relationRows
        .slice(0, edgeLimit)
        .flatMap((row) => toMemoryConnection(row, byId) ?? []);
      const clusters: GraphCluster[] = graphKinds.flatMap((kind) => {
        const members = selected.filter((m) => m.kind === kind);
        return members.length
          ? [
              {
                id: kind,
                label: labels[kind],
                memoryIds: members.map((m) => m.id),
                captureCount: new Set(members.map((m) => m.captureId)).size,
              },
            ]
          : [];
      });
      let captures: Capture[] = [];
      if (
        !options.repositoryIds &&
        (universe || !selected.length) &&
        !options.focus &&
        !options.ids &&
        (!options.cluster || options.cluster === "captures")
      ) {
        const originals = (
          await client.query(
            `SELECT c.id,c.original_text,COALESCE(n.text,c.original_text) current_text,c.note_version,c.captured_at,c.created_at,c.state,c.source FROM captures c LEFT JOIN note_revisions n ON n.owner_id=c.owner_id AND n.capture_id=c.id AND n.version=c.note_version WHERE c.owner_id=$1 AND c.type='text' AND c.source='web' AND NOT(c.id=ANY($2::uuid[])) ORDER BY c.captured_at DESC,c.id LIMIT ${originalLimit + 1}`,
            [owner, [...new Set(selected.map((m) => m.captureId))]],
          )
        ).rows;
        truncated ||= originals.length > originalLimit;
        captures = originals.slice(0, originalLimit).map((r) => ({
          id: r.id,
          type: "text",
          originalText: r.original_text,
          currentText: r.current_text,
          ...(universe ? { noteVersion: r.note_version } : {}),
          capturedAt: new Date(r.captured_at).toISOString(),
          createdAt: new Date(r.created_at).toISOString(),
          source: r.source,
          state: r.state,
        }));
        if (captures.length)
          clusters.push({
            id: "captures",
            label: "Originals",
            memoryIds: [],
            captureCount: captures.length,
          });
      }
      await client.query("COMMIT");
      return {
        mode: this.mode,
        ...(universe ? { scope: "universe" as const } : {}),
        clusters,
        nodes: selected.map((m) => ({
          id: m.id,
          clusterId: m.kind,
          evidence: m,
          noteCharacters: noteCharacters.get(m.id),
        })),
        edges,
        captures,
        bounds: { nodeLimit, edgeLimit, truncated },
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
