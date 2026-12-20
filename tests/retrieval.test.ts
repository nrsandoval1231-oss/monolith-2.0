import { describe, expect, it } from "vitest";
import {
  decomposeRecallQuestion,
  RecallRepository,
  reciprocalRankFusion,
} from "../packages/db/src/recall";
import { testPool } from "./db";
describe("recall input boundary", () => {
  it("fuses independent bounded rankings and counts each item once per ranking", () => {
    const scores = reciprocalRankFusion([
      ["obelisk", "orloom"],
      ["foxglove", "orloom"],
    ]);
    expect(scores.get("orloom")).toBeGreaterThan(scores.get("obelisk")!);
    expect(scores.get("orloom")).toBeGreaterThan(scores.get("foxglove")!);
    expect(reciprocalRankFusion([["a", "a", "b"]]).get("a")).toBe(
      1 / 61,
    );
    expect(() => reciprocalRankFusion([], 0)).toThrow("invalid_rrf_constant");
  });

  it("keeps compound project facets while bounding decomposition", () => {
    const facets = decomposeRecallQuestion(
      "How do Obelisk responsibilities? and where does Orloom execute? and how does Foxglove verify?",
    );
    expect(facets).toHaveLength(4);
    expect(facets[0]).toContain("Obelisk");
    expect(facets.some((facet) => facet.includes("Orloom"))).toBe(true);
    expect(facets.some((facet) => facet.includes("Foxglove"))).toBe(true);
    expect(decomposeRecallQuestion("Obelisk, Orloom, Foxglove")).toHaveLength(4);
  });

  it("rejects empty and oversized queries before provider or database work", async () => {
    const pool = testPool();
    const repo = new RecallRepository(pool, null);
    await expect(repo.recall("owner", "")).rejects.toThrow();
    await expect(repo.recall("owner", "x".repeat(2001))).rejects.toThrow();
    await pool.end();
  });
});
