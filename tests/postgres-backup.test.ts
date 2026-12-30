import { afterAll, beforeAll, expect, test } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { migrate } from "../packages/db/src/migrate";
import { testDatabaseUrl, testPool } from "./db";

// Real pg_dump against the local test database, through the read-only role from infra/backup/backup-role.sql.
// pg_dump must be the same major version as the server (the script enforces it); a mismatch fails here loudly.
const db = new URL(testDatabaseUrl);
const dbName = decodeURIComponent(db.pathname.slice(1));
const role = "monolith_backup_unit_test";
const password = crypto.randomUUID();
const pool = testPool();
const tmp = mkdtempSync(join(tmpdir(), "monolith-backup-test-"));
const adminEnv = {
  PATH: process.env.PATH,
  PGHOST: db.hostname,
  PGPORT: db.port || "5432",
  PGUSER: decodeURIComponent(db.username),
  PGPASSWORD: decodeURIComponent(db.password),
};
const base = (dir: string): Record<string, string> => ({
  PATH: process.env.PATH!,
  BACKUP_DIR: dir,
  BACKUP_PGHOST: db.hostname,
  BACKUP_PGPORT: db.port || "5432",
  BACKUP_PGUSER: role,
  BACKUP_PGPASSWORD: password,
  BACKUP_PGDATABASE: dbName,
  BACKUP_PGSSLMODE: "disable",
  BACKUP_ALLOW_UNENCRYPTED: "true",
});
const script = (args: string[], env: Record<string, string>) =>
  spawnSync("bash", ["infra/backup/backup.sh", ...args], {
    env,
    encoding: "utf8",
    timeout: 60000,
  });
const newDir = (name: string) => {
  const d = join(tmp, name);
  mkdirSync(d, { mode: 0o700 });
  return d;
};
const aged = (dir: string, name: string, days: number) => {
  const f = join(dir, name);
  writeFileSync(f, "x".repeat(2048), { mode: 0o600 });
  const t = new Date(Date.now() - days * 86400_000);
  utimesSync(f, t, t);
};
const dumps = (dir: string) =>
  readdirSync(dir).filter((f) => /\.dump(\.age)?$/.test(f));

beforeAll(async () => {
  await migrate(pool);
  const r = spawnSync(
    "psql",
    [
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      dbName,
      "-v",
      `backup_role=${role}`,
      "-f",
      "infra/backup/backup-role.sql",
    ],
    { env: adminEnv, encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error("backup-role.sql failed: " + r.stderr);
  await pool.query(`ALTER ROLE ${role} PASSWORD '${password}'`);
});
afterAll(async () => {
  spawnSync("psql", ["-d", dbName, "-c", `DROP OWNED BY ${role}`], {
    env: adminEnv,
  });
  await pool.query(`DROP ROLE IF EXISTS ${role}`);
  await pool.end();
  rmSync(tmp, { recursive: true, force: true });
});

test("an unencrypted dump is refused unless explicitly allowed; bad settings are rejected without touching the database", () => {
  const dir = newDir("refuse");
  const env = { ...base(dir) } as Record<string, string>;
  delete env.BACKUP_ALLOW_UNENCRYPTED;
  const refused = script(["--once"], env);
  expect(refused.status).toBe(1);
  expect(refused.stdout).toContain("backup_invalid_configuration");
  const badSettings: Record<string, string>[] = [
    { BACKUP_RETENTION_DAYS: "0" },
    { BACKUP_RETENTION_DAYS: "366" },
    { BACKUP_RETENTION_DAYS: "abc" },
    { BACKUP_HOUR_UTC: "24" },
    { BACKUP_AGE_RECIPIENT: "not-a-key" },
  ];
  for (const bad of badSettings)
    expect(script(["--once"], { ...base(dir), ...bad }).stdout).toContain(
      "backup_invalid_configuration",
    );
  expect(dumps(dir)).toEqual([]);
});

test("a dump is dated, compressed, readable, mode 600 in a mode 700 directory, with a checksum; the log holds no secret", () => {
  const dir = newDir("plain");
  chmodSync(dir, 0o755); // the job tightens a loose directory
  const run = script(["--once"], base(dir));
  expect(run.status).toBe(0);
  const files = dumps(dir);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatch(/^monolith-\d{8}T\d{6}Z\.dump$/);
  expect(statSync(join(dir, files[0])).mode & 0o777).toBe(0o600);
  expect(statSync(dir).mode & 0o777).toBe(0o700);
  expect(existsSync(join(dir, files[0] + ".sha256"))).toBe(true);
  expect(spawnSync("pg_restore", ["--list", join(dir, files[0])]).status).toBe(
    0,
  );
  expect(run.stdout + run.stderr).not.toContain(password);
  expect(readdirSync(dir).some((f) => f.endsWith(".part"))).toBe(false);
});

test("a pg_dump whose major version differs from the server is refused and nothing is written", () => {
  const dir = newDir("mismatch");
  const shim = newDir("shim");
  writeFileSync(
    join(shim, "pg_dump"),
    '#!/bin/sh\n[ "$1" = "--version" ] && echo "pg_dump (PostgreSQL) 99.1" && exit 0\nexit 1\n',
    { mode: 0o755 },
  );
  const run = script(["--once"], {
    ...base(dir),
    PATH: `${shim}:${process.env.PATH}`,
  });
  expect(run.status).toBe(1);
  expect(run.stdout).toContain("pg_dump_version_mismatch");
  expect(dumps(dir)).toEqual([]);
});

test("retention deletes dumps older than 30 days only after a new dump succeeds, keeps the rest, and clears stale partials", () => {
  const dir = newDir("retention");
  aged(dir, "monolith-20260101T020000Z.dump", 45);
  aged(dir, "monolith-20260101T020000Z.dump.sha256", 45);
  aged(dir, "monolith-20260301T020000Z.dump", 31);
  aged(dir, "monolith-20260301T020000Z.dump.sha256", 31);
  aged(dir, "monolith-20260415T020000Z.dump", 29);
  aged(dir, "monolith-20260501T020000Z.dump", 2);
  aged(dir, "monolith-20260401T020000Z.dump.part", 2);
  const run = script(["--once"], base(dir));
  expect(run.status).toBe(0);
  const left = readdirSync(dir).sort();
  expect(left).not.toContain("monolith-20260101T020000Z.dump");
  expect(left).not.toContain("monolith-20260101T020000Z.dump.sha256");
  expect(left).not.toContain("monolith-20260301T020000Z.dump");
  expect(left).not.toContain("monolith-20260401T020000Z.dump.part");
  expect(left).toContain("monolith-20260415T020000Z.dump");
  expect(left).toContain("monolith-20260501T020000Z.dump");
  expect(dumps(dir)).toHaveLength(3);
  expect(run.stdout).toContain('"removed":2');
});

test("pruning never leaves fewer than three dumps, however old", () => {
  const dir = newDir("min-keep");
  aged(dir, "monolith-20250101T020000Z.dump", 400);
  aged(dir, "monolith-20250102T020000Z.dump", 399);
  expect(script(["--once"], base(dir)).status).toBe(0);
  expect(dumps(dir)).toHaveLength(3);
});

test("a failed dump never prunes older dumps and leaves no partial file", () => {
  const dir = newDir("failure");
  aged(dir, "monolith-20250101T020000Z.dump", 400);
  const run = script(["--once"], { ...base(dir), BACKUP_PGPASSWORD: "wrong" });
  expect(run.status).toBe(1);
  expect(run.stdout).toContain("backup_failed");
  expect(run.stdout + run.stderr).not.toContain("wrong");
  expect(readdirSync(dir)).toEqual(["monolith-20250101T020000Z.dump"]);
});

test("healthcheck: fresh dump passes; a dump over 36 hours old, or none, fails", () => {
  const dir = newDir("health");
  expect(script(["--check"], base(dir)).status).toBe(1);
  aged(dir, "monolith-20260101T020000Z.dump", 0);
  expect(script(["--check"], base(dir)).status).toBe(0);
  const old = newDir("health-old");
  aged(old, "monolith-20260101T020000Z.dump", 37 / 24);
  expect(script(["--check"], base(old)).status).toBe(1);
});

/** Run the daemon until `until` appears on stdout (or time runs out), stop it with SIGTERM, return output. */
async function daemon(dir: string, until: string | null) {
  const child = spawn("bash", ["infra/backup/backup.sh", "--daemon"], {
    env: { ...base(dir), BACKUP_HOUR_UTC: "0" },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  const exited = new Promise<number | null>((r) => child.on("exit", r));
  try {
    const started = Date.now();
    while (
      Date.now() - started < (until ? 30000 : 3000) &&
      !(until && out.includes(until))
    )
      await new Promise((r) => setTimeout(r, 100));
    child.kill("SIGTERM");
    const code = await Promise.race([
      exited,
      new Promise((r) => setTimeout(() => r("still-running"), 10000)),
    ]);
    return { out, code };
  } finally {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
  }
}
test("daemon: takes the day's dump when due, stops promptly on SIGTERM, and does not dump twice in a day", async () => {
  const dir = newDir("daemon");
  const first = await daemon(dir, "backup_ok");
  expect(first.code).toBe(0);
  expect(dumps(dir)).toHaveLength(1);
  // Restart on the same day: a dump exists for today, so nothing new is taken (this is also the catch-up rule).
  const second = await daemon(dir, null);
  expect(second.code).toBe(0);
  expect(second.out).toContain("backup_started");
  expect(second.out).not.toContain("backup_ok");
  expect(dumps(dir)).toHaveLength(1);
}, 90000);

test("a leftover .part or checksum file from a killed run does not count as today's dump", async () => {
  const dir = newDir("part");
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  writeFileSync(join(dir, `monolith-${today}T000000Z.dump.age.part`), "x");
  writeFileSync(join(dir, `monolith-${today}T000000Z.dump.sha256`), "x");
  const run = await daemon(dir, "backup_ok");
  expect(run.code).toBe(0);
  expect(dumps(dir)).toHaveLength(1);
}, 60000);

test("retention days with leading zeros are decimal (030 is 30, 08 is 8), not octal", () => {
  const a = script(["--once"], {
    ...base(newDir("zeros-a")),
    BACKUP_RETENTION_DAYS: "030",
  });
  expect(a.status).toBe(0);
  expect(a.stdout).toContain('"retentionDays":30');
  const b = script(["--once"], {
    ...base(newDir("zeros-b")),
    BACKUP_RETENTION_DAYS: "08",
  });
  expect(b.status).toBe(0);
  expect(b.stdout).toContain('"retentionDays":8');
});

test("a mistyped database name is refused instead of producing a good-looking backup of the wrong database", () => {
  const dir = newDir("wrong-db");
  const run = script(["--once"], {
    ...base(dir),
    BACKUP_PGDATABASE: "postgres",
  });
  expect(run.status).toBe(1);
  expect(run.stdout).toContain("not_a_monolith_database");
  expect(dumps(dir)).toEqual([]);
});

test("a dump that cannot be promoted is reported as a failure, not logged as ok, and prunes nothing (errexit is off under ||)", () => {
  const dir = newDir("promote");
  aged(dir, "monolith-20250101T020000Z.dump", 400);
  const shim = newDir("mv-shim");
  writeFileSync(join(shim, "mv"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const run = script(["--once"], {
    ...base(dir),
    PATH: `${shim}:${process.env.PATH}`,
  });
  expect(run.status).toBe(1);
  expect(run.stdout).toContain("cannot_promote");
  expect(run.stdout).not.toContain("backup_ok");
  expect(readdirSync(dir)).toEqual(["monolith-20250101T020000Z.dump"]);
});

test("backup-role.sql refuses a role that has gained write access, and rolls back", () => {
  const extra = "monolith_backup_unit_test_b";
  const sql = (args: string[]) =>
    spawnSync("psql", ["-v", "ON_ERROR_STOP=1", "-d", dbName, ...args], {
      env: adminEnv,
      encoding: "utf8",
    });
  try {
    expect(
      sql(["-v", `backup_role=${extra}`, "-f", "infra/backup/backup-role.sql"])
        .status,
    ).toBe(0);
    expect(sql(["-c", `GRANT INSERT ON users TO ${extra}`]).status).toBe(0);
    const again = sql([
      "-v",
      `backup_role=${extra}`,
      "-f",
      "infra/backup/backup-role.sql",
    ]);
    expect(again.status).not.toBe(0);
    expect(again.stderr).toContain("can write users");
    expect(
      sql([
        "-c",
        `GRANT UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${extra}`,
        "-c",
        `REVOKE INSERT ON users FROM ${extra}`,
      ]).status,
    ).toBe(0);
  } finally {
    sql(["-c", `DROP OWNED BY ${extra}`]);
    sql(["-c", `DROP ROLE IF EXISTS ${extra}`]);
  }
});

test("a remote host with anything but verify-full is refused before any connection", () => {
  const dir = newDir("ssl");
  for (const mode of ["disable", "require", "prefer"]) {
    const run = script(["--once"], {
      ...base(dir),
      BACKUP_PGHOST: "db.example.invalid",
      BACKUP_PGSSLMODE: mode,
    });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("BACKUP_PGSSLMODE");
  }
  expect(dumps(dir)).toEqual([]);
});
