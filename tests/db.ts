import { Pool } from "pg";
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://monolith:local-only-monolith@127.0.0.1:5432/monolith_test";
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
