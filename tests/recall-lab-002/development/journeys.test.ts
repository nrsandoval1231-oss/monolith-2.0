import { describe, expect, it } from "vitest";
import { journeys } from "./journeys";

describe("independent development journeys", () => {
  it("has unique identifiers and questions with both answerability classes", () => {
    expect(journeys.length).toBeGreaterThanOrEqual(20);
    expect(new Set(journeys.map((j) => j.id)).size).toBe(journeys.length);
    expect(new Set(journeys.map((j) => j.question)).size).toBe(journeys.length);
    expect(journeys.some((j) => j.abstention)).toBe(true);
    expect(journeys.some((j) => !j.abstention)).toBe(true);
  });

  it("has valid evidence indices and only plain conversational inputs", () => {
    for (const j of journeys) {
      expect(j.question.trim()).not.toBe("");
      expect(j.expected.trim()).not.toBe("");
      expect(j.history.length).toBeGreaterThan(0);
      if (!j.abstention) expect(j.required.length).toBeGreaterThan(0);
      expect(
        new Set(j.required.map((r) => r.session + ":" + r.turn)).size,
      ).toBe(j.required.length);
      for (const s of j.history) {
        expect(Object.keys(s).sort()).toEqual(["capturedAt", "turns"]);
        expect(Number.isFinite(Date.parse(s.capturedAt))).toBe(true);
        expect(s.turns.length).toBeGreaterThan(0);
        for (const t of s.turns) {
          expect(Object.keys(t).sort()).toEqual(["content", "role"]);
          expect(["user", "assistant"]).toContain(t.role);
          expect(t.content.trim()).not.toBe("");
        }
      }
      for (const r of j.required) {
        expect(Number.isInteger(r.session) && r.session >= 0).toBe(true);
        expect(Number.isInteger(r.turn) && r.turn >= 0).toBe(true);
        expect(j.history[r.session]?.turns[r.turn]).toBeDefined();
      }
    }
  });
});
