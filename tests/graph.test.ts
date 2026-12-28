import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { testPool } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { GraphRepository } from "@monolith/db/graph";
import { createIntelligence } from "../apps/api/src/intelligence";
import { createApp } from "../apps/api/src/app";
import { parseConfig } from "@monolith/config";
const pool = testPool();
const services = createIntelligence(pool, {
  MEMORY_MODE: "fixture",
  NODE_ENV: "test",
});
const captures = new CaptureRepository(pool, {
  processingVersion: services.model!.version,
});
const graph = new GraphRepository(pool, "fixture");
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});
const app = createApp(captures, config, undefined, services);
beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());
async function populate() {
  const originals = [];
  for (const originalText of [
    "We originally planned Monolith as a productivity dashboard.",
    "We changed direction. Monolith should focus on personal memory and continuity instead.",
  ])
    originals.push(
      (
        await captures.create("alice", {
          originalText,
          capturedAt: "2026-11-01T12:00:00.000Z",
          idempotencyKey: crypto.randomUUID(),
        })
      ).capture,
    );
  await services.processing!.runBatch("alice", 4);
  return originals;
}
test("graph returns only persisted edges and validated owner-scoped source evidence", async () => {
  const originals = await populate();
  const result = (await graph.projection("alice"))!;
  expect(result.nodes.length).toBeGreaterThan(0);
  expect(result.edges.length).toBeGreaterThan(0);
  const persisted = (
    await pool.query("SELECT id FROM memory_relationships WHERE owner_id=$1", [
      "alice",
    ])
  ).rows.map((r) => r.id);
  for (const edge of result.edges) {
    expect(persisted).toContain(edge.id);
    for (const id of [edge.fromMemoryId, edge.toMemoryId])
      expect(result.nodes.map((n) => n.id)).toContain(id);
  }
  expect(
    result.nodes.every((n) =>
      originals.some((c) => c.id === n.evidence.captureId),
    ),
  ).toBe(true);
  expect((await graph.projection("bob"))!.nodes).toEqual([]);
  expect(
    await graph.projection("bob", { focus: result.nodes[0].id }),
  ).toBeNull();
  const response = await app.request("/api/graph");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(JSON.stringify(await response.json())).not.toContain("owner_id");
  expect((await app.request("/api/graph?ownerId=bob")).status).toBe(400);
  expect((await app.request("/api/graph?focus=bad")).status).toBe(400);
  expect((await app.request("/api/graph?scope=all")).status).toBe(400);
});
test("reviews, source tampering, correction revisions and deletion remove graph evidence", async () => {
  const originals = await populate();
  const initial = (await graph.projection("alice"))!;
  const node = initial.nodes[0];
  await services.recall.review("alice", node.id, {
    decision: "rejected",
    expectedVersion: 0,
    idempotencyKey: crypto.randomUUID(),
  });
  expect(
    (await graph.projection("alice"))!.nodes.map((n) => n.id),
  ).not.toContain(node.id);
  expect(
    (await graph.projection("alice", { scope: "universe" }))!.nodes.map(
      (n) => n.id,
    ),
  ).not.toContain(node.id);
  const remaining = (await graph.projection("alice"))!.nodes[0];
  await pool.query(
    "UPDATE memories SET source_sha256=$1 WHERE owner_id=$2 AND id=$3",
    ["0".repeat(64), "alice", remaining.id],
  );
  expect(
    (await graph.projection("alice"))!.nodes.map((n) => n.id),
  ).not.toContain(remaining.id);
  expect(
    (await graph.projection("alice", { scope: "universe" }))!.nodes.map(
      (n) => n.id,
    ),
  ).not.toContain(remaining.id);
  // Correcting the capture invalidates even a previously source-valid extraction immediately.
  await pool.query(
    "INSERT INTO corrections(id,owner_id,capture_id,version,text,base_version,idempotency_key) VALUES(gen_random_uuid(),'alice',$1,1,'A new interpretation',0,$2)",
    [originals[0].id, crypto.randomUUID()],
  );
  expect(
    (await graph.projection("alice"))!.nodes.some(
      (n) => n.evidence.captureId === originals[0].id,
    ),
  ).toBe(false);
  await pool.query("DELETE FROM captures WHERE owner_id=$1", ["alice"]);
  const deleted = (await graph.projection("alice"))!;
  expect(deleted.nodes).toEqual([]);
  expect(deleted.edges).toEqual([]);
  expect(deleted.captures).toEqual([]);
});
test("disabled processing exposes bounded originals without invented nodes or edges", async () => {
  const raw = new CaptureRepository(pool);
  for (let i = 0; i < 31; i++)
    await raw.create("alice", {
      originalText: `Original ${i}`,
      capturedAt: "2026-11-01T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    });
  const result = (await new GraphRepository(pool).projection("alice"))!;
  expect(result.mode).toBe("disabled");
  expect(result.captures).toHaveLength(30);
  expect(result.bounds.truncated).toBe(true);
  expect(result.nodes).toEqual([]);
  expect(result.edges).toEqual([]);
  expect(result.clusters[0].id).toBe("captures");
  const universe = (await graph.projection("alice", { scope: "universe" }))!;
  expect(universe.captures).toHaveLength(31);
  expect(universe.bounds.truncated).toBe(false);
  expect(universe.edges).toEqual([]);
  expect(
    (await graph.projection("alice", { cluster: "decision" }))!.captures,
  ).toEqual([]);
});

test("node projection and focused neighborhoods obey their explicit bounds", async () => {
  await populate();
  const original = (await graph.projection("alice"))!.nodes[0];
  // Copy a genuine source-valid interpretation with fresh record identity. Generated
  // search_vector must remain database-generated, just as in real processing.
  const columns = (
    await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='memories' AND is_generated='NEVER' ORDER BY ordinal_position",
    )
  ).rows.map((r) => r.column_name as string);
  const fields = columns.map((column) => '"' + column + '"').join(",");
  const values = columns
    .map((column) =>
      column === "id"
        ? "gen_random_uuid()"
        : column === "candidate_key"
          ? "gen_random_uuid()::text"
          : `m."${column}"`,
    )
    .join(",");
  await pool.query(
    `INSERT INTO memories(${fields}) SELECT ${values} FROM memories m CROSS JOIN generate_series(1,125) WHERE m.id=$1`,
    [original.id],
  );
  const result = (await graph.projection("alice"))!;
  expect(result.nodes).toHaveLength(120);
  expect(result.bounds).toEqual({
    nodeLimit: 120,
    edgeLimit: 200,
    truncated: true,
  });
  const focused = (await graph.projection("alice", { focus: original.id }))!;
  expect(focused.nodes.some((n) => n.id === original.id)).toBe(true);
  expect(focused.nodes.length).toBeLessThanOrEqual(120);
  expect(focused.edges.length).toBeLessThanOrEqual(200);
  const ids = result.nodes.map((n) => n.id);
  await pool.query(
    `INSERT INTO memory_relationships(id,owner_id,from_memory_id,to_memory_id,type,rationale,confidence,status)
    SELECT gen_random_uuid(),'alice',a,b,'related','Persisted test evidence',0.5,'suggested'
    FROM unnest($1::uuid[]) a CROSS JOIN unnest($1::uuid[]) b WHERE a<b LIMIT 250
    ON CONFLICT DO NOTHING`,
    [ids],
  );
  const boundedEdges = (await graph.projection("alice"))!;
  expect(boundedEdges.edges).toHaveLength(200);
  await pool.query(
    "UPDATE memory_relationships SET status='rejected' WHERE owner_id='alice'",
  );
  expect((await graph.projection("alice"))!.edges).toEqual([]);
});

test("effective human rejection is filtered before the bounded projection", async () => {
  await populate();
  const original = (await graph.projection("alice"))!.nodes[0];
  const columns = (
    await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='memories' AND is_generated='NEVER' ORDER BY ordinal_position",
    )
  ).rows.map((r) => r.column_name as string);
  const fields = columns.map((column) => '"' + column + '"').join(",");
  const values = columns
    .map((column) =>
      column === "id"
        ? "('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid"
        : column === "candidate_key"
          ? "gen_random_uuid()::text"
          : `m."${column}"`,
    )
    .join(",");
  await pool.query(
    `INSERT INTO memories(${fields}) SELECT ${values} FROM memories m CROSS JOIN generate_series(1,121) g WHERE m.id=$1`,
    [original.id],
  );
  await pool.query(`INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,review_order)
    SELECT gen_random_uuid(),'alice',id,1,'rejected',gen_random_uuid(),row_number() OVER (ORDER BY id) FROM memories WHERE owner_id='alice' AND id::text LIKE '00000000-%'`);
  const result = (await graph.projection("alice"))!;
  expect(result.nodes.map((n) => n.id)).toContain(original.id);
  expect(result.nodes).toHaveLength(2);
  expect(result.bounds.truncated).toBe(false);
});

test("explicit evidence lists preserve disconnected sources and enforce owner and query bounds", async () => {
  await populate();
  const original = (await graph.projection("alice"))!;
  const ids = original.nodes.map((n) => n.id);
  await pool.query("DELETE FROM memory_relationships WHERE owner_id='alice'");
  const response = await app.request("/api/graph?ids=" + ids.join(","));
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(new Set(result.nodes.map((n: { id: string }) => n.id))).toEqual(
    new Set(ids),
  );
  expect(result.edges).toEqual([]);
  expect(JSON.stringify(result)).not.toContain("owner_id");
  const foreignApp = createApp(
    captures,
    { ...config, DEV_USER_ID: "bob" },
    undefined,
    services,
  );
  expect(
    (await foreignApp.request("/api/graph?ids=" + ids.join(","))).status,
  ).toBe(404);
  expect(
    (
      await app.request(
        "/api/graph?ids=" + [ids[0], crypto.randomUUID()].join(","),
      )
    ).status,
  ).toBe(404);
  for (const value of [
    "",
    "bad",
    ids[0] + "," + ids[0],
    Array.from({ length: 21 }, () => crypto.randomUUID()).join(","),
  ])
    expect((await app.request("/api/graph?ids=" + value)).status).toBe(400);
  expect(
    (await app.request("/api/graph?ids=" + ids.join(",") + "&focus=" + ids[0]))
      .status,
  ).toBe(400);
});

test("the dense grounded graph loads within the projection deadline before analysis", async () => {
  const client = await pool.connect();
  try {
    await client.query(`BEGIN;
      CREATE TEMP TABLE dense_graph_sources ON COMMIT DROP AS
      SELECT n, gen_random_uuid() AS capture_id, gen_random_uuid() AS job_id,
        gen_random_uuid() AS memory_id, 'Riverside utility check ' || n AS quote
      FROM generate_series(1,108) n;
      INSERT INTO users(id) VALUES ('alice');
      INSERT INTO captures(id,owner_id,type,original_text,captured_at,idempotency_key,state)
      SELECT capture_id,'alice','text',quote,'2026-11-01'::timestamptz + make_interval(days => n),capture_id,'ready'
      FROM dense_graph_sources;
      INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,finished_at)
      SELECT job_id,'alice',capture_id,'dense-graph-fixture','completed',now() FROM dense_graph_sources;
      INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,
        model,prompt_version,version,confidence,review_state,memory_type,job_id,is_current)
      SELECT memory_id,'alice',capture_id,'claim',quote,'quotation',0,length(quote),encode(sha256(convert_to(quote,'UTF8')),'hex'),
        'fixture','v1',1,.9,'unreviewed','project',job_id,true FROM dense_graph_sources;
      INSERT INTO note_organization(owner_id,capture_id,note_version,source_revision,job_id,title,tags,collections)
      SELECT 'alice',capture_id,0,0,job_id,quote,'{}','[{"kind":"project","label":"Riverside","id":"project:riverside"}]'
      FROM dense_graph_sources;
      INSERT INTO note_relationships(id,owner_id,capture_low_id,capture_high_id,from_memory_id,to_memory_id,type,rationale,confidence,basis)
      SELECT gen_random_uuid(),'alice',least(a.capture_id,b.capture_id),greatest(a.capture_id,b.capture_id),a.memory_id,b.memory_id,
        'shared_project','Both passages describe Riverside utility work.',.9,repeat('a',64)
      FROM dense_graph_sources a JOIN dense_graph_sources b ON b.n=a.n+1 OR (a.n<=63 AND b.n=a.n+2);
      COMMIT;`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const result = (await graph.projection("alice"))!;
  expect(result.nodes).toHaveLength(108);
  expect(result.edges).toHaveLength(170);
  expect(result.edges.every((edge) => edge.type === "shared_project")).toBe(
    true,
  );
  expect(result.bounds.truncated).toBe(false);
}, 10000);

test("universe includes processed notes and unrepresented owner originals without synthetic links", async () => {
  await populate();
  const raw = new CaptureRepository(pool);
  const note = (
    await raw.create("alice", {
      originalText: "Unprocessed note with Unicode 🛰️",
      capturedAt: "2026-11-01T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture;
  await raw.create("bob", {
    originalText: "Private note",
    capturedAt: "2026-11-01T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const regular = (await graph.projection("alice"))!;
  const universe = (await graph.projection("alice", { scope: "universe" }))!;
  expect(universe.scope).toBe("universe");
  expect(universe.bounds).toEqual({
    nodeLimit: 2500,
    edgeLimit: 20000,
    truncated: false,
  });
  expect(universe.nodes).toEqual(regular.nodes);
  expect(universe.edges).toEqual(regular.edges);
  expect(regular.captures).toEqual([]);
  expect(universe.captures.map((capture) => capture.id)).toEqual([note.id]);
  expect(universe.captures[0].currentText).toBe(note.originalText);
  const foreign = (await graph.projection("bob", { scope: "universe" }))!;
  expect(foreign.nodes).toEqual([]);
  expect(foreign.edges).toEqual([]);
  expect(foreign.captures).toHaveLength(1);
  expect(foreign.captures[0].id).not.toBe(note.id);
});

test("universe projects 500 source notes and all 997 grounded relationships with full note lengths", async () => {
  const client = await pool.connect();
  try {
    await client.query(`BEGIN;
      CREATE TEMP TABLE dense_graph_sources ON COMMIT DROP AS
      SELECT n, gen_random_uuid() AS capture_id, gen_random_uuid() AS job_id,
        gen_random_uuid() AS memory_id, 'Riverside utility check ' || n AS quote
      FROM generate_series(1,500) n;
      INSERT INTO users(id) VALUES ('alice');
      INSERT INTO captures(id,owner_id,type,original_text,captured_at,idempotency_key,state)
      SELECT capture_id,'alice','text',quote || repeat(' Additional context 🛰️.', n % 100),'2026-11-01'::timestamptz + make_interval(days => n),capture_id,'ready'
      FROM dense_graph_sources;
      INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status,finished_at)
      SELECT job_id,'alice',capture_id,'dense-graph-fixture','completed',now() FROM dense_graph_sources;
      INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,
        model,prompt_version,version,confidence,review_state,memory_type,job_id,is_current)
      SELECT memory_id,'alice',capture_id,'claim',quote,'quotation',0,length(quote),encode(sha256(convert_to(quote || repeat(' Additional context 🛰️.', n % 100),'UTF8')),'hex'),
        'fixture','v1',1,.9,'unreviewed','project',job_id,true FROM dense_graph_sources;
      INSERT INTO note_organization(owner_id,capture_id,note_version,source_revision,job_id,title,tags,collections)
      SELECT 'alice',capture_id,0,0,job_id,quote,'{}','[{"kind":"project","label":"Riverside","id":"project:riverside"}]'
      FROM dense_graph_sources;
      INSERT INTO note_relationships(id,owner_id,capture_low_id,capture_high_id,from_memory_id,to_memory_id,type,rationale,confidence,basis)
      SELECT gen_random_uuid(),'alice',least(a.capture_id,b.capture_id),greatest(a.capture_id,b.capture_id),a.memory_id,b.memory_id,
        'shared_project','Both passages describe Riverside utility work.',.9,repeat('a',64)
      FROM dense_graph_sources a JOIN dense_graph_sources b ON b.n=a.n+1 OR b.n=a.n+2;
      COMMIT;`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const result = (await graph.projection("alice", { scope: "universe" }))!;
  expect(result.nodes).toHaveLength(500);
  expect(result.edges).toHaveLength(997);
  expect(result.edges.every((edge) => edge.type === "shared_project")).toBe(
    true,
  );
  expect(result.bounds.truncated).toBe(false);
  // Every seeded pair is valid and eligible. Compare the returned IDs to
  // the actual persisted table independently of the projection view/planner.
  const persisted = (
    await pool.query("SELECT id FROM note_relationships WHERE owner_id='alice'")
  ).rows.map((r) => r.id);
  expect(new Set(result.edges.map((edge) => edge.id))).toEqual(
    new Set(persisted),
  );
  const sizes = new Map(
    (
      await pool.query(
        "SELECT id, char_length(original_text) AS characters FROM captures WHERE owner_id='alice'",
      )
    ).rows.map((r) => [r.id, r.characters]),
  );
  for (const node of result.nodes)
    expect(node.noteCharacters).toBe(sizes.get(node.evidence.captureId));
  expect(
    new Set(result.nodes.map((node) => node.noteCharacters)).size,
  ).toBeGreaterThan(50);
  const response = await app.request("/api/graph?scope=universe");
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.nodes).toHaveLength(500);
  expect(body.edges).toHaveLength(997);
  expect(body.captures).toEqual([]);
}, 30000);

test("universe note length follows the current revision and focused evidence stays owner-scoped", async () => {
  const originals = await populate();
  const id = originals[0]!.id;
  const text =
    "Riverside update. Jo says utility service is now expected in September. Temporary power is still an option.";
  await captures.revise("alice", id, {
    text,
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  await services.processing!.runBatch("alice", 4);
  const universe = (await graph.projection("alice", { scope: "universe" }))!;
  const revised = universe.nodes.filter((n) => n.evidence.captureId === id);
  expect(revised.length).toBeGreaterThan(0);
  expect(
    revised.every(
      (n) =>
        n.evidence.noteVersion === 1 &&
        n.noteCharacters === Array.from(text).length,
    ),
  ).toBe(true);
  const focus = revised[0]!.id;
  const focused = (await graph.projection("alice", {
    scope: "universe",
    focus,
  }))!;
  expect(focused.nodes.some((n) => n.id === focus)).toBe(true);
  expect(
    await graph.projection("bob", { scope: "universe", focus }),
  ).toBeNull();
});
