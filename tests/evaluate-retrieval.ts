import { writeFile, mkdir } from "node:fs/promises";
import { migrate } from "../packages/db/src/migrate";
import { testPool } from "./db";
import { evaluateRetrieval } from "./retrieval-evaluation";
const pool = testPool();
try {
  await migrate(pool);
  const report = await evaluateRetrieval(pool);
  const output = JSON.stringify(report, null, 2) + "\n";
  await mkdir("tests/evidence/intelligence", { recursive: true });
  await writeFile("tests/evidence/intelligence/retrieval-quality.json", output);
  process.stdout.write(output);
  if (!report.passed) process.exitCode = 1;
} finally {
  await pool.end();
}
