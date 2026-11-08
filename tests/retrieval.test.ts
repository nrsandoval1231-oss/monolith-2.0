import { describe, expect, it } from "vitest";
import { RecallRepository } from "../packages/db/src/recall";
import { testPool } from "./db";
describe("recall input boundary", () => {
  it("rejects empty and oversized queries before provider or database work", async () => {
    const pool = testPool();
    const repo = new RecallRepository(pool, null);
    await expect(repo.recall("owner", "")).rejects.toThrow();
    await expect(repo.recall("owner", "x".repeat(2001))).rejects.toThrow();
    await pool.end();
  });
});
