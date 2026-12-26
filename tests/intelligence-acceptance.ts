/** Real HTTP/Hono + PostgreSQL + processing proof. No UI routes are mocked. */
import assert from "node:assert/strict";
import { serve } from "@hono/node-server";
import { once } from "node:events";
import { exec, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
import { testPool } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
const execFile = promisify(execFileCallback),
  pool = testPool();
pool.on("error", () =>
  console.warn("Acceptance pool reconnecting after database restart."),
);
/** RESTART_DB_COMMAND replaces the Docker restart when the test database runs elsewhere. */
async function restartDatabase() {
  const command = process.env.RESTART_DB_COMMAND;
  if (command) return void (await promisify(exec)(command));
  await execFile("docker", ["compose", "restart", "db"]);
  await execFile("docker", ["compose", "up", "-d", "--wait", "db"]);
}
const services = createIntelligence(pool, {
  MEMORY_MODE: "fixture",
  NODE_ENV: "test",
});
const owner = "acceptance-" + crypto.randomUUID(),
  foreign = "foreign-" + crypto.randomUUID(),
  origin = "http://localhost:5173";
const servers: Array<ReturnType<typeof serve>> = [];
async function server(id: string) {
  const config = parseConfig({
    NODE_ENV: "development",
    AUTH_MODE: "development",
    DEV_USER_ID: id,
    APP_ORIGIN: origin,
    DATABASE_URL: "postgresql://unused/db",
  });
  const app = createApp(
    new CaptureRepository(pool, { processingVersion: services.model!.version }),
    config,
    undefined,
    services,
  );
  const runtime = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  servers.push(runtime);
  await once(runtime, "listening");
  const address = runtime.address();
  assert(address && typeof address === "object");
  return "http://127.0.0.1:" + address.port;
}
async function request(
  base: string,
  path: string,
  method = "GET",
  body?: unknown,
) {
  return fetch(base + path, {
    method,
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const original = [
  "We originally planned Monolith as a productivity dashboard.",
  "We changed direction. Monolith should focus on personal memory and continuity instead.",
  "We decided to keep the interface simple and capture-first.",
];
try {
  await migrate(pool);
  const alice = await server(owner),
    bob = await server(foreign);
  const captures: Array<{ id: string; input: Record<string, unknown> }> = [];
  for (let i = 0; i < original.length; i++) {
    const input = {
      originalText: original[i],
      capturedAt: `2026-11-0${i + 1}T12:00:00.000Z`,
      idempotencyKey: crypto.randomUUID(),
    };
    const response = await request(alice, "/api/captures", "POST", input);
    assert.equal(response.status, 201);
    captures.push({ id: (await response.json()).capture.id, input });
  }
  for (let tick = 0; tick < 4; tick++)
    await services.processing!.runBatch(owner, 2);
  // Direction and interface are separate decisions. A direction-only question
  // must not require the interface source merely because both mention Monolith.
  const directionResponse = await request(alice, "/api/recall", "POST", {
    question: "What did we decide Monolith should become, and why?",
  });
  assert.equal(directionResponse.status, 200);
  const direction = await directionResponse.json();
  assert.deepEqual(
    new Set(direction.evidence.map((e: { captureId: string }) => e.captureId)),
    new Set(captures.slice(0, 2).map((c) => c.id)),
  );
  // The interface decision is recalled on its own question. Since the 2026-11-17
  // grounding rules, one compound question spanning both decisions can abstain
  // (PRD 9 permits "insufficient evidence"); that limitation is recorded in
  // docs/MONOLITH_PRIVATE_PILOT_READINESS.md rather than asserted either way here.
  const interfaceResponse = await request(alice, "/api/recall", "POST", {
    question: "What interface did we decide to keep?",
  });
  assert.equal(interfaceResponse.status, 200);
  const interfaceAnswer = await interfaceResponse.json();
  assert.deepEqual(
    interfaceAnswer.evidence.map((e: { captureId: string }) => e.captureId),
    [captures[2].id],
  );
  assert.match(interfaceAnswer.answer, /capture-first/);
  // The direction question is the probe for deletion, isolation and restart below:
  // before deletion it must cite the source that is about to be deleted.
  const question = "What did we decide Monolith should become, and why?";
  const before = direction;
  assert.match(before.answer, /personal memory and continuity/);
  assert.match(
    before.answer,
    /rationale|reason|not recorded|missing|do not state why/i,
  );
  assert.equal(
    before.evidence.find(
      (e: { captureId: string }) => e.captureId === captures[0].id,
    ).temporalState,
    "historical",
  );
  const ids = (
    await pool.query(
      "SELECT id FROM memories WHERE owner_id=$1 AND capture_id=$2",
      [owner, captures[1].id],
    )
  ).rows.map((r) => r.id);
  const queued = await request(
    alice,
    "/api/captures/" + captures[1].id + "/reprocess",
    "POST",
    { idempotencyKey: crypto.randomUUID() },
  );
  assert.equal(queued.status, 202);
  const deletion = await request(
    alice,
    "/api/captures/" + captures[1].id,
    "DELETE",
  );
  assert.equal(deletion.status, 200);
  await services.processing!.runBatch(owner, 2);
  const after = await (
    await request(alice, "/api/recall", "POST", { question })
  ).json();
  assert(
    !after.evidence.some(
      (e: { captureId: string }) => e.captureId === captures[1].id,
    ),
  );
  assert(!JSON.stringify(after).includes("personal memory and continuity"));
  assert.equal(
    (
      await request(
        alice,
        "/api/captures/" + captures[1].id + "/reprocess",
        "POST",
        { idempotencyKey: crypto.randomUUID() },
      )
    ).status,
    404,
  );
  assert.equal(
    (await request(alice, "/api/captures", "POST", captures[1].input)).status,
    410,
  );
  const remnants = (
    await pool.query(
      `SELECT
  (SELECT count(*) FROM memories WHERE owner_id=$1 AND capture_id=$2)::int memories,
  (SELECT count(*) FROM processing_jobs WHERE owner_id=$1 AND capture_id=$2)::int jobs,
  (SELECT count(*) FROM memory_embeddings WHERE owner_id=$1 AND memory_id=ANY($3::uuid[]))::int embeddings,
  (SELECT count(*) FROM memory_relationships WHERE owner_id=$1 AND (from_memory_id=ANY($3::uuid[]) OR to_memory_id=ANY($3::uuid[])))::int relationships`,
      [owner, captures[1].id, ids],
    )
  ).rows[0];
  assert.deepEqual(remnants, {
    memories: 0,
    jobs: 0,
    embeddings: 0,
    relationships: 0,
  });
  const isolated = await (
    await request(bob, "/api/recall", "POST", { question })
  ).json();
  assert.equal(isolated.evidence.length, 0);
  assert.equal(
    (await request(bob, "/api/captures/" + captures[0].id + "/intelligence"))
      .status,
    404,
  );
  await restartDatabase();
  const restarted = await (
    await request(alice, "/api/recall", "POST", { question })
  ).json();
  assert.deepEqual(
    restarted.evidence.map((e: { id: string }) => e.id).sort(),
    after.evidence.map((e: { id: string }) => e.id).sort(),
  );
  assert(!JSON.stringify(restarted).includes("personal memory and continuity"));
  const exported = await (await request(alice, "/api/export")).json();
  assert.equal(exported.complete, true);
  assert(
    !exported.memories.some(
      (m: { capture_id: string }) => m.capture_id === captures[1].id,
    ),
  );
  const report = {
    mode: "deterministic-fixture; live provider unverified",
    transport: "real HTTP Hono APIs",
    database: "persisted PostgreSQL + pgvector",
    directionOnly: { answer: direction.answer, evidence: direction.evidence },
    before: { question, answer: before.answer, evidence: before.evidence },
    afterDeletion: {
      answer: after.answer,
      evidence: after.evidence,
      activeRemnants: remnants,
    },
    ownerIsolation: {
      foreignEvidenceCount: isolated.evidence.length,
      foreignSourceStatus: 404,
    },
    restart: {
      survivingEvidenceIds: restarted.evidence.map((e: { id: string }) => e.id),
      consistent: true,
    },
    export: { complete: true, deletedSourceExcluded: true },
    passed: true,
  };
  await writeFile(
    "tests/evidence/intelligence/acceptance.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    "PASS: real HTTP capture → durable processing → hybrid recall with exact sources; deletion/reprocessing/isolation/export; PostgreSQL restart retains surviving evidence.",
  );
} finally {
  for (const runtime of servers)
    await new Promise<void>((resolve, reject) =>
      runtime.close((error) => (error ? reject(error) : resolve())),
    );
  await pool.query("DELETE FROM users WHERE id=ANY($1::text[])", [
    [owner, foreign],
  ]);
  await pool.end();
}
