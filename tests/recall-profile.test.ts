import { expect, test, vi } from "vitest";
import { Pool } from "pg";
import { createIntelligence } from "../apps/api/src/intelligence";
import { recallProfile } from "../apps/api/src/recall-profile";
import { configuration } from "../packages/memory/src/config";

const env = {
  MEMORY_MODE: "remote",
  MODEL_API_KEY: "synthetic-only",
  MODEL_BASE_URL: "https://model.invalid/v1",
  EXTRACTION_MODEL: "test-extract",
  EMBEDDING_MODEL: "test-embed",
  EMBEDDING_DIMENSIONS: "32",
  MODEL_TIMEOUT_MS: "1000",
  MODEL_DAILY_TOKENS: "10000000",
  MODEL_DAILY_COST_MICROUSD: "24000000",
  MODEL_MONTHLY_COST_MICROUSD: "24000000",
  MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1000000",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
};
const preview = { ...env, RECALL_PROFILE: "intact-evidence-preview" };

test("unset profile preserves every legacy flag and keeps note answers off by default", () => {
  expect(recallProfile(env)).toBe(env);
  expect(configuration(recallProfile(env))).toMatchObject({
    noteAnswers: false,
    passageAnswers: false,
  });
  const legacy = { ...env, RECALL_PASSAGE_ANSWERS: "true" };
  expect(recallProfile(legacy)).toBe(legacy);
  expect(configuration(recallProfile(legacy))).toMatchObject({
    passageAnswers: true,
  });
});

test("preview maps to the frozen evidence delivery and intent configuration", () => {
  const effective = recallProfile(preview);
  expect(effective).toMatchObject({
    RECALL_NOTE_ANSWERS: "true",
    RECALL_PASSAGE_ANSWERS: "false",
    RECALL_EVIDENCE_DELIVERY: "true",
    RECALL_EXPERIMENTAL_INTENT: "true",
    RECALL_INTELLIGENT_READING: "true",
    RECALL_EVIDENCE_MULTI_HOP: "false",
    RECALL_EVIDENCE_BYTES: "48000",
  });
  expect(configuration(effective)).toMatchObject({
    noteAnswers: true,
    passageAnswers: false,
    evidenceMultiHop: false,
    monthlyCostMicroUsd: 24000000,
    model: env.EXTRACTION_MODEL,
    base: env.MODEL_BASE_URL,
  });
  expect(preview).not.toHaveProperty("RECALL_NOTE_ANSWERS");
  expect(recallProfile(effective)).toEqual(effective);
  // Removing the explicit profile from the original settings rolls back.
  expect(configuration(recallProfile(env))).toMatchObject({
    noteAnswers: false,
  });
});

test.each([
  ["RECALL_NOTE_ANSWERS", "false"],
  ["RECALL_PASSAGE_ANSWERS", "true"],
  ["RECALL_EVIDENCE_DELIVERY", "false"],
  ["RECALL_EXPERIMENTAL_INTENT", "false"],
  ["RECALL_INTELLIGENT_READING", "false"],
  ["RECALL_EVIDENCE_MULTI_HOP", "true"],
  ["RECALL_EVIDENCE_BYTES", "96000"],
])(
  "preview rejects a conflicting %s instead of silently overriding it",
  (key, value) => {
    expect(() => recallProfile({ ...preview, [key]: value })).toThrow(key);
  },
);

test("invalid active profiles fail closed and paused processing stays disabled", () => {
  expect(() => recallProfile({ ...env, RECALL_PROFILE: "typo" })).toThrow(
    "RECALL_PROFILE",
  );
  const paused = { ...preview, MEMORY_MODE: "disabled" };
  expect(recallProfile(paused)).toBe(paused);
  expect(configuration(recallProfile(paused))).toBeNull();
});

test("the API assembles the preview note path without a provider request", async () => {
  // No database connection is needed to assemble the services.
  const pool = new Pool({ host: "127.0.0.1", port: 1, database: "synthetic" });
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  try {
    const baseline = createIntelligence(pool, env);
    const candidate = createIntelligence(pool, preview);
    const paused = createIntelligence(pool, {
      ...preview,
      MEMORY_MODE: "disabled",
    });
    expect(baseline.noteRecall).toBeNull();
    expect(candidate.noteRecall).not.toBeNull();
    expect(candidate.model?.answerFromNotes).toBeTypeOf("function");
    expect(candidate.model?.version).toBe(baseline.model?.version);
    expect(paused.noteRecall).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    fetchSpy.mockRestore();
    await pool.end();
  }
});
