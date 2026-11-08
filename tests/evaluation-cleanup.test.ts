import { test, expect } from "vitest";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { testPool } from "./db";
import { evaluateRetrieval } from "./retrieval-evaluation";
test("evaluation cleans its owner and partial captures if fixture setup fails", async () => {
  const pool = testPool();
  let owner = "";
  try {
    await migrate(pool);
    await expect(
      evaluateRetrieval(pool, async (db, id) => {
        owner = id!;
        await new CaptureRepository(db).create(owner, {
          originalText: "Partial fixture",
          capturedAt: new Date().toISOString(),
          idempotencyKey: crypto.randomUUID(),
        });
        throw new Error("fixture_pipeline_incomplete");
      }),
    ).rejects.toThrow("fixture_pipeline_incomplete");
    expect(owner).not.toBe("");
    expect(
      (await pool.query("SELECT 1 FROM users WHERE id=$1", [owner])).rowCount,
    ).toBe(0);
    expect(
      (await pool.query("SELECT 1 FROM captures WHERE owner_id=$1", [owner]))
        .rowCount,
    ).toBe(0);
  } finally {
    if (owner) await pool.query("DELETE FROM users WHERE id=$1", [owner]);
    await pool.end();
  }
});
