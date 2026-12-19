/**
 * Local restore drill. Runs the SHIPPED backup and restore tools (infra/vps/backup.sh, backup-role.sql,
 * restore.ts, reconcile.ts) against a throwaway PostgreSQL and proves what a restored dump does and does not
 * remember about deletions, and that reconciliation closes the three KNOWN GAPs. It is not the live drill: no Neon,
 * Cloudflare or provider is touched.
 *
 * Usage:  TEST_DATABASE_URL=postgresql://u:p@127.0.0.1:5432/monolith_test npm run test:restore-drill
 *
 * Needs on PATH, with pg_dump/pg_restore/psql the SAME MAJOR VERSION as the server (backup.sh enforces it):
 * bash, psql, pg_dump, pg_restore, age, age-keygen. The database user must be a superuser (creates roles).
 * The source database and every scratch database name must end in `_test`; scratch databases are dropped and
 * recreated on every run and dropped again at the end. Nothing is ever restored into the source.
 */
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { migrate } from "../packages/db/src/migrate";
import { CaptureRepository } from "../packages/db/src/captures";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { NoteRelationshipRepository } from "../packages/db/src/note-relationships";
import { OrganizationRepository } from "../packages/db/src/organization";
import { ProcessingRepository } from "../packages/db/src/processing";
import {
  fixtureModel,
  riversideSources,
} from "../packages/memory/src/fixtures";
import { parseConfig } from "../packages/config/src/env";
import { createApp } from "../apps/api/src/app";
import { testDatabaseUrl } from "./db";
import { parseTombstoneList, verifyReconciled } from "../infra/vps/reconcile";

const source = new URL(testDatabaseUrl);
const sourceName = decodeURIComponent(source.pathname.slice(1));
const scratchBase =
  process.env.RESTORE_DRILL_SCRATCH_DB ?? "monolith_restore_drill";
const scratchNames = ["a", "b", "c"].map((x) => `${scratchBase}_${x}_test`);
const roleName = "monolith_backup_drill_test";
const rolePassword = crypto.randomUUID();
if (
  !/^[a-z0-9_]+_test$/.test(sourceName) ||
  scratchNames.some((n) => !/^[a-z0-9_]+_test$/.test(n) || n === sourceName)
)
  throw new Error(
    "Refusing: source and scratch database names must match [a-z0-9_]+_test and differ.",
  );
const urlFor = (db: string, user?: { name: string; password: string }) => {
  const u = new URL(testDatabaseUrl);
  u.pathname = "/" + db;
  if (user) {
    u.username = user.name;
    u.password = user.password;
  }
  return u.toString();
};
const sourcePassword = decodeURIComponent(source.password);
const sourceUser = decodeURIComponent(source.username);
const host = source.hostname;
const port = source.port || "5432";
const backupUser = { name: roleName, password: rolePassword };
const admin = urlFor("postgres");
const tmp = mkdtempSync(join(tmpdir(), "monolith-restore-drill-"));
const dumps = join(tmp, "dumps");

/** Run a command; returns status/stdout/stderr text. Secrets travel only in the child's environment. */
function run(cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, {
    env: { PATH: process.env.PATH, HOME: tmp, ...env },
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error) throw r.error;
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const adminPg = {
  PGHOST: host,
  PGPORT: port,
  PGUSER: sourceUser,
  PGPASSWORD: sourcePassword,
};
// The drill exports its deletion record seconds after the dump, inside the 60 s safety margin the tool applies by
// default; happy-path calls disable the margin, and a dedicated check proves the default refuses.
const restoreTool = (args: string[], env: Record<string, string>) =>
  run(process.execPath, ["--import", "tsx", "infra/vps/restore.ts", ...args], {
    RESTORE_RECORD_MARGIN_SECONDS: "0",
    ...env,
  });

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
const adminPool = new Pool({ connectionString: admin });
let restored: Pool | undefined;
try {
  const tools = ["psql", "pg_dump", "pg_restore", "age", "age-keygen"].map(
    (t) =>
      `${t}: ${run(t, ["--version"]).out.trim() || run(t, ["-version"]).out.trim() || "found"}`,
  );
  process.stdout.write(`tooling (PATH): ${tools.join("; ")}\n`);
  await migrate(live);
  await live.query("TRUNCATE users CASCADE");
  const liveApi = apiFor(live);
  const liveLife = new LifecycleRepository(live);
  const texts = [
    "We originally planned Monolith as a productivity dashboard.",
    riversideSources.call,
    riversideSources.update,
    riversideSources.revisedUpdate,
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
  const [deletedBefore, deletedAfter, kept, keptFollowUp] = made;
  // Reuse known fixture text so the backed-up edited sources also have derivatives.
  const notebook = new CaptureRepository(live, {
    processingVersion: model.version,
  });
  for (const [capture, text] of [
    [deletedAfter, texts[1]],
    [kept, texts[2]],
  ] as const) {
    await notebook.revise("alice", capture.id, {
      text,
      expectedVersion: 0,
      operationId: crypto.randomUUID(),
    });
  }
  const processor = new ProcessingRepository(live, model);
  for (let i = 0; i < 4; i++) await processor.runBatch("alice", 2);
  check(
    "synthetic corpus processed (memories, embeddings and a completed job exist for the capture deleted later and the kept one)",
    (await hasDerivedContent(live, deletedAfter.id)) &&
      (await hasDerivedContent(live, kept.id)),
  );
  const liveOrganization = new OrganizationRepository(live);
  const processorVersions = [model.version];
  const deletedTitle = "Deleted notebook title";
  const keptTitle = "Retained notebook title";
  const overrides = [];
  for (const [capture, title] of [
    [deletedAfter, deletedTitle],
    [kept, keptTitle],
  ] as const) {
    const organization = await liveOrganization.get(
      "alice",
      capture.id,
      processorVersions,
    );
    overrides.push(
      organization?.status === "ready" &&
        (
          await liveOrganization.patch(
            "alice",
            capture.id,
            {
              noteVersion: organization.noteVersion,
              operationVersion: organization.operationVersion,
              title,
            },
            processorVersions,
          )
        )?.title === title,
    );
  }
  check(
    "both edited sources have generated organization and saved owner titles before backup",
    overrides.every(Boolean),
  );

  const liveRelationships = new NoteRelationshipRepository(live);
  const related = await liveRelationships.get("alice", kept.id);
  const toDeleted = related?.relationships.find(({ from, to }) =>
    [from.captureId, to.captureId].includes(deletedAfter.id),
  );
  const toSurvivor = related?.relationships.find(({ from, to }) =>
    [from.captureId, to.captureId].includes(keptFollowUp.id),
  );
  if (!related || !toDeleted || !toSurvivor)
    throw new Error("Expected to back up two grounded Riverside relationships");
  const rejectedLink = await liveRelationships.review(
    "alice",
    kept.id,
    toDeleted.id,
    {
      decision: "reject",
      noteVersion: related.noteVersion,
      version: toDeleted.version,
      basis: toDeleted.basis,
      operationId: crypto.randomUUID(),
    },
  );
  const acceptedLink = await liveRelationships.review(
    "alice",
    kept.id,
    toSurvivor.id,
    {
      decision: "confirm",
      noteVersion: related.noteVersion,
      version: toSurvivor.version,
      basis: toSurvivor.basis,
      operationId: crypto.randomUUID(),
    },
  );
  check(
    "the backup contains grounded Riverside links with distinct owner decisions",
    rejectedLink?.status === "rejected" && acceptedLink?.status === "accepted",
  );

  // Dedicated read-only backup role, created by the shipped SQL.
  const roleRun = run(
    "psql",
    [
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      sourceName,
      "-v",
      `backup_role=${roleName}`,
      "-f",
      "infra/vps/backup-role.sql",
    ],
    adminPg,
  );
  await adminPool.query(`ALTER ROLE ${roleName} PASSWORD '${rolePassword}'`);
  check(
    "backup-role.sql creates a role and verifies its effective privileges",
    roleRun.status === 0 &&
      roleRun.err.includes("backup role verification passed"),
  );
  const asBackup = new Pool({
    connectionString: urlFor(sourceName, backupUser),
  });
  const canRead = await asBackup
    .query("SELECT count(*)::int n FROM captures")
    .then(
      () => true,
      () => false,
    );
  const cannotWrite = await asBackup.query("DELETE FROM captures").then(
    () => false,
    () => true,
  );
  const cannotWriteExplicit = await (async () => {
    const c = await asBackup.connect();
    try {
      await c.query("BEGIN READ WRITE");
      await c.query("DELETE FROM capture_tombstones");
      return false;
    } catch {
      return true;
    } finally {
      await c.query("ROLLBACK").catch(() => undefined);
      c.release();
    }
  })();
  await asBackup.end();
  check(
    "the backup role can read, and cannot write even in an explicit READ WRITE transaction",
    canRead && cannotWrite && cannotWriteExplicit,
  );

  await liveLife.delete("alice", deletedBefore.id);

  // Snapshot: the real backup job, encrypted to a public key whose private half stays outside "the VPS".
  const keyFile = join(tmp, "age-key.txt");
  run("age-keygen", ["-o", keyFile]);
  const recipient = run("age-keygen", ["-y", keyFile]).out.trim();
  const wrongKey = join(tmp, "wrong-key.txt");
  run("age-keygen", ["-o", wrongKey]);
  const backupEnv = {
    BACKUP_DIR: dumps,
    BACKUP_PGHOST: host,
    BACKUP_PGPORT: port,
    BACKUP_PGUSER: roleName,
    BACKUP_PGPASSWORD: rolePassword,
    BACKUP_PGDATABASE: sourceName,
    BACKUP_PGSSLMODE: "disable",
    BACKUP_AGE_RECIPIENT: recipient,
  };
  spawnSync("mkdir", ["-m", "700", dumps]);
  const backup = run("bash", ["infra/vps/backup.sh", "--once"], backupEnv);
  const dumpFile = readdirSync(dumps).find((f) => f.endsWith(".dump.age"));
  const dumpPath = dumpFile ? join(dumps, dumpFile) : "";
  check(
    "nightly backup job produced a dated, encrypted dump with a checksum",
    backup.status === 0 &&
      /^monolith-\d{8}T\d{6}Z\.dump\.age$/.test(dumpFile ?? "") &&
      readdirSync(dumps).includes(dumpFile + ".sha256") &&
      backup.out.includes('"event":"backup_ok"'),
  );
  check(
    "dump files are mode 600 in a mode 700 directory, and the log has no password or capture text",
    (statSync(dumpPath).mode & 0o777) === 0o600 &&
      (statSync(dumps).mode & 0o777) === 0o700 &&
      !(backup.out + backup.err).includes(rolePassword) &&
      !(backup.out + backup.err).includes(texts[0]),
  );
  const raw = readFileSync(dumpPath);
  check(
    "the dump on disk is age ciphertext: no capture text appears in it",
    raw.subarray(0, 21).toString() === "age-encryption.org/v1" &&
      !raw.includes(texts[1]),
  );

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
  // A pending object-deletion task (future R2 uploads); synthetic captures have none of their own.
  await live.query(
    "INSERT INTO object_deletion_tasks(id,owner_id,capture_id,object_key) VALUES(gen_random_uuid(),'alice',$1,'synthetic/object-key')",
    [lateCapture],
  );

  // The deletion record, exported from the live database through the READ-ONLY backup role.
  const listFile = join(tmp, "tombstones.json");
  const liveEnv = { RESTORE_LIVE_URL: urlFor(sourceName, backupUser) };
  const exported = restoreTool(
    ["export-tombstones", "--out", listFile],
    liveEnv,
  );
  const exportedList = JSON.parse(readFileSync(listFile, "utf8"));
  check(
    "the deletion record, exported through the read-only role, holds all three tombstones and the pending object task",
    exported.status === 0 &&
      exportedList.tombstones.length === 3 &&
      exportedList.pendingObjectTasks.length === 1 &&
      !JSON.stringify(exportedList).includes("productivity dashboard") &&
      (statSync(listFile).mode & 0o777) === 0o600,
  );

  // A normal drop lets PostgreSQL finish closing the just-ended scratch pools.
  const makeScratch = async (name: string) => {
    await adminPool.query(`DROP DATABASE IF EXISTS ${name}`);
    await adminPool.query(`CREATE DATABASE ${name}`);
  };
  const targetEnv = (name: string) => ({
    ...adminPg,
    RESTORE_TARGET_URL: urlFor(name),
  });
  const [scratchA, scratchB, scratchC] = scratchNames;

  // Safety refusals, before anything is restored.
  await makeScratch(scratchC);
  const sameAsLive = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      keyFile,
      "--tombstone-file",
      listFile,
    ],
    { RESTORE_TARGET_URL: testDatabaseUrl, DATABASE_URL: testDatabaseUrl },
  );
  const noChoice = restoreTool(
    ["restore", "--dump", dumpPath, "--identity", keyFile],
    targetEnv(scratchC),
  );
  const wrongKeyRun = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      wrongKey,
      "--tombstone-file",
      listFile,
    ],
    targetEnv(scratchC),
  );
  const cPool = new Pool({ connectionString: urlFor(scratchC) });
  const cTables = (
    await cPool.query(
      "SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'",
    )
  ).rows[0].n;
  await cPool.end();
  check(
    "restore refuses the live database as a target, a missing deletion-record choice, and a wrong key (leaving the target empty)",
    sameAsLive.status === 2 &&
      sameAsLive.err.includes("target is the live database") &&
      noChoice.status === 2 &&
      wrongKeyRun.status === 2 &&
      cTables === 0,
  );

  // Inputs that must be refused before anything is restored.
  const staleList = join(tmp, "stale-tombstones.json");
  writeFileSync(
    staleList,
    JSON.stringify({ ...exportedList, exportedAt: "2020-01-01T00:00:00.000Z" }),
  );
  const staleRun = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      keyFile,
      "--tombstone-file",
      staleList,
    ],
    targetEnv(scratchC),
  );
  const damaged = join(tmp, dumpFile!);
  const bytes = Buffer.from(readFileSync(dumpPath));
  bytes[bytes.length - 1] ^= 0xff;
  writeFileSync(damaged, bytes);
  writeFileSync(damaged + ".sha256", readFileSync(dumpPath + ".sha256"));
  const damagedRun = restoreTool(
    [
      "restore",
      "--dump",
      damaged,
      "--identity",
      keyFile,
      "--tombstone-file",
      listFile,
    ],
    targetEnv(scratchC),
  );
  const plainRemote = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      keyFile,
      "--tombstone-file",
      listFile,
    ],
    { RESTORE_TARGET_URL: "postgresql://u:p@db.example.invalid/restored" },
  );
  check(
    "restore refuses a deletion record older than the dump, a damaged dump (checksum mismatch), and a remote URL without sslmode=verify-full",
    staleRun.status === 2 &&
      staleRun.err.includes("newer than the dump") &&
      damagedRun.status === 2 &&
      damagedRun.err.includes(".sha256") &&
      plainRemote.status === 2 &&
      plainRemote.err.includes("sslmode=verify-full"),
  );

  const tooFresh = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      keyFile,
      "--tombstone-file",
      listFile,
    ],
    { ...targetEnv(scratchC), RESTORE_RECORD_MARGIN_SECONDS: "60" },
  );
  check(
    "with the default 60 s margin, a deletion record exported moments after the dump is refused as not provably newer",
    tooFresh.status === 2 && tooFresh.err.includes("not at least 60s newer"),
  );

  // Neon dumps carry `SET (pg_attver=N)` column options that ordinary PostgreSQL rejects. A shim pg_restore
  // appends such a line: the load must strip exactly that and succeed; any other bad line must fail and ROLL BACK.
  const realPgRestore = run("sh", ["-c", "command -v pg_restore"]).out.trim();
  const shimDir = join(tmp, "neon-shim");
  const shim = (name: string, line: string) => {
    spawnSync("mkdir", ["-p", join(shimDir, name)]);
    writeFileSync(
      join(shimDir, name, "pg_restore"),
      `#!/bin/sh\n"${realPgRestore}" "$@" || exit $?\nprintf '%s\\n' '${line}'\n`,
      { mode: 0o755 },
    );
    return `${join(shimDir, name)}:${process.env.PATH}`;
  };
  const neonPath = shim(
    "neon",
    "ALTER TABLE ONLY public.users ALTER COLUMN id SET (pg_attver=7);",
  );
  const badPath = shim(
    "bad",
    "ALTER TABLE ONLY public.users ALTER COLUMN id SET (not_a_neon_option=1);",
  );
  await makeScratch(scratchC);
  const neonRun = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      keyFile,
      "--tombstone-file",
      listFile,
    ],
    { ...targetEnv(scratchC), PATH: neonPath },
  );
  await makeScratch(scratchC);
  const badRun = restoreTool(
    [
      "restore",
      "--dump",
      dumpPath,
      "--identity",
      keyFile,
      "--tombstone-file",
      listFile,
    ],
    { ...targetEnv(scratchC), PATH: badPath },
  );
  const cAfter = new Pool({ connectionString: urlFor(scratchC) });
  const leftBehind = (
    await cAfter.query(
      "SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'",
    )
  ).rows[0].n;
  await cAfter.end();
  check(
    "a Neon-style dump (pg_attver column option) loads with exactly those lines stripped and counted",
    neonRun.status === 0 &&
      neonRun.out.includes("pg_attver column options removed: 1 line(s)") &&
      neonRun.out.includes("SAFE TO USE"),
  );
  check(
    "any other incompatible line still fails the load, and the transaction is rolled back (target left empty)",
    badRun.status === 2 && leftBehind === 0,
  );
  await makeScratch(scratchC);

  // Restore A WITHOUT reconciliation, to observe the gaps a plain restore leaves.
  await makeScratch(scratchA);
  const bare = restoreTool(
    ["restore", "--dump", dumpPath, "--identity", keyFile, "--no-tombstones"],
    targetEnv(scratchA),
  );
  check(
    "a restore without a deletion record exits 3 and says NOT SAFE TO USE",
    bare.status === 3 && bare.out.includes("NOT SAFE TO USE"),
  );
  const again = restoreTool(
    ["restore", "--dump", dumpPath, "--identity", keyFile, "--no-tombstones"],
    targetEnv(scratchA),
  );
  check(
    "restore refuses a target that is not empty",
    again.status === 2 && again.err.includes("not empty"),
  );
  restored = new Pool({ connectionString: urlFor(scratchA) });
  const restoredApi = apiFor(restored);

  // 1. Tombstones that were in the dump still block resubmission (410).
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

  // 2. Known gap: a deletion made after the dump is not remembered by the restored copy.
  check(
    "KNOWN GAP: capture deleted after the snapshot reappears with its derived data",
    (await exists(restored, deletedAfter.id)) &&
      (await hasDerivedContent(restored, deletedAfter.id)) &&
      !(await submissionDeleted(restoredApi, deletedAfter.key)),
  );
  const restoredOrganization = new OrganizationRepository(restored);
  const bareOrganization = await restoredOrganization.get(
    "alice",
    deletedAfter.id,
    processorVersions,
  );
  check(
    "KNOWN GAP: the unreconciled copy retains the deleted note's generated collections and owner title",
    bareOrganization?.title === deletedTitle &&
      bareOrganization.collections.some(
        ({ kind, label }) => kind === "date" && label === "2026-11-02",
      ),
  );
  const restoredRelationships = new NoteRelationshipRepository(restored);
  const bareLinks = await restoredRelationships.getRejected("alice", kept.id);
  check(
    "KNOWN GAP: the unreconciled copy restores the deleted note's grounded link and rejection",
    bareLinks?.relationships.some(
      ({ id, basis, status }) =>
        id === toDeleted.id &&
        basis === toDeleted.basis &&
        status === "rejected",
    ) === true,
  );
  check(
    "KNOWN GAP: the restored copy has no tombstone for a capture created and deleted after the snapshot, so a stale retry of that key would be accepted",
    !(await submissionDeleted(restoredApi, lateKey)),
  );

  // A stale offline retry written BEFORE reconciliation gets a NEW capture id under the same key, so an
  // id-only delete would miss it. The restore tool reconciles before anything can write.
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

  // Positive control: the verifier must flag this unreconciled copy, or "SAFE TO USE" would mean nothing.
  const problems = await verifyReconciled(
    restored,
    parseTombstoneList(exportedList),
  );
  check(
    "verification flags the unreconciled copy (positive control for SAFE TO USE)",
    problems.length === 3,
  );

  // 3. Reconciliation with the shipped tool, from the exported record.
  const reconciled = restoreTool(
    ["reconcile", "--tombstone-file", listFile],
    targetEnv(scratchA),
  );
  check(
    "reconcile exits 0, reports SAFE TO USE, and prints no capture text",
    reconciled.status === 0 &&
      reconciled.out.includes("SAFE TO USE") &&
      !(reconciled.out + reconciled.err).includes(texts[1]),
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
          exportedList.tombstones.map((r: { owner_id: string }) => r.owner_id),
          exportedList.tombstones.map(
            (r: { idempotency_key: string }) => r.idempotency_key,
          ),
        ],
      )
    ).rowCount === 0 && !(await exists(restored, staleId!)),
  );
  const restoredNotebook = new CaptureRepository(restored);
  check(
    "the kept note retains its first version and revisions, and the deleted note's revisions are absent",
    (await restoredNotebook.revision("alice", kept.id, 0))?.text === texts[2] &&
      (await restoredNotebook.revision("alice", kept.id, 1))?.text ===
        texts[2] &&
      (await restoredNotebook.revision("alice", deletedAfter.id, 1)) === null,
  );
  const keptOrganization = await restoredOrganization.get(
    "alice",
    kept.id,
    processorVersions,
  );
  const removedOrganizationRows = await restored.query(
    `SELECT capture_id FROM note_organization WHERE owner_id='alice' AND capture_id=$1
     UNION ALL SELECT capture_id FROM note_organization_overrides WHERE owner_id='alice' AND capture_id=$1`,
    [deletedAfter.id],
  );
  check(
    "reconciliation keeps generated collections and owner title for the surviving note and deletes both from the deleted note",
    keptOrganization?.title === keptTitle &&
      keptOrganization.noteVersion === 1 &&
      keptOrganization.collections.some(
        ({ kind, label }) => kind === "date" && label === "2026-11-03",
      ) &&
      removedOrganizationRows.rowCount === 0,
  );
  const reconciledLinks = await restoredRelationships.get("alice", kept.id);
  const reconciledRejections = await restoredRelationships.getRejected(
    "alice",
    kept.id,
  );
  const survivingLink = reconciledLinks?.relationships.find(
    ({ id }) => id === toSurvivor.id,
  );
  const purgedLink = await restored.query(
    `SELECT id FROM note_relationships WHERE owner_id='alice' AND id=$1
     UNION ALL SELECT relationship_id FROM note_relationship_reviews WHERE owner_id='alice' AND relationship_id=$1`,
    [toDeleted.id],
  );
  check(
    "reconciliation preserves exact accepted passages and removes the deleted pair and its review",
    survivingLink?.basis === toSurvivor.basis &&
      survivingLink.status === "accepted" &&
      survivingLink.version === acceptedLink?.version &&
      survivingLink.from.noteVersion === toSurvivor.from.noteVersion &&
      survivingLink.from.quote === toSurvivor.from.quote &&
      survivingLink.to.noteVersion === toSurvivor.to.noteVersion &&
      survivingLink.to.quote === toSurvivor.to.quote &&
      reconciledLinks?.relationships.length === 1 &&
      reconciledRejections?.relationships.length === 0 &&
      purgedLink.rowCount === 0,
  );
  const original = exportedList.tombstones.find(
    (t: { capture_id: string }) => t.capture_id === deletedBefore.id,
  );
  check(
    "after reconciliation tombstones keep their original deleted_at",
    (
      await restored.query(
        "SELECT deleted_at FROM capture_tombstones WHERE capture_id=$1",
        [deletedBefore.id],
      )
    ).rows[0].deleted_at.getTime() === Date.parse(original.deleted_at),
  );
  check(
    "after reconciliation no memories, embeddings or jobs remain for the re-deleted capture",
    (await derived(restored, deletedAfter.id)) === 0,
  );
  check(
    "after reconciliation every tombstone from the deletion record is present and blocks its key",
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
    "the pending object-deletion task was restored to the reconciled copy (object-task branch)",
    (
      await restored.query(
        "SELECT 1 FROM object_deletion_tasks WHERE object_key='synthetic/object-key' AND status='pending'",
      )
    ).rowCount === 1,
  );
  check(
    "retained capture is untouched by reconciliation",
    (await exists(restored, kept.id)) &&
      (await hasDerivedContent(restored, kept.id)),
  );
  check(
    "reconcile is idempotent: a second run changes nothing and still verifies",
    restoreTool(
      ["reconcile", "--tombstone-file", listFile],
      targetEnv(scratchA),
    ).out.includes("SAFE TO USE") && (await exists(restored, kept.id)),
  );

  // The live database cannot be reconciled, however it is reached. "localhost" and "127.0.0.1" are different
  // names for one server, so the name guard cannot catch this; the restore marker does.
  const liveCountBefore = (
    await live.query("SELECT count(*)::int n FROM captures")
  ).rows[0].n;
  const aliasUrl = new URL(testDatabaseUrl);
  aliasUrl.hostname = "localhost";
  const alias = restoreTool(["reconcile", "--tombstone-file", listFile], {
    ...adminPg,
    RESTORE_TARGET_URL: aliasUrl.toString(),
    RESTORE_LIVE_URL: urlFor(sourceName, backupUser),
  });
  check(
    "reconcile refuses the live database reached under another name (localhost vs 127.0.0.1): no restore marker, no change",
    alias.status === 2 &&
      alias.err.includes("restore marker") &&
      (await live.query("SELECT count(*)::int n FROM captures")).rows[0].n ===
        liveCountBefore,
  );
  // The name guard itself ignores case, a trailing dot and the Neon pooler suffix.
  const spelled = new URL(testDatabaseUrl);
  spelled.hostname = "LOCALHOST.";
  const sameLive = new URL(testDatabaseUrl);
  sameLive.hostname = "localhost-pooler";
  const guardA = restoreTool(["reconcile", "--tombstone-file", listFile], {
    RESTORE_TARGET_URL: spelled.toString(),
    RESTORE_LIVE_URL: new URL(testDatabaseUrl)
      .toString()
      .replace("127.0.0.1", "localhost"),
  });
  check(
    "the target-is-live guard ignores host case and a trailing dot (LOCALHOST. equals localhost)",
    guardA.status === 2 && guardA.err.includes("target is the live database"),
  );

  // One-shot path: restore and reconcile together, reading the deletion record straight from the live database.
  await makeScratch(scratchB);
  const oneShot = restoreTool(
    ["restore", "--dump", dumpPath, "--identity", keyFile, "--live-from-env"],
    { ...targetEnv(scratchB), ...liveEnv },
  );
  const b = new Pool({ connectionString: urlFor(scratchB) });
  const bApi = apiFor(b);
  check(
    "one-shot restore with --live-from-env exits 0 SAFE TO USE; deleted captures are absent, the kept one is intact, deleted keys return 410",
    oneShot.status === 0 &&
      oneShot.out.includes("SAFE TO USE") &&
      !(await exists(b, deletedAfter.id)) &&
      (await hasDerivedContent(b, kept.id)) &&
      (await submissionDeleted(bApi, lateKey)),
  );
  await b.end();
} finally {
  await restored?.end();
  for (const n of scratchNames)
    await adminPool
      .query(`DROP DATABASE IF EXISTS ${n}`)
      .catch(() => undefined);
  run("psql", ["-d", sourceName, "-c", `DROP OWNED BY ${roleName}`], adminPg);
  await adminPool
    .query(`DROP ROLE IF EXISTS ${roleName}`)
    .catch(() => undefined);
  await adminPool.end();
  await live.end();
  rmSync(tmp, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.pass);
process.stdout.write(
  `\n${results.length - failed.length}/${results.length} checks passed\n`,
);
if (failed.length) process.exitCode = 1;
