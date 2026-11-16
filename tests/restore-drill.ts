/**
 * Local restore drill (runbook section 8 rehearsal). It proves, against a throwaway PostgreSQL, what a
 * restored snapshot does and does not remember about deletions, and that the documented manual
 * reconciliation closes the gap. It is not the live drill: no Neon, Cloudflare or provider is touched.
 *
 * Usage:  TEST_DATABASE_URL=postgresql://u:p@127.0.0.1:55441/monolith_test \
 *         RESTORE_DRILL_CONTAINER=<docker container running the same Postgres> npm run test:restore-drill
 *
 * Dump/restore tooling (state which in the receipt): with RESTORE_DRILL_CONTAINER set, `pg_dump -Fc` and
 * `pg_restore` run via `docker exec -i` inside that container (local-socket trust, no password on a
 * command line); otherwise pg_dump/pg_restore must be on PATH. The source database and the scratch database
 * names must both end in `_test`; the script refuses anything else. The scratch database is dropped and
 * recreated on every run (and dropped again at the end) and is never the source.
 *
 * Container mode runs pg_dump/pg_restore inside the container's server, while the scratch database is
 * reached through TEST_DATABASE_URL, so both must refer to the same server.
 */
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { ProcessingRepository } from "../packages/db/src/processing";
import { fixtureModel } from "../packages/memory/src/fixtures";
import { parseConfig } from "../packages/config/src/env";
import { createApp } from "../apps/api/src/app";
import { testDatabaseUrl } from "./db";

const source = new URL(testDatabaseUrl);
const sourceName = decodeURIComponent(source.pathname.slice(1));
const scratchName =
  process.env.RESTORE_DRILL_SCRATCH_DB ?? "monolith_restore_drill_test";
if (
  !/^[a-z0-9_]+_test$/.test(sourceName) ||
  !/^[a-z0-9_]+_test$/.test(scratchName) ||
  scratchName === sourceName
)
  throw new Error(
    "Refusing: source and scratch database names must match [a-z0-9_]+_test and differ.",
  );
const container = process.env.RESTORE_DRILL_CONTAINER;
if (container !== undefined && !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(container))
  throw new Error("Refusing: invalid RESTORE_DRILL_CONTAINER name.");
const user = decodeURIComponent(source.username);
const scratch = new URL(testDatabaseUrl);
scratch.pathname = "/" + scratchName;
const admin = new URL(testDatabaseUrl);
admin.pathname = "/postgres";

function tool(name: string, args: string[], input?: Buffer) {
  const [cmd, argv, env] = container
    ? [
        "docker",
        ["exec", "-i", container, name, "-U", user, ...args],
        undefined,
      ]
    : [
        name,
        [
          "-h",
          source.hostname,
          "-p",
          source.port || "5432",
          "-U",
          user,
          ...args,
        ],
        { ...process.env, PGPASSWORD: decodeURIComponent(source.password) },
      ];
  const r = spawnSync(cmd as string, argv as string[], {
    input,
    env: env as NodeJS.ProcessEnv | undefined,
    maxBuffer: 512 * 1024 * 1024,
  });
  if (r.error || r.status !== 0)
    throw new Error(
      `${name} failed (${r.error?.message ?? "exit " + r.status}): ${String(r.stderr).slice(0, 400)}`,
    );
  return r.stdout;
}

const results: Array<{ check: string; pass: boolean }> = [];
const check = (name: string, pass: boolean) => {
  results.push({ check: name, pass });
  process.stdout.write(`${pass ? "PASS" : "FAIL"} ${name}\n`);
};

const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});
const model = fixtureModel();
const apiFor = (pool: Pool) =>
  createApp(
    new CaptureRepository(pool, { processingVersion: model.version }),
    config,
  );
const post = (app: ReturnType<typeof apiFor>, body: unknown) =>
  app.request("/api/captures", {
    method: "POST",
    headers: { Origin: config.APP_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const submissionDeleted = async (app: ReturnType<typeof apiFor>, key: string) =>
  (await (await app.request("/api/submissions/" + key)).json()).deleted ===
  true;
const exists = async (pool: Pool, id: string) =>
  (await pool.query("SELECT 1 FROM captures WHERE id=$1", [id])).rowCount === 1;
// Derived rows counted separately, so a restore that loses memories or embeddings cannot hide behind jobs
// (jobs exist before any processing happens).
const parts = async (pool: Pool, id: string) =>
  (
    await pool.query(
      "SELECT (SELECT count(*)::int FROM memories WHERE capture_id=$1) memories, (SELECT count(*)::int FROM memory_embeddings e JOIN memories m ON m.id=e.memory_id WHERE m.capture_id=$1) embeddings, (SELECT count(*)::int FROM processing_jobs WHERE capture_id=$1) jobs, (SELECT count(*)::int FROM processing_jobs WHERE capture_id=$1 AND status='completed') completed_jobs",
      [id],
    )
  ).rows[0] as {
    memories: number;
    embeddings: number;
    jobs: number;
    completed_jobs: number;
  };
const hasDerivedContent = async (pool: Pool, id: string) => {
  const p = await parts(pool, id);
  return p.memories > 0 && p.embeddings > 0 && p.completed_jobs > 0;
};
const derived = async (pool: Pool, id: string) => {
  const p = await parts(pool, id);
  return p.memories + p.embeddings + p.jobs;
};

const live = new Pool({ connectionString: testDatabaseUrl });
const adminPool = new Pool({ connectionString: admin.toString() });
let restored: Pool | undefined;
try {
  process.stdout.write(
    `tooling: ${container ? `docker exec into container "${container}" (pg_dump -Fc | pg_restore)` : "pg_dump/pg_restore from PATH"}\n`,
  );
  await migrate(live);
  await live.query("TRUNCATE users CASCADE");
  const liveApi = apiFor(live);
  const liveLife = new LifecycleRepository(live);
  const texts = [
    "We originally planned Monolith as a productivity dashboard.",
    "We changed direction. Monolith should focus on personal memory and continuity instead.",
    "We decided to keep the interface simple and capture-first.",
  ];
  const made = [];
  for (const [i, originalText] of texts.entries()) {
    const key = crypto.randomUUID();
    const res = await post(liveApi, {
      originalText,
      capturedAt: `2026-11-0${i + 1}T12:00:00.000Z`,
      idempotencyKey: key,
    });
    made.push({ id: (await res.json()).capture.id as string, key });
  }
  const [deletedBefore, deletedAfter, kept] = made;
  const processor = new ProcessingRepository(live, model);
  for (let i = 0; i < 4; i++) await processor.runBatch("alice", 2);
  check(
    "synthetic corpus processed (memories, embeddings and a completed job exist for the capture deleted later and the kept one)",
    (await hasDerivedContent(live, deletedAfter.id)) &&
      (await hasDerivedContent(live, kept.id)),
  );
  await liveLife.delete("alice", deletedBefore.id);

  // Snapshot: custom-format dump, held in memory only.
  const snapshot = tool("pg_dump", ["-Fc", "--no-owner", "-d", sourceName]);
  check("snapshot taken after one deletion", snapshot.length > 0);

  // After the snapshot: delete one more capture, and create then delete another that the snapshot never saw.
  await liveLife.delete("alice", deletedAfter.id);
  const lateKey = crypto.randomUUID();
  const lateCapture = (
    await (
      await post(liveApi, {
        originalText: "Created and deleted after the snapshot.",
        capturedAt: "2026-11-09T12:00:00.000Z",
        idempotencyKey: lateKey,
      })
    ).json()
  ).capture.id as string;
  await liveLife.delete("alice", lateCapture);

  // Operator-kept list: tombstone rows copied from the LIVE database before restoring. Content-free.
  const operatorList = (
    await live.query(
      "SELECT owner_id,capture_id,idempotency_key,object_cleanup,deleted_at FROM capture_tombstones WHERE deleted_at > (SELECT max(deleted_at) FROM capture_tombstones WHERE capture_id=$1) ORDER BY deleted_at",
      [deletedBefore.id],
    )
  ).rows;
  check(
    "operator list holds exactly the two post-snapshot deletions",
    operatorList.length === 2,
  );
  const pendingTasks = (
    await live.query(
      "SELECT owner_id,capture_id,object_key FROM object_deletion_tasks WHERE status='pending'",
    )
  ).rows;

  // Restore into a scratch database (never over the source).
  await adminPool.query(`DROP DATABASE IF EXISTS ${scratchName} WITH (FORCE)`);
  await adminPool.query(`CREATE DATABASE ${scratchName}`);
  tool("pg_restore", ["--no-owner", "-d", scratchName], snapshot);
  restored = new Pool({ connectionString: scratch.toString() });
  const restoredApi = apiFor(restored);

  // 1. Tombstones that were in the snapshot still block resubmission (410).
  check(
    "restored tombstone for a pre-snapshot deletion is present",
    await submissionDeleted(restoredApi, deletedBefore.key),
  );
  const replay = await post(restoredApi, {
    originalText: texts[0],
    capturedAt: "2026-11-01T12:00:00.000Z",
    idempotencyKey: deletedBefore.key,
  });
  check(
    "resubmitting a pre-snapshot deleted key is rejected with 410",
    replay.status === 410,
  );

  // 2. Known gap: a deletion made after the snapshot is not remembered by the restored copy.
  check(
    "KNOWN GAP: capture deleted after the snapshot reappears with its derived data",
    (await exists(restored, deletedAfter.id)) &&
      (await hasDerivedContent(restored, deletedAfter.id)) &&
      !(await submissionDeleted(restoredApi, deletedAfter.key)),
  );
  check(
    "KNOWN GAP: the restored copy has no tombstone for a capture created and deleted after the snapshot, so a stale retry of that key would be accepted",
    !(await submissionDeleted(restoredApi, lateKey)),
  );

  // A stale offline retry written to the restored copy BEFORE reconciliation gets a NEW capture id with the
  // same idempotency key, so an id-only delete would miss it. Reconciliation must run before any write.
  const staleWrite = await post(restoredApi, {
    originalText: "Stale offline retry",
    capturedAt: "2026-11-09T12:00:00.000Z",
    idempotencyKey: lateKey,
  });
  const staleId = (await staleWrite.json()).capture?.id as string | undefined;
  check(
    "KNOWN GAP: a stale retry written before reconciliation creates a new capture id under the deleted key",
    staleWrite.status === 201 && !!staleId && staleId !== lateCapture,
  );

  // 3. Manual reconciliation from the operator-kept list, through the application delete path:
  // delete every capture matching capture_id OR (owner_id, idempotency_key), then restore the tombstone.
  const restoredLife = new LifecycleRepository(restored);
  for (const row of operatorList) {
    await restored.query(
      "INSERT INTO users(id) VALUES($1) ON CONFLICT DO NOTHING",
      [row.owner_id],
    );
    const ids = (
      await restored.query(
        "SELECT id FROM captures WHERE owner_id=$1 AND (id=$2 OR idempotency_key=$3)",
        [row.owner_id, row.capture_id, row.idempotency_key],
      )
    ).rows;
    for (const { id } of ids) await restoredLife.delete(row.owner_id, id);
    // Tombstone carries the original capture id and deleted_at, not the reconcile time.
    await restored.query(
      "UPDATE capture_tombstones SET capture_id=$2 WHERE owner_id=$1 AND idempotency_key=$3 AND capture_id<>$2 AND NOT EXISTS(SELECT 1 FROM capture_tombstones WHERE owner_id=$1 AND capture_id=$2)",
      [row.owner_id, row.capture_id, row.idempotency_key],
    );
    await restored.query(
      "INSERT INTO capture_tombstones(owner_id,capture_id,idempotency_key,object_cleanup,deleted_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
      [
        row.owner_id,
        row.capture_id,
        row.idempotency_key,
        row.object_cleanup,
        row.deleted_at,
      ],
    );
    await restored.query(
      "UPDATE capture_tombstones SET deleted_at=$3 WHERE owner_id=$1 AND capture_id=$2",
      [row.owner_id, row.capture_id, row.deleted_at],
    );
  }
  for (const task of pendingTasks)
    await restored.query(
      "INSERT INTO object_deletion_tasks(id,owner_id,capture_id,object_key) VALUES(gen_random_uuid(),$1,$2,$3) ON CONFLICT DO NOTHING",
      [task.owner_id, task.capture_id, task.object_key],
    );
  check(
    "after reconciliation both post-snapshot deletions are gone from the restored copy",
    !(await exists(restored, deletedAfter.id)) &&
      !(await exists(restored, lateCapture)),
  );
  check(
    "after reconciliation no capture matches the kept list by (owner_id, idempotency_key), including the stale retry",
    (
      await restored.query(
        "SELECT 1 FROM captures c JOIN unnest($1::text[],$2::uuid[]) k(o,key) ON c.owner_id=k.o AND c.idempotency_key=k.key",
        [
          operatorList.map((r) => r.owner_id),
          operatorList.map((r) => r.idempotency_key),
        ],
      )
    ).rowCount === 0 && !(await exists(restored, staleId!)),
  );
  check(
    "after reconciliation tombstones keep their original deleted_at",
    (
      await restored.query(
        "SELECT deleted_at FROM capture_tombstones WHERE capture_id=$1",
        [operatorList[0].capture_id],
      )
    ).rows[0].deleted_at.getTime() === operatorList[0].deleted_at.getTime(),
  );
  check(
    "after reconciliation no memories, embeddings or jobs remain for the re-deleted capture",
    (await derived(restored, deletedAfter.id)) === 0,
  );
  check(
    "after reconciliation every tombstone from the operator list is present and blocks its key",
    (await submissionDeleted(restoredApi, deletedAfter.key)) &&
      (await submissionDeleted(restoredApi, lateKey)),
  );
  const stale = await post(restoredApi, {
    originalText: "Stale offline retry",
    capturedAt: "2026-11-09T12:00:00.000Z",
    idempotencyKey: lateKey,
  });
  const staleAfter = await post(restoredApi, {
    originalText: texts[1],
    capturedAt: "2026-11-02T12:00:00.000Z",
    idempotencyKey: deletedAfter.key,
  });
  check(
    "after reconciliation a stale retry of either deleted key is rejected with 410",
    stale.status === 410 && staleAfter.status === 410,
  );
  check(
    "retained capture is untouched by reconciliation",
    (await exists(restored, kept.id)) &&
      (await hasDerivedContent(restored, kept.id)),
  );
} finally {
  await restored?.end();
  await adminPool
    .query(`DROP DATABASE IF EXISTS ${scratchName} WITH (FORCE)`)
    .catch(() => undefined);
  await adminPool.end();
  await live.end();
}
const failed = results.filter((r) => !r.pass);
process.stdout.write(
  `\n${results.length - failed.length}/${results.length} checks passed\n`,
);
if (failed.length) process.exitCode = 1;
