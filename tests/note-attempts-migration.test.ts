/** 022 creates the retry table for databases that ran either version of 020, and for new ones. */
import { readdir, readFile } from "node:fs/promises";
import { Pool } from "pg";
import { expect, test } from "vitest";
import { migrate } from "@monolith/db/migrate";
import { testDatabaseUrl, testPool } from "./db";

const directory = new URL("../packages/db/migrations/", import.meta.url);
const LATER = "022_note_index_attempts.sql";

/** Runs `body` in an empty schema of the test database. */
async function inSchema(body: (pool: Pool) => Promise<void>) {
  const name = `migration_${crypto.randomUUID().replaceAll("-", "")}`;
  const admin = testPool();
  await admin.query(`CREATE SCHEMA ${name}`);
  const pool = new Pool({
    connectionString: testDatabaseUrl,
    options: `-c search_path=${name},public`,
  });
  try {
    await body(pool);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA ${name} CASCADE`);
    await admin.end();
  }
}

/** The chain before 022, recorded as applied. */
async function earlierChain(pool: Pool) {
  await pool.query(
    "CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  for (const name of (await readdir(directory)).sort()) {
    if (!name.endsWith(".sql") || name >= LATER) continue;
    await pool.query(await readFile(new URL(name, directory), "utf8"));
    await pool.query("INSERT INTO schema_migrations(name) VALUES ($1)", [name]);
  }
}

async function removedWithItsNote(pool: Pool) {
  const id = crypto.randomUUID();
  await pool.query("INSERT INTO users(id) VALUES ('owner')");
  await pool.query(
    `INSERT INTO captures(id,owner_id,type,original_text,captured_at,source,idempotency_key)
     VALUES ($1,'owner','text','a note',now(),'web',$1)`,
    [id],
  );
  await pool.query(
    "INSERT INTO note_index_attempts VALUES ('owner',$1,'model',0,0,1,now(),now())",
    [id],
  );
  await pool.query("DELETE FROM captures WHERE id=$1", [id]);
  expect((await pool.query("SELECT 1 FROM note_index_attempts")).rowCount).toBe(
    0,
  );
}

test("020 no longer creates the retry table", async () => {
  await inSchema(async (pool) => {
    await earlierChain(pool);
    const { rows } = await pool.query(
      "SELECT to_regclass(current_schema() || '.note_index_attempts') AS found",
    );
    expect(rows[0].found).toBeNull();
    await migrate(pool);
    await removedWithItsNote(pool);
  });
});

test("a database whose 020 already made the table migrates and keeps its rows", async () => {
  await inSchema(async (pool) => {
    await earlierChain(pool);
    await pool.query(await readFile(new URL(LATER, directory), "utf8"));
    await migrate(pool);
    await removedWithItsNote(pool);
  });
});

test("a new database gets the table, and a second run changes nothing", async () => {
  await inSchema(async (pool) => {
    await migrate(pool);
    await migrate(pool);
    await removedWithItsNote(pool);
  });
});
