import { describe, expect, it } from "vitest";
import type { MemoryEvidence } from "@monolith/contracts";
import { synthesizeSprint004Answer } from "../../packages/db/src/sprint-004-answer";

function passage(id: string, quote: string, fields: Partial<MemoryEvidence> = {}): MemoryEvidence {
  return {
    id, captureId: id, sourceKind: "capture", correctionId: null,
    quote, spanStart: 0, spanEnd: quote.length, sourceSha256: "fixture",
    text: quote, kind: "fact", confidence: 1, attribution: "owner",
    hasRationale: false, reviewVersion: 0, reviewOrigin: null,
    reviewState: "unreviewed", temporalState: "current", model: "fixture",
    processingVersion: "fixture", extractedAt: "2026-12-23T00:00:00Z",
    capturedAt: "2026-12-23T00:00:00Z", entities: [], subject: "", predicate: "",
    value: "", score: 1, relevance: { semantic: 1, keyword: 1 }, ...fields,
  } as MemoryEvidence;
}

describe("Sprint 004 bounded answer oracle", () => {
  it("answers explicit current and historical value questions from matching clauses", () => {
    const evidence = [
      passage("n-current", "The Atlas review is scheduled for November 13.", { subject: "Atlas", predicate: "review date", value: "November 13", entities: ["Atlas"] }),
      passage("n-old", "The Atlas review was previously scheduled for November 12.", { subject: "Atlas", predicate: "review date", value: "November 12", temporalState: "historical", entities: ["Atlas"] }),
      passage("distractor", "The Cedar pilot is scheduled for November 20.", { subject: "Cedar", predicate: "pilot date", entities: ["Cedar"] }),
    ];
    const current = synthesizeSprint004Answer("What is the current Atlas review date?", evidence);
    const old = synthesizeSprint004Answer("What was the historical Atlas review date?", evidence);
    expect(current.answer).toContain("November 13");
    expect(current.answer).not.toContain("November 20");
    expect(old.answer).toContain("November 12");
    expect(old.answer).not.toContain("November 13");
  });

  it("preserves independently supported and unsupported parts", () => {
    const result = synthesizeSprint004Answer("Who maintains Cedar? And what is Cedar's budget?", [
      passage("cedar", "Cedar is maintained by Leena Moss.", { subject: "Cedar", predicate: "maintained by", value: "Leena Moss", entities: ["Cedar", "Leena Moss"] }),
    ]);
    expect(result.partial).toBe(true);
    expect(result.facets.filter((f) => f.supported)).toHaveLength(1);
    expect(result.facets.filter((f) => !f.supported)).toHaveLength(1);
    expect(result.facets[0].citations).toEqual(["cedar"]);
  });

  it("does not promote a whole-note identity hint when its clause does not support the asked claim", () => {
    const evidence = [passage("mixed", "Cedar is independent of Atlas. Atlas review is on November 12.", {
      subject: "Atlas", predicate: "review date", entities: ["Cedar", "Atlas"],
    })];
    const result = synthesizeSprint004Answer("Who maintains Cedar?", evidence);
    expect(result.partial).toBe(true);
    expect(result.facets[0].supported).toBe(false);
  });

  it("requires grounded, source-linked multi-note evidence for a relationship answer", () => {
    const evidence = [
      passage("atlas", "Harbor depends on Atlas exports.", { subject: "Harbor", predicate: "depends on", entities: ["Harbor", "Atlas"] }),
      passage("harbor", "The Harbor demo follows receipt of an Atlas export.", { subject: "Harbor", predicate: "follows", entities: ["Harbor", "Atlas"] }),
    ];
    const relationship = {
      id: "link", fromMemoryId: "atlas", toMemoryId: "harbor", type: "dependency" as const,
      rationale: "direct source statements", confidence: 1, status: "accepted" as const, grounded: true as const,
      provenance: "explicit" as const,
      evidence: evidence.map((p) => ({ memoryId: p.id, captureId: p.captureId, quote: p.quote })),
    };
    const supported = synthesizeSprint004Answer("How are Harbor and Atlas related?", evidence, [relationship]);
    expect(supported.partial).toBe(false);
    expect(supported.facets.map((f) => f.citations)).toEqual([["atlas"], ["harbor"]]);
    const rejected = synthesizeSprint004Answer("How are Harbor and Atlas related?", evidence, [{ ...relationship, status: "rejected" }]);
    expect(rejected.partial).toBe(true);
  });

  it("compares source text, clause boundaries, and temporal hints as independent evidence", () => {
    const fullSource = passage("source", "Cedar is maintained by Leena Moss. Atlas review is on November 12.", {
      // Deliberately wrong note-level identity and predicate metadata.
      subject: "Atlas", predicate: "review date", entities: ["Atlas"],
    });
    const fromSource = synthesizeSprint004Answer("Who maintains Cedar?", [fullSource]);
    expect(fromSource.partial).toBe(false);
    expect(fromSource.answer).toContain("maintained by Leena Moss");

    const separated = passage("clause", "Cedar is maintained by Leena Moss.", {
      subject: "Cedar", predicate: "maintained by", entities: ["Cedar", "Leena Moss"],
    });
    expect(synthesizeSprint004Answer("Who maintains Cedar?", [separated]).partial).toBe(false);

    const noTemporalHint = passage("date", "The Atlas review is on November 12.", {
      subject: "Atlas", predicate: "review date", entities: ["Atlas"], temporalState: "uncertain",
    });
    const hinted = { ...noTemporalHint, temporalState: "current" as const };
    expect(synthesizeSprint004Answer("What is the current Atlas review date?", [noTemporalHint]).partial).toBe(true);
    expect(synthesizeSprint004Answer("What is the current Atlas review date?", [hinted]).partial).toBe(false);
  });
});
