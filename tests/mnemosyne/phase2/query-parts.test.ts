import { describe, expect, it } from "vitest";
import { fusePositions, queryParts } from "./query-parts";

describe("queryParts", () => {
  it("retains scope on listed requests", () => {
    expect(queryParts("Regarding Atlas:\n1. What is the budget?\n2. When does work start?"))
      .toEqual(["Regarding Atlas, What is the budget?", "Regarding Atlas, When does work start?"]);
    expect(queryParts("For Atlas,\n- What is the budget?\n- When does work start?"))
      .toEqual(["For Atlas, What is the budget?", "For Atlas, When does work start?"]);
  });
  it("splits shared noun requests and trailing scope", () => {
    expect(queryParts("What are the cost and timeline for Atlas?"))
      .toEqual(["What is the cost for Atlas?", "What is the timeline for Atlas?"]);
    expect(queryParts("Describe the budget and schedule for Atlas"))
      .toEqual(["Describe the budget for Atlas?", "Describe the schedule for Atlas?"]);
  });
  it("splits direct questions after a preface and coordinated questions", () => {
    expect(queryParts("I have two questions. What is the budget? When is launch?"))
      .toEqual(["What is the budget?", "When is launch?"]);
    expect(queryParts("For Atlas, what is the budget and when is launch?"))
      .toEqual(["For Atlas, what is the budget?", "For Atlas, when is launch?"]);
  });
  it("preserves quotations and declines uncertain boundaries", () => {
    expect(queryParts('What is "A and B" and when is launch?'))
      .toEqual(['What is "A and B"?', "when is launch?"]);
    for (const q of ['What does "A and B" mean?', "What is Atlas and how does it work?", "What is the difference between A and B?", "What is X? Why is it late?"])
      expect(queryParts(q)).toEqual([q]);
  });
});

describe("fusePositions", () => {
  const line = (text: string, speaker = "user", date = "2024") => ({ text, speaker, date });
  const a = line("a"), b = line("b"), c = line("c"), d = line("d");
  it("interleaves ranked independent results and deduplicates", () => {
    expect(fusePositions([a,b,c,d], [[c,a,c], [b,c,d]])).toEqual([2,1,0,3]);
    expect(fusePositions([a,b], [])).toEqual([0,1]);
    expect(fusePositions([a,b], [[]])).toEqual([]);
  });
  it("requires exact provenance and fails closed on ambiguous repeats", () => {
    expect(fusePositions([a,b], [[line("a", "assistant"), line("b", "user", "2025")]])).toEqual([]);
    expect(fusePositions([a,b,a], [[b], [a]])).toEqual([1]);
    expect(fusePositions([a,line("a", "assistant")], [[line("a", "assistant")]])).toEqual([1]);
  });
});

