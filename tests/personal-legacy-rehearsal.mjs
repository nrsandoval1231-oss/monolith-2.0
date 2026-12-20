// Explicit, offline migration regression. It uses only a random disposable Compose project.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createServer } from "node:net";
import pg from "pg";
import { CaptureRepository } from "../packages/db/src/captures.ts";

if (process.argv[2] !== "--disposable" || process.platform !== "win32") {
  throw new Error("Run on Windows with --disposable to rehearse the previous installation layout");
}
const project = `monolith-pr69-drill-${randomBytes(5).toString("hex")}`;
const oldVolume = `${project}_monolith_alpha_personal_pg`;
const root = await mkdtemp(join(tmpdir(), `${project}-`));
const legacyRepo = join(root, "legacy-checkout");
const legacyStorage = join(root, "legacy-storage");
const legacyData = join(root, "legacy-owner-state");
const data = join(root, "owner-state");
let legacyComposeWritten = false;
const storage = join(data, "storage");
const database = "monolith_alpha_personal";
const port = await new Promise((resolve, reject) => {
  const server = createServer().once("error", reject).listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
assert.notEqual(port, 55433);
const env = { ...process.env, PERSONAL_DB_PORT: String(port), PERSONAL_COMPOSE_PROJECT: project, PERSONAL_DATA_DIR: data };
for (const key of Object.keys(env)) if (/^PERSONAL_/.test(key) && !["PERSONAL_DB_PORT", "PERSONAL_COMPOSE_PROJECT", "PERSONAL_DATA_DIR"].includes(key)) delete env[key];
// Let Windows PowerShell locate its own built-in modules when invoked from pwsh.
delete env.PSModulePath;
const credentials = Object.fromEntries(["admin", "api", "processor", "backup"].map((role) => [role, randomBytes(32).toString("hex")]));
const capturedAt = "2026-01-01T00:00:00.000Z";
const owner = "migration-rehearsal-owner";
const oldCompose = join(legacyStorage, "docker-compose.yml");
const newCompose = "infra/personal/compose.yaml";
const placeholderProvider = "OPENAI_API_KEY=rehearsal-placeholder-only\r\n";

const exec = (file, args, options = {}) => execFileSync(file, args, { env, encoding: "utf8", ...options });
const ps = (file, args, options = {}) => exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", file, ...args], options);
const compose = (file, args, extra = {}) => exec("docker.exe", ["compose", "-p", project, "-f", file, ...args], { env: { ...env, ...extra } });
const url = (role) => `postgresql://monolith_alpha_${role}:${credentials[role]}@127.0.0.1:${port}/${database}`;
const containerName = `${project}-db-1`;

async function query(role, action) {
  const pool = new pg.Pool({ connectionString: url(role), connectionTimeoutMillis: 5000 });
  try { return await action(pool); } finally { await pool.end(); }
}

function checkMountedVolume() {
  const name = exec("docker.exe", ["inspect", "--format", '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}', containerName]).trim();
  assert.equal(name, oldVolume);
}

try {
  await Promise.all([legacyRepo, legacyStorage, legacyData].map((directory) => mkdir(directory)));
  for (const role of ["admin", "api", "processor"]) await writeFile(join(legacyStorage, `${role}-password.secret`), credentials[role]);
  await writeFile(join(legacyRepo, ".personal-provider.env"), placeholderProvider);
  for (const [name, value] of [["backup.secret", credentials.backup], ["owner.secret", randomBytes(32).toString("hex")]]) {
    exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; ConvertTo-SecureString ([Console]::In.ReadToEnd()) -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $env:DRILL_SECRET_FILE -Encoding ascii"], { env: { ...env, DRILL_SECRET_FILE: join(legacyData, name) }, input: value });
  }
  const originalBackupCiphertext = await readFile(join(legacyData, "backup.secret"));
  const ownerCiphertext = await readFile(join(legacyData, "owner.secret"));
  await writeFile(join(legacyData, "admission.json"), '{"independentStorageVerified":false}');
  await writeFile(join(legacyData, "ai-paused"), "");
  await writeFile(oldCompose, `services:
  db:
    image: pgvector/pgvector:pg17
    environment:
      POSTGRES_USER: monolith_alpha_admin
      POSTGRES_PASSWORD_FILE: /run/secrets/admin_password
      POSTGRES_DB: monolith_alpha_personal
    ports: ["127.0.0.1:${port}:5432"]
    volumes: ["monolith_alpha_personal_pg:/var/lib/postgresql/data"]
    secrets: [admin_password]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U monolith_alpha_admin -d monolith_alpha_personal"]
      interval: 2s
      timeout: 5s
      retries: 20
volumes:
  monolith_alpha_personal_pg:
secrets:
  admin_password:
    file: admin-password.secret
`);
  legacyComposeWritten = true;
  compose(oldCompose, ["up", "-d", "--wait", "db"]);
  checkMountedVolume();
  exec(process.execPath, ["--import", "tsx", "infra/personal/provision.mjs"], { env: {
    ...env,
    PERSONAL_ADMIN_DATABASE_URL: url("admin"),
    PERSONAL_API_PASSWORD: credentials.api,
    PERSONAL_PROCESSOR_PASSWORD: credentials.processor,
    PERSONAL_BACKUP_PASSWORD: credentials.backup,
  } });
  const systemId = await query("admin", async (pool) => (await pool.query("SELECT system_identifier::text FROM pg_control_system()")).rows[0].system_identifier);
  const marker = await query("api", async (pool) => {
    const repository = new CaptureRepository(pool);
    const saved = await repository.create(owner, { originalText: "Synthetic note before migration", capturedAt, idempotencyKey: randomUUID() });
    await repository.revise(owner, saved.capture.id, { text: "Synthetic surviving revision", expectedVersion: 0, operationId: randomUUID() });
    return saved.capture.id;
  });
  compose(oldCompose, ["stop", "db"]);

  const blocked = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", "infra/personal/initialize.ps1", "-StartDatabase", "-Storage", storage, "-ProjectName", project], { env, encoding: "utf8" });
  assert.notEqual(blocked.status, 0, "Normal initialization must refuse a legacy installation");
  assert.match(blocked.stderr, /legacy/i);
  const volumes = exec("docker.exe", ["volume", "ls", "--filter", "name=" + project, "--format", "{{.Name}}"]);
  assert.equal(volumes.trim(), oldVolume, "Blocked initialization must not create a replacement volume");

  const absentProject = project + "-absent";
  const legacyStateOnly = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", "infra/personal/initialize.ps1", "-StartDatabase", "-DataDirectory", legacyData, "-Storage", join(root, "absent-storage"), "-ProjectName", absentProject], { env, encoding: "utf8" });
  assert.notEqual(legacyStateOnly.status, 0, "Legacy owner state must block initialization even when the selected project has no database volume");
  assert.match(legacyStateOnly.stderr, /existing personal credentials or runtime artifacts/i);
  assert.equal(exec("docker.exe", ["volume", "ls", "--filter", "name=" + absentProject, "--format", "{{.Name}}"]).trim(), "");

  ps("infra/personal/migrate-legacy.ps1", ["-LegacyRepo", legacyRepo, "-LegacyStorage", legacyStorage, "-LegacyDataDirectory", legacyData, "-DataDirectory", data, "-Storage", storage, "-ProjectName", project, "-VolumeName", oldVolume]);
  await verifyNewLayout();
  await verifyFreshRestoreTarget();

  async function assertOriginalDatabase() {
    checkMountedVolume();
    assert.equal(await query("admin", async (pool) => (await pool.query("SELECT system_identifier::text FROM pg_control_system()")).rows[0].system_identifier), systemId);
    await query("api", async (pool) => {
      const capture = await new CaptureRepository(pool).get(owner, marker);
      assert.equal(capture.originalText, "Synthetic note before migration");
      assert.equal(capture.currentText, "Synthetic surviving revision");
    });
    assert.equal(await query("backup", async (pool) => (await pool.query("SHOW transaction_read_only")).rows[0].transaction_read_only), "on");
    await query("processor", (pool) => pool.query("SELECT count(*) FROM processing_jobs"));
  }

  async function verifyNewLayout() {
    for (const role of Object.keys(credentials)) assert.equal((await readFile(join(storage, `${role}-password.txt`), "utf8")).trim(), credentials[role]);
    assert.equal(await readFile(join(data, "provider.env"), "utf8"), placeholderProvider);
    assert.deepEqual(await readFile(join(legacyData, "backup.secret")), originalBackupCiphertext);
    assert.deepEqual(await readFile(join(data, "owner.secret")), ownerCiphertext);
    assert.deepEqual(await readFile(join(data, "admission.json")), await readFile(join(legacyData, "admission.json")));
    assert.equal(await readFile(join(data, "ai-paused"), "utf8"), "");
    assert.equal(await readFile(join(legacyRepo, ".personal-provider.env"), "utf8"), placeholderProvider);
    // The new initializer consumes the adoption receipt and starts the replacement Compose definition.
    ps("infra/personal/initialize.ps1", ["-StartDatabase", "-Storage", storage, "-ProjectName", project]);
    await assertOriginalDatabase();
    // Roll back with the original Compose and credential paths. The database identity stays unchanged.
    compose(newCompose, ["stop", "db"], { PERSONAL_STORAGE_DIR: storage, PERSONAL_PG_VOLUME: oldVolume });
    compose(oldCompose, ["up", "-d", "--wait", "db"]);
    await assertOriginalDatabase();
  }
  async function verifyFreshRestoreTarget() {
    const restoreProject = project + "-restore";
    const restoreVolume = restoreProject + "_personal_pg";
    const restoreData = join(root, "restore-data");
    const restoreStorage = join(restoreData, "storage");
    const baseArgs = ["-DataDirectory", restoreData, "-Storage", restoreStorage, "-ProjectName", restoreProject];
    const restoreComposeArgs = ["compose", "-p", restoreProject, "-f", newCompose];
    const restoreEnv = { ...env, PERSONAL_STORAGE_DIR: restoreStorage, PERSONAL_PG_VOLUME: restoreVolume };
    compose(oldCompose, ["stop", "db"]);
    try {
      ps("infra/personal/initialize.ps1", ["-StartDatabase", "-RestoreTarget", ...baseArgs]);
      const restoredPassword = (await readFile(join(restoreStorage, "admin-password.txt"), "utf8")).trim();
      const pool = new pg.Pool({ connectionString: `postgresql://monolith_alpha_admin:${restoredPassword}@127.0.0.1:${port}/${database}` });
      try {
        assert.equal((await pool.query("SELECT to_regclass('public.captures') AS captures")).rows[0].captures, null);
        ps("infra/personal/initialize.ps1", ["-ProvisionDatabase", ...baseArgs]);
        assert.equal((await pool.query("SELECT count(*)::int AS count FROM captures")).rows[0].count, 0);
      } finally { await pool.end(); }
    } finally {
      exec("docker.exe", [...restoreComposeArgs, "down"], { env: restoreEnv });
      const volumes = exec("docker.exe", ["volume", "ls", "--filter", "name=" + restoreVolume, "--format", "{{.Name}}"]);
      if (volumes.trim() === restoreVolume) exec("docker.exe", ["volume", "rm", restoreVolume]);
    }
  }
  console.log("Legacy initialization refusal, exact volume/PGDATA adoption, preserved credentials and populated note/revision, rollback, and fresh restore-target provisioning passed. No provider requests or Windows/Tailscale changes.");
} finally {
  // Exact random test project and volume only. Never pass a user-supplied project to cleanup.
  try { if (legacyComposeWritten) compose(oldCompose, ["down", "--volumes"]); }
  finally {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(basename(root).startsWith(project + "-"));
    await rm(root, { recursive: true, force: true });
  }
}
