import { Pool } from "pg";
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://monolith:local-only-monolith@127.0.0.1:5432/monolith_test";
if (!new URL(testDatabaseUrl).pathname.endsWith("_test"))
  throw new Error(
    "Refusing destructive tests: database name must end in _test",
  );
export function testPool() {
  return new Pool({ connectionString: testDatabaseUrl });
}
