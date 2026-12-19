import { createHash } from "node:crypto";
import { Pool } from "pg";
import { publishNoteRelationships } from "@monolith/db/note-relationships";
import type { MemoryKind } from "@monolith/contracts";

export const denseUniverseOwner = "dense-universe-visual-fixture";

export function denseUniverseDatabase() {
  const connectionString = process.env.DATABASE_URL ?? "";
  const required =
    "Dense Universe evidence requires the disposable loopback monolith_002e_dense_universe_test database.";
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error(required);
  }
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/monolith_002e_dense_universe_test" ||
    url.search ||
    url.hash
  ) {
    throw new Error(required);
  }
  return connectionString;
}

const clusters: readonly [MemoryKind, string][] = [
  ["project", "Riverside"],
  ["person", "Bayside"],
  ["fact", "Cedar"],
  ["decision", "Orchard"],
  ["goal", "Northbank"],
  ["event", "Harbor"],
  ["preference", "Meadow"],
  ["commitment", "Woodland"],
  ["relationship", "Stonebridge"],
];
const entries = [
  "utility timeline",
  "site visit",
  "permit desk",
  "bridge power",
  "pump inspection",
  "survey",
  "access map",
  "field briefing",
  "service estimate",
  "records archive",
  "testing log",
  "route review",
];
const topic = "utility corridor";
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");
// Stable identifiers keep the hash-based position of each node reproducible.
const id = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export async function seedDenseUniverse() {
  const pool = new Pool({ connectionString: denseUniverseDatabase() });
  const client = await pool.connect();
  // Each neighboring pair explicitly shares one workstream. Adjacent districts
  // share a bridge workstream so no visible component consists only of islands.
  const memberships = clusters.flatMap(() => entries.map(() => [] as string[]));
  const connect = (left: number, right: number, label: string) => {
    memberships[left].push(label);
    memberships[right].push(label);
  };
  clusters.forEach(([, district], group) => {
    const start = group * entries.length;
    for (let index = 1; index < entries.length; index++) {
      connect(
        start + index - 1,
        start + index,
        `${district} corridor ${index}`,
      );
    }
    for (let index = 2; index <= 8; index++) {
      connect(start, start + index, `${district} review ${index}`);
    }
    if (group)
      connect(
        start - 1,
        start,
        `${clusters[group - 1][1]}–${district} handover`,
      );
  });
  const sources = clusters.flatMap(([kind, district], group) =>
    entries.map((entry, index) => {
      const number = group * entries.length + index;
      const title = `${district} ${entry}`;
      const projects = memberships[number];
      return {
        kind,
        title,
        projects,
        captureId: id(1000 + number),
        jobId: id(2000 + number),
        memoryId: id(3000 + number),
        date: new Date(Date.UTC(2026, 2, number + 1, 12)).toISOString(),
        quote: `${title}: checked the ${topic} for ${projects.join(", ")}.`,
      };
    }),
  );
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM users WHERE id=$1", [denseUniverseOwner]);
    await client.query("INSERT INTO users(id) VALUES($1)", [
      denseUniverseOwner,
    ]);
    for (const source of sources) {
      await client.query(
        "INSERT INTO captures(id,owner_id,type,original_text,captured_at,idempotency_key,state) VALUES($1,$2,'text',$3,$4,$1,'ready')",
        [source.captureId, denseUniverseOwner, source.quote, source.date],
      );
      await client.query(
        "INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,finished_at) VALUES($1,$2,$3,'dense-visual-fixture','completed',now())",
        [source.jobId, denseUniverseOwner, source.captureId],
      );
      await client.query(
        `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,
           model,prompt_version,version,confidence,review_state,memory_type,source_kind,subject,predicate,job_id,is_current)
         VALUES($1,$2,$3,'claim',$4,'quotation',0,$5,$6,'dense-visual-fixture','v1',1,.9,
           'unreviewed',$7,'capture',$8,'checked',$9,true)`,
        [
          source.memoryId,
          denseUniverseOwner,
          source.captureId,
          source.quote,
          Array.from(source.quote).length,
          sha256(source.quote),
          source.kind,
          source.title,
          source.jobId,
        ],
      );
      const collections = [
        ...source.projects.map((label) => ({
          kind: "project",
          label,
          id: sha256(label),
        })),
        { kind: "topic", label: topic, id: sha256(topic) },
      ];
      await client.query(
        "INSERT INTO note_organization(owner_id,capture_id,note_version,source_revision,job_id,title,tags,collections) VALUES($1,$2,0,0,$3,$4,'{}',$5)",
        [
          denseUniverseOwner,
          source.captureId,
          source.jobId,
          source.title,
          JSON.stringify(collections),
        ],
      );
    }
    for (const { captureId, jobId } of sources) {
      await publishNoteRelationships(
        client,
        denseUniverseOwner,
        captureId,
        jobId,
      );
    }
    const { rows } = await client.query<{ id: string }>(
      "SELECT id FROM current_note_relationships WHERE owner_id=$1 ORDER BY id",
      [denseUniverseOwner],
    );
    await client.query("COMMIT");
    return { sources, persistedEdgeIds: rows.map(({ id }) => id) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
