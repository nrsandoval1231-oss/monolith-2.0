import { expect, test, vi } from "vitest";
import type { OwnerModel, ProcessingSource } from "@monolith/contracts";
import type { Pool, PoolClient } from "pg";
import {
  evaluationSpendSql,
  readEvaluationSpend,
  wrapEvaluationBudget,
} from "./live-evaluation-budget";

const source: ProcessingSource = {
  captureId: "capture",
  capturedAt: "2026-11-17T00:00:00.000Z",
  originalText: "Synthetic request body for a fake model.",
  correction: null,
};

type FakeUsageRow = {
  status: "reserved" | "failed" | "completed";
  reserved_cost: number;
  cost_microusd: number | null;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  cache_write_tokens: number | null;
  output_tokens: number | null;
  embedding_tokens: number | null;
};

function setup(totalMicroUsd = 20) {
  const usageRows: FakeUsageRow[] = [];
  let locked = false;
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    statements.push({ sql, values });
    if (sql.includes("pg_advisory_lock(")) {
      locked = true;
      return { rows: [{ pg_advisory_lock: "" }] };
    }
    if (sql.includes("pg_advisory_unlock(")) {
      locked = false;
      return { rows: [{ unlocked: true }] };
    }
    if (!sql.includes("SUM(CASE WHEN status='completed'"))
      throw new Error("unexpected fake SQL");
    const [owner, inputPrice, cacheWritePrice, outputPrice, embeddingPrice] =
      values ?? [];
    expect(owner).toBe("alice");
    const costsValid = usageRows.every(
      (row) =>
        Number.isSafeInteger(row.reserved_cost) &&
        row.reserved_cost >= 0 &&
        (row.status !== "completed" ||
          (Number.isSafeInteger(row.cost_microusd) &&
            row.cost_microusd !== null &&
            row.cost_microusd >= 0 &&
            row.cost_microusd <= row.reserved_cost &&
            Number.isSafeInteger(row.input_tokens) &&
            row.input_tokens !== null &&
            row.input_tokens >= 0 &&
            Number.isSafeInteger(row.cached_input_tokens) &&
            row.cached_input_tokens !== null &&
            Number.isSafeInteger(row.cache_write_tokens) &&
            row.cache_write_tokens !== null &&
            row.cached_input_tokens + row.cache_write_tokens <=
              row.input_tokens &&
            Number.isSafeInteger(row.output_tokens) &&
            row.output_tokens !== null &&
            row.output_tokens >= 0 &&
            Number.isSafeInteger(row.embedding_tokens) &&
            row.embedding_tokens !== null &&
            row.embedding_tokens >= 0 &&
            row.cost_microusd ===
              Math.ceil(
                ((row.input_tokens -
                  row.cached_input_tokens -
                  row.cache_write_tokens) *
                  Number(inputPrice) +
                  row.cache_write_tokens * Number(cacheWritePrice) +
                  row.output_tokens * Number(outputPrice) +
                  row.embedding_tokens * Number(embeddingPrice)) /
                  1_000_000,
              ))),
    );
    const total = usageRows.reduce(
      (sum, row) =>
        sum +
        (row.status === "completed"
          ? (row.cost_microusd ?? 0)
          : row.reserved_cost),
      0,
    );
    return {
      rows: [
        {
          accounted_cost: costsValid ? String(total) : "0",
          costs_valid: costsValid,
        },
      ],
    };
  });
  const release = vi.fn();
  const client = { query, release } as unknown as PoolClient;
  const connect = vi.fn(async () => client);
  const pool = { connect, query } as unknown as Pool;
  const model: OwnerModel = {
    mode: "remote",
    model: "fake-model",
    embeddingModel: "fake-embedding",
    dimensions: 8,
    version: "fake-version",
    extract: vi.fn(async () => {
      expect(locked).toBe(true);
      const usage: FakeUsageRow = {
        status: "reserved" as const,
        reserved_cost: 20,
        cost_microusd: null,
        input_tokens: null,
        cached_input_tokens: null,
        cache_write_tokens: null,
        output_tokens: null,
        embedding_tokens: null,
      };
      usageRows.push(usage);
      usage.status = "completed";
      usage.cost_microusd = 1;
      usage.input_tokens = 100;
      usage.cached_input_tokens = 0;
      usage.cache_write_tokens = 0;
      usage.output_tokens = 100;
      usage.embedding_tokens = 0;
      return {
        candidates: [],
        usage: {
          inputTokens: 100,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 100,
          embeddingTokens: 0,
          costMicrousd: 1,
        },
      };
    }),
    embed: vi.fn(async () => {
      expect(locked).toBe(true);
      const usage: FakeUsageRow = {
        status: "reserved" as const,
        reserved_cost: 20,
        cost_microusd: null,
        input_tokens: null,
        cached_input_tokens: null,
        cache_write_tokens: null,
        output_tokens: null,
        embedding_tokens: null,
      };
      usageRows.push(usage);
      usage.status = "completed";
      usage.cost_microusd = 1;
      usage.input_tokens = 0;
      usage.cached_input_tokens = 0;
      usage.cache_write_tokens = 0;
      usage.output_tokens = 0;
      usage.embedding_tokens = 100;
      return {
        vectors: [],
        usage: {
          inputTokens: 0,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 0,
          embeddingTokens: 100,
          costMicrousd: 1,
        },
      };
    }),
  };
  const wrapped = wrapEvaluationBudget(model, {
    pool,
    owner: "alice",
    totalMicroUsd,
    inputPrice: 1_000,
    cacheWritePrice: 1000,
    outputPrice: 500,
    embeddingPrice: 250,
  });
  return {
    connect,
    query,
    release,
    statements,
    model,
    wrapped,
    isLocked: () => locked,
    getUsage: () => usageRows,
  };
}

test("credits completed actual cost without deleting the reservation ledger", async () => {
  const { wrapped, query, getUsage, isLocked, release } = setup(21);

  await wrapped.extract("alice", source);
  await wrapped.embed("alice", ["small"]);
  await expect(wrapped.extract("alice", source)).rejects.toThrow(
    "evaluation_budget_exceeded",
  );

  expect(getUsage()).toEqual([
    {
      status: "completed",
      reserved_cost: 20,
      cost_microusd: 1,
      input_tokens: 100,
      cached_input_tokens: 0,
      cache_write_tokens: 0,
      output_tokens: 100,
      embedding_tokens: 0,
    },
    {
      status: "completed",
      reserved_cost: 20,
      cost_microusd: 1,
      input_tokens: 0,
      cached_input_tokens: 0,
      cache_write_tokens: 0,
      output_tokens: 0,
      embedding_tokens: 100,
    },
  ]);
  expect(query).toHaveBeenCalledTimes(9);
  expect(isLocked()).toBe(false);
  expect(release).toHaveBeenCalledTimes(3);
});

test("checks all-date spend and token-derived cost under a distinct session lock", async () => {
  const { wrapped, statements, isLocked, model } = setup();
  await wrapped.extract("alice", source);

  const lock = statements.find(({ sql }) => sql.includes("pg_advisory_lock("));
  const usage = statements.find(({ sql }) =>
    sql.includes("SUM(CASE WHEN status='completed'"),
  );
  const unlock = statements.find(({ sql }) =>
    sql.includes("pg_advisory_unlock("),
  );
  expect(lock?.values).toEqual(["evaluation-budget:alice"]);
  expect(unlock?.values).toEqual(["evaluation-budget:alice"]);
  expect(usage?.values).toEqual(["alice", 1_000, 1_000, 500, 250]);
  expect(usage?.sql).toContain("THEN cost_microusd ELSE reserved_cost");
  expect(usage?.sql).toContain("cost_microusd<=reserved_cost");
  expect(usage?.sql).toContain(
    "reserved_cost IS NOT NULL AND reserved_cost>=0",
  );
  expect(usage?.sql).toContain("<=20000");
  expect(usage?.sql).toContain("WHERE owner_id=$1");
  expect(usage?.sql).not.toMatch(/date_trunc|created_at\s*[><=]/i);
  expect(lock?.values?.[0]).not.toBe("quota:alice");
  expect(model.extract).toHaveBeenCalledOnce();
  expect(isLocked()).toBe(false);
});

test("exports the same validated all-date spend for runner reporting", async () => {
  const { wrapped, query } = setup();
  await wrapped.extract("alice", source);

  expect(
    await readEvaluationSpend({ query } as unknown as Pool, "alice", {
      inputPrice: 1_000,
      cacheWritePrice: 1000,
      outputPrice: 500,
      embeddingPrice: 250,
    }),
  ).toBe(1n);
  expect(
    query.mock.calls.filter(([sql]) => sql === evaluationSpendSql),
  ).toHaveLength(2);
});

test("serializes parallel model calls so they cannot pass the same remaining budget", async () => {
  const { wrapped, model } = setup(20);

  const calls = await Promise.allSettled([
    wrapped.extract("alice", source),
    wrapped.extract("alice", source),
  ]);

  expect(calls.filter((call) => call.status === "fulfilled")).toHaveLength(1);
  expect(calls.filter((call) => call.status === "rejected")).toHaveLength(1);
  expect(model.extract).toHaveBeenCalledOnce();
});

test("does not query or call the model for a foreign owner", async () => {
  const { wrapped, model, connect } = setup();

  await expect(wrapped.extract("bob", source)).rejects.toThrow(
    "evaluation_budget_owner_mismatch",
  );
  expect(model.extract).not.toHaveBeenCalled();
  expect(connect).not.toHaveBeenCalled();
});

test("retains an underlying failed reservation while the session lock is held", async () => {
  const usageRows: FakeUsageRow[] = [];
  let locked = false;
  const client = {
    async query(sql: string) {
      if (sql.includes("pg_advisory_lock(")) {
        locked = true;
        return { rows: [{}] };
      }
      if (sql.includes("pg_advisory_unlock(")) {
        locked = false;
        return { rows: [{ unlocked: true }] };
      }
      const accounted = usageRows.reduce(
        (sum, row) =>
          sum +
          (row.status === "completed" ? row.cost_microusd! : row.reserved_cost),
        0,
      );
      return {
        rows: [{ accounted_cost: String(accounted), costs_valid: true }],
      };
    },
    release() {},
  } as unknown as PoolClient;
  const pool = { connect: async () => client } as unknown as Pool;
  const model: OwnerModel = {
    mode: "remote",
    model: "fake-model",
    embeddingModel: "fake-embedding",
    dimensions: 8,
    version: "fake-version",
    async extract() {
      expect(locked).toBe(true);
      // Fake the durable failed reservation retained by createOwnerModel.
      usageRows.push({
        status: "failed",
        reserved_cost: 20,
        cost_microusd: null,
        input_tokens: null,
        cached_input_tokens: null,
        cache_write_tokens: null,
        output_tokens: null,
        embedding_tokens: null,
      });
      throw new Error("fake provider failure");
    },
    async embed() {
      throw new Error("unexpected fake call");
    },
  };
  const wrapped = wrapEvaluationBudget(model, {
    pool,
    owner: "alice",
    totalMicroUsd: 20,
    inputPrice: 1_000,
    cacheWritePrice: 1000,
    outputPrice: 500,
    embeddingPrice: 250,
  });

  await expect(wrapped.extract("alice", source)).rejects.toThrow(
    "fake provider failure",
  );
  expect(locked).toBe(false);
  await expect(wrapped.extract("alice", source)).rejects.toThrow(
    "evaluation_budget_exceeded",
  );
  expect(usageRows).toEqual([
    {
      status: "failed",
      reserved_cost: 20,
      cost_microusd: null,
      input_tokens: null,
      cached_input_tokens: null,
      cache_write_tokens: null,
      output_tokens: null,
      embedding_tokens: null,
    },
  ]);
});

test("fails closed for missing or malformed persisted reservation totals", async () => {
  for (const result of [
    { rows: [] },
    { rows: [{ accounted_cost: "not-a-cost", costs_valid: true }] },
    { rows: [{ accounted_cost: "0", costs_valid: false }] },
    { rows: [{ accounted_cost: "0" }] },
  ]) {
    const pool = {
      async connect() {
        return {
          async query(sql: string) {
            if (sql.includes("pg_advisory_lock(")) return { rows: [{}] };
            if (sql.includes("pg_advisory_unlock("))
              return { rows: [{ unlocked: true }] };
            return result;
          },
          release() {},
        };
      },
    } as unknown as Pool;
    const model = setup().model;
    const wrapped = wrapEvaluationBudget(model, {
      pool,
      owner: "alice",
      totalMicroUsd: 20,
      inputPrice: 1_000,
      cacheWritePrice: 1_000,
      outputPrice: 500,
      embeddingPrice: 250,
    });
    await expect(wrapped.extract("alice", source)).rejects.toThrow(
      "evaluation_budget_unavailable",
    );
    expect(model.extract).not.toHaveBeenCalled();
  }
});

test("fails closed when the persisted budget query fails", async () => {
  const pool = {
    async connect() {
      return {
        async query(sql: string) {
          if (sql.includes("pg_advisory_lock(")) return { rows: [{}] };
          if (sql.includes("pg_advisory_unlock("))
            return { rows: [{ unlocked: true }] };
          throw new Error("private database details");
        },
        release() {},
      };
    },
  } as unknown as Pool;
  const model = setup().model;
  const wrapped = wrapEvaluationBudget(model, {
    pool,
    owner: "alice",
    totalMicroUsd: 20,
    inputPrice: 1_000,
    cacheWritePrice: 1000,
    outputPrice: 500,
    embeddingPrice: 250,
  });

  await expect(wrapped.extract("alice", source)).rejects.toThrow(
    "evaluation_budget_unavailable",
  );
  expect(model.extract).not.toHaveBeenCalled();
});

test("discards a connection when advisory lock acquisition is uncertain", async () => {
  const release = vi.fn();
  const pool = {
    async connect() {
      return {
        async query() {
          throw new Error("private connection failure");
        },
        release,
      };
    },
  } as unknown as Pool;
  const model = setup().model;
  const wrapped = wrapEvaluationBudget(model, {
    pool,
    owner: "alice",
    totalMicroUsd: 20,
    inputPrice: 1_000,
    cacheWritePrice: 1000,
    outputPrice: 500,
    embeddingPrice: 250,
  });

  await expect(wrapped.extract("alice", source)).rejects.toThrow(
    "evaluation_budget_unavailable",
  );
  expect(release).toHaveBeenCalledWith(
    expect.objectContaining({
      message: "evaluation_budget_lock_acquire_failed",
    }),
  );
  expect(model.extract).not.toHaveBeenCalled();
});

test.each([
  [0, 1, 1, 1],
  [-1, 1, 1, 1],
  [20, -1, 1, 1],
  [20, 0, 0, 0],
])("rejects invalid cap or rates %j", (cap, input, output, embedding) => {
  const { model } = setup();
  expect(() =>
    wrapEvaluationBudget(model, {
      pool: { connect: vi.fn() } as unknown as Pool,
      owner: "alice",
      totalMicroUsd: cap,
      inputPrice: input,
      cacheWritePrice: input,
      outputPrice: output,
      embeddingPrice: embedding,
    }),
  ).toThrow("evaluation_budget_invalid_configuration");
});
