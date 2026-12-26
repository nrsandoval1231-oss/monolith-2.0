import { Pool } from "pg";
// No default: these tests truncate tables, and a guessed port can be someone's own database server.
if (!process.env.TEST_DATABASE_URL)
  throw new Error("Set TEST_DATABASE_URL to a disposable *_test database");
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testDatabase = new URL(testDatabaseUrl);
if (
  !["postgres:", "postgresql:"].includes(testDatabase.protocol) ||
  !["127.0.0.1", "localhost", "[::1]"].includes(testDatabase.hostname) ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(testDatabase.pathname) ||
  testDatabase.search ||
  testDatabase.hash
)
  throw new Error("Use a disposable loopback PostgreSQL *_test database");
export function testPool() {
  return new Pool({ connectionString: testDatabaseUrl });
}
