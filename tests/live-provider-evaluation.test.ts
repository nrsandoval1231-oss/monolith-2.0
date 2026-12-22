import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Pool } from "pg";

const fake = vi.hoisted(() => ({
  captures: new Map<string, any>(),
  deletedKeys: new Set<string>(),
  createdInputs: [] as Array<Record<string, unknown>>,
  deletedIds: [] as string[],
}));

vi.mock("../packages/db/src/captures", () => ({
  CaptureRepository: class {
    async get(owner: string, id: string) {
      return owner === "live-evaluation-20261218"
        ? (fake.captures.get(id) ?? null)
        : null;
    }
    async create(owner: string, input: any) {
      if (owner !== "live-evaluation-20261218")
        throw new Error("owner_mismatch");
      fake.createdInputs.push(input);
      const prior = [...fake.captures.values()].find(
        (capture) => capture.idempotencyKey === input.idempotencyKey,
      );
      const capture = prior ?? {
        id: "73000000-0000-4000-8000-000000000001",
        originalText: input.originalText,
        capturedAt: input.capturedAt,
        idempotencyKey: input.idempotencyKey,
        source: "web",
        state: "queued",
      };
      fake.captures.set(capture.id, capture);
      return { capture, created: !prior };
    }
  },
}));

vi.mock("../packages/db/src/lifecycle", () => ({
  LifecycleRepository: class {
    async submissionDeleted(_owner: string, key: string) {
      return fake.deletedKeys.has(key);
    }
    async delete(_owner: string, id: string) {
      fake.deletedIds.push(id);
      fake.captures.delete(id);
      return { activeDataDeleted: true };
    }
  },
}));

import { runLiveProviderEvaluation } from "./live-provider-evaluation";

const corpusPath = "tests/evidence/launch-audit/live-acceptance-corpus.json";
const corpus = JSON.parse(await readFile(corpusPath, "utf8"));
const memory = corpus.memories[0];
const key = "123e4567-e89b-42d3-a456-426614174000";
const captureId = "73000000-0000-4000-8000-000000000001";
const generatedFiles: string[] = [];

function approvedEnv() {
  return {
    LIVE_EVALUATION_APPROVED: "true",
    LIVE_EVALUATION_BUDGET_MICROUSD: "20000000",
    MEMORY_MODE: "remote",
    MODEL_API_KEY: "test-secret-never-used-for-network",
    MODEL_BASE_URL: "https://api.openai.com/v1",
    EXTRACTION_MODEL: "gpt-6.2-astra",
    EMBEDDING_MODEL: "text-embedding-3-small",
    EMBEDDING_DIMENSIONS: "1536",
    MODEL_REASONING_EFFORT: "medium",
    MODEL_TIMEOUT_MS: "30000",
    MODEL_INPUT_MICROUSD_PER_MILLION: "8000000",
    MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "10000000",
    MODEL_OUTPUT_MICROUSD_PER_MILLION: "40000000",
    MODEL_EMBEDDING_MICROUSD_PER_MILLION: "20000",
    MODEL_DAILY_TOKENS: "10000000",
    MODEL_DAILY_COST_MICROUSD: "100000000",
  };
}

function fakePool() {
  return {
    options: { max: 4 },
    async query(sql: string) {
      if (sql.includes("current_database"))
        return { rows: [{ name: "monolith_activation_staging" }] };
      if (sql.includes("github_auth_states"))
        return { rowCount: 1, rows: [{}] };
      if (sql.includes("pg_try_advisory_lock"))
        return { rows: [{ locked: true }] };
      if (sql.includes("accounted_cost"))
        return { rows: [{ accounted_cost: "0", costs_valid: true }] };
      if (sql.includes("SELECT EXISTS"))
        return { rows: [{ captures: false, tombstones: false, usage: false }] };
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        async query() {
          return { rows: [{ locked: true }], rowCount: 1 };
        },
        release() {},
      };
    },
  } as unknown as Pool;
}

async function makePaths(label: string) {
  await mkdir(".tmp/live-provider-tests", { recursive: true });
  const paths = {
    statePath: `.tmp/live-provider-tests/${label}-state.json`,
    reportPath: `.tmp/live-provider-tests/${label}-report.json`,
  };
  generatedFiles.push(paths.statePath, paths.reportPath);
  await rm(paths.reportPath, { force: true });
  return paths;
}

async function seedState(path: string, captureCheckpoint: boolean) {
  const input = {
    originalText: memory.originalText,
    capturedAt: memory.capturedAt,
    idempotencyKey: key,
  };
  const state = {
    schemaVersion: 1,
    owner: "live-evaluation-20261218",
    generation: 1,
    status: "in_progress",
    entries: {
      M01: {
        idempotencyKey: key,
        input,
        ...(captureCheckpoint ? { captureId } : {}),
      },
    },
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(state), "utf8");
  if (captureCheckpoint) {
    fake.captures.set(captureId, {
      id: captureId,
      ownerId: "live-evaluation-20261218",
      originalText: memory.originalText,
      capturedAt: memory.capturedAt,
      idempotencyKey: key,
      source: "web",
      state: "queued",
    });
  }
  return input;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  fake.captures.clear();
  fake.deletedKeys.clear();
  fake.createdInputs.length = 0;
  fake.deletedIds.length = 0;
  await Promise.all(
    generatedFiles.splice(0).map((path) => rm(path, { force: true })),
  );
});

describe("live provider evaluation recovery before provider processing", () => {
  it("reuses an existing checkpointed source and cleans it when provider preflight fails", async () => {
    const paths = await makePaths("checkpointed");
    await seedState(paths.statePath, true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 401 })),
    );

    const report = await runLiveProviderEvaluation({
      pool: fakePool(),
      env: approvedEnv(),
      ...paths,
      corpusPath,
    });

    expect(report.failureCode).toBe("provider_preflight_failed");
    expect(report.providerPreflightFailureStatus).toBe(401);
    expect(report.cleanup).toEqual({
      attempted: true,
      deleted: 1,
      failedCorpusIds: [],
    });
    expect(fake.deletedIds).toEqual([captureId]);
    expect(fake.createdInputs).toHaveLength(0);
    const saved = await readFile(paths.reportPath, "utf8");
    expect(saved).not.toContain("live-evaluation-20261218");
    expect(saved).not.toContain(key);
    await rm(paths.statePath, { force: true });
    await rm(paths.reportPath, { force: true });
  });

  it("replays the persisted key to recover a commit missing its capture ID checkpoint", async () => {
    const paths = await makePaths("missing-id");
    const input = await seedState(paths.statePath, false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 401 })),
    );

    const report = await runLiveProviderEvaluation({
      pool: fakePool(),
      env: approvedEnv(),
      ...paths,
      corpusPath,
    });

    expect(report.failureCode).toBe("provider_preflight_failed");
    expect(report.providerPreflightFailureStatus).toBe(401);
    expect(fake.createdInputs).toHaveLength(1);
    expect(fake.createdInputs[0]).toEqual(input);
    expect(fake.deletedIds).toEqual([captureId]);
    expect(report.cleanup).toEqual({
      attempted: true,
      deleted: 1,
      failedCorpusIds: [],
    });
    const savedState = JSON.parse(await readFile(paths.statePath, "utf8"));
    expect(savedState.entries.M01.idempotencyKey).toBe(key);
    expect(savedState.entries.M01.captureId).toBe(captureId);
    await rm(paths.statePath, { force: true });
    await rm(paths.reportPath, { force: true });
  });
});
