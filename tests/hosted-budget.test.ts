import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import { configuration } from "@monolith/memory";
import { testDatabaseUrl, testPool } from "./db";
import {
  readEvaluationSpend,
  wrapEvaluationBudget,
} from "./live-evaluation-budget";
import { migrate } from "../packages/db/src/migrate";
import {
  createOwnerModel,
  getMonthlyModelUsage,
} from "../packages/db/src/model";

const pool = testPool();
const baseEnv = {
  MEMORY_MODE: "remote",
  MODEL_API_KEY: "test-not-a-secret",
  MODEL_BASE_URL: "https://model.invalid/v1",
  EXTRACTION_MODEL: "test",
  EMBEDDING_MODEL: "test",
  EMBEDDING_DIMENSIONS: "32",
  MODEL_TIMEOUT_MS: "1000",
  MODEL_DAILY_TOKENS: "100000",
  MODEL_DAILY_COST_MICROUSD: "100000",
  MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "500000",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1000000",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
};
const source = {
  captureId: crypto.randomUUID(),
  capturedAt: new Date().toISOString(),
  originalText: "A short synthetic note for budget testing.",
  correction: null,
};
const successfulResponse = () =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: '{"candidates":[]}' } }],
      usage: { prompt_tokens: 100, completion_tokens: 100 },
    }),
  );

beforeAll(() => migrate(pool));
beforeEach(async () => {
  await pool.query("TRUNCATE users CASCADE");
  await pool.query(
    "INSERT INTO users(id) VALUES('alice'),('bob'),('carol'),('dave')",
  );
});
afterAll(() => pool.end());

test.each(["input", "cached_input", "cache_write", "output", "embedding"])(
  "evaluation rejects a NULL %s snapshot alongside valid usage before calling the provider",
  async (price) => {
    const rates = {
      inputPrice: 1_000_000,
      cacheWritePrice: 1_000_000,
      outputPrice: 1_000_000,
      embeddingPrice: 1_000_000,
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => successfulResponse());
    try {
      const model = createOwnerModel(pool, baseEnv)!;
      const wrapped = wrapEvaluationBudget(model, {
        pool,
        owner: "alice",
        totalMicroUsd: 100_000,
        ...rates,
      });
      expect(await readEvaluationSpend(pool, "alice", rates)).toBe(0n);
      await wrapped.extract("alice", source);
      await wrapped.extract("alice", source);
      expect(await readEvaluationSpend(pool, "alice", rates)).toBe(400n);
      await pool.query(
        `UPDATE model_usage SET ${price}_price_microusd_per_million=NULL
         WHERE id=(SELECT id FROM model_usage WHERE owner_id='alice' AND cache_write_accounted LIMIT 1)`,
      );
      await expect(readEvaluationSpend(pool, "alice", rates)).rejects.toThrow(
        "evaluation_budget_unavailable",
      );
      await expect(wrapped.extract("alice", source)).rejects.toThrow(
        "evaluation_budget_unavailable",
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      fetchMock.mockRestore();
    }
  },
);

test("hosted cumulative cap is optional and requires positive cap and nonzero prices", () => {
  const withoutCap = configuration(baseEnv);
  expect(withoutCap?.mode).toBe("remote");
  if (withoutCap?.mode === "remote")
    expect(withoutCap.totalCostMicroUsd).toBeUndefined();

  expect(() =>
    configuration({ ...baseEnv, MODEL_TOTAL_COST_MICROUSD: "0" }),
  ).toThrow("MODEL_TOTAL_COST_MICROUSD");
  for (const key of [
    "MODEL_INPUT_MICROUSD_PER_MILLION",
    "MODEL_OUTPUT_MICROUSD_PER_MILLION",
    "MODEL_EMBEDDING_MICROUSD_PER_MILLION",
  ]) {
    expect(() =>
      configuration({
        ...baseEnv,
        MODEL_TOTAL_COST_MICROUSD: "20000000",
        [key]: "0",
      }),
    ).toThrow(key);
  }
});

test("monthly cap cannot exceed USD 24 and enforces month reservations across the UTC boundary", async () => {
  expect(() =>
    configuration({ ...baseEnv, MODEL_MONTHLY_COST_MICROUSD: "24000001" }),
  ).toThrow("MODEL_MONTHLY_COST_MICROUSD");
  await pool.query(
    `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,created_at)
     VALUES(gen_random_uuid(),'bob','extract','reserved',20000,24000000,date_trunc('month',now()) - interval '1 month' + interval '1 second')`,
  );
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_MONTHLY_COST_MICROUSD: "24000000",
    })!;
    await expect(model.extract("alice", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    const status = await getMonthlyModelUsage(pool);
    expect(status.limitMicroUsd).toBe("24000000");
    expect(status.spentMicroUsd).toBe("0");
    expect(status.reservedMicroUsd).toBe("24000000");
  } finally {
    fetchMock.mockRestore();
  }
});

test("monthly budget counts settled usage and permits at most one simultaneous last reservation", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_MONTHLY_COST_MICROUSD: "20000",
    })!;
    const results = await Promise.allSettled([
      model.extract("alice", source),
      model.extract("bob", source),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await getMonthlyModelUsage(pool)).spentMicroUsd).toBe("200");
    await expect(model.extract("carol", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
  } finally {
    fetchMock.mockRestore();
  }
});

test("monthly admission preserves populated pre-upgrade ledger amounts", async () => {
  await pool.query(
    `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,
       input_tokens,output_tokens,embedding_tokens,cost_microusd,cached_input_tokens,reasoning_tokens,
       input_price_microusd_per_million,output_price_microusd_per_million,
       embedding_price_microusd_per_million,cached_input_price_microusd_per_million,cache_write_tokens,cache_write_price_microusd_per_million)
     VALUES(gen_random_uuid(),'dave','extract','completed',20000,900,100,50,0,500,0,0,0,0,0,0,0,0),
           (gen_random_uuid(),'dave','extract','failed',20000,700,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`,
  );
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_MONTHLY_COST_MICROUSD: "100000",
    })!;
    await expect(model.extract("dave", source)).resolves.toMatchObject({
      candidates: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const status = await getMonthlyModelUsage(pool);
    expect(
      BigInt(status.spentMicroUsd) + BigInt(status.reservedMicroUsd),
    ).toBeGreaterThan(0n);
  } finally {
    fetchMock.mockRestore();
  }
});

test.each(["monthly", "lifetime"] as const)(
  "upgrade from migration 018 admits a four-rate in-flight reservation with %s budget after a month boundary",
  async (budgetKind) => {
    const legacyOwner = crypto.randomUUID();
    const databaseName = `budget018_${crypto.randomUUID().replaceAll("-", "")}_test`;
    const databaseAdmin = await pool.connect();
    const migration019 = await readFile(
      "packages/db/migrations/019_model_cache_write_accounting.sql",
      "utf8",
    );
    await databaseAdmin.query(`CREATE DATABASE ${databaseName}`);
    databaseAdmin.release();
    const databaseUrl = new URL(testDatabaseUrl);
    databaseUrl.pathname = `/${databaseName}`;
    const legacyPool = new Pool({ connectionString: databaseUrl.toString() });
    const migrations = await readdir("packages/db/migrations");
    try {
      for (const name of migrations
        .filter(
          (entry) =>
            /^\d{3}_.*\.sql$/u.test(entry) && Number(entry.slice(0, 3)) <= 18,
        )
        .sort())
        await legacyPool.query(
          await readFile(`packages/db/migrations/${name}`, "utf8"),
        );
      await legacyPool.query("INSERT INTO users(id) VALUES ($1)", [
        legacyOwner,
      ]);
      await legacyPool.query(
        `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,
           created_at,input_price_microusd_per_million,output_price_microusd_per_million,
           embedding_price_microusd_per_million,cached_input_price_microusd_per_million)
         VALUES (gen_random_uuid(),$1,'extract','reserved',20000,100,now()-interval '40 days',
           2000000,10000000,20000,100000),
           (gen_random_uuid(),$1,'extract','failed',20000,100,now()-interval '40 days',
           2000000,10000000,20000,100000)`,
        [legacyOwner],
      );
      await legacyPool.query(migration019);
      const historical = await legacyPool.query(
        "SELECT status,reserved_cost,cache_write_price_microusd_per_million,cache_write_accounted FROM model_usage WHERE owner_id=$1 ORDER BY status",
        [legacyOwner],
      );
      expect(historical.rows).toEqual([
        {
          status: "failed",
          reserved_cost: "100",
          cache_write_price_microusd_per_million: null,
          cache_write_accounted: false,
        },
        {
          status: "reserved",
          reserved_cost: "100",
          cache_write_price_microusd_per_million: null,
          cache_write_accounted: false,
        },
      ]);
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => successfulResponse());
      const blocked = createOwnerModel(legacyPool, {
        ...baseEnv,
        ...(budgetKind === "monthly"
          ? { MODEL_MONTHLY_COST_MICROUSD: "419999" }
          : { MODEL_TOTAL_COST_MICROUSD: "419999" }),
      })!;
      await expect(blocked.extract(legacyOwner, source)).rejects.toThrow(
        "model_quota_exceeded",
      );
      expect(fetchMock).not.toHaveBeenCalled();
      const admitted = createOwnerModel(legacyPool, {
        ...baseEnv,
        ...(budgetKind === "monthly"
          ? { MODEL_MONTHLY_COST_MICROUSD: "420000" }
          : { MODEL_TOTAL_COST_MICROUSD: "420000" }),
      })!;
      await expect(
        admitted.extract(legacyOwner, source),
      ).resolves.toMatchObject({ candidates: [] });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fetchMock.mockRestore();
    } finally {
      await legacyPool
        .query("DELETE FROM users WHERE id=$1", [legacyOwner])
        .catch(() => undefined);
      await legacyPool.end();
      const admin = await pool.connect();
      await admin.query(`DROP DATABASE ${databaseName}`);
      admin.release();
    }
  },
);

test("cache writes are reserved, settled, snapshotted and surfaced in monthly budget reporting", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"candidates":[]}' } }],
        usage: {
          prompt_tokens: 3000,
          completion_tokens: 100,
          prompt_tokens_details: { cached_tokens: 0, cache_write_tokens: 2048 },
        },
      }),
    ),
  );
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_INPUT_MICROUSD_PER_MILLION: "2000000",
      MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "100000",
      MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "2500000",
      MODEL_OUTPUT_MICROUSD_PER_MILLION: "10000000",
      MODEL_DAILY_COST_MICROUSD: "1000000",
      MODEL_MONTHLY_COST_MICROUSD: "24000000",
    })!;
    await model.extract("alice", source);
    const row = (
      await pool.query("SELECT * FROM model_usage WHERE owner_id='alice'")
    ).rows[0];
    expect(row).toMatchObject({
      input_tokens: 3000,
      cached_input_tokens: 0,
      cache_write_tokens: 2048,
      cache_write_price_microusd_per_million: 2500000,
      cost_microusd: "8024",
    });
    const status = await getMonthlyModelUsage(pool);
    expect(status).toMatchObject({
      cacheWriteTokens: "2048",
      cacheWriteSpentMicroUsd: "5120",
      spentMicroUsd: "8024",
    });
  } finally {
    fetchMock.mockRestore();
  }
});

test("monthly admission fails closed on partially populated price snapshots", async () => {
  await pool.query(
    `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,
       input_price_microusd_per_million)
     VALUES(gen_random_uuid(),'dave','extract','reserved',20000,20000,1000000)`,
  );
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_MONTHLY_COST_MICROUSD: "24000000",
    })!;
    await expect(model.extract("dave", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    fetchMock.mockRestore();
  }
});

test("cumulative spend counts completed ledger rows across owners and dates", async () => {
  await pool.query(
    `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,
       input_tokens,output_tokens,embedding_tokens,cost_microusd,created_at)
     SELECT gen_random_uuid(),
       CASE WHEN n % 2 = 0 THEN 'alice' ELSE 'bob' END,
       'extract','completed',20000,20000,
       CASE WHEN n = 295 THEN 1125 ELSE 1073 END,0,0,
       CASE WHEN n = 295 THEN 1125 ELSE 1073 END,
       now() - interval '30 days' - n * interval '1 hour'
     FROM generate_series(1,295) AS n`,
  );
  const ledger = await pool.query(
    "SELECT count(*)::int count, sum(cost_microusd)::bigint cost FROM model_usage",
  );
  expect(ledger.rows[0]).toMatchObject({ count: 295, cost: "316587" });
  // Simulate rows written before rate and detailed usage columns existed.
  await pool.query(
    "UPDATE model_usage SET cached_input_tokens=NULL, reasoning_tokens=NULL, input_price_microusd_per_million=NULL, output_price_microusd_per_million=NULL, embedding_price_microusd_per_million=NULL, cached_input_price_microusd_per_million=NULL WHERE owner_id IN ('alice','bob')",
  );

  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_TOTAL_COST_MICROUSD: "336586",
    })!;
    // Old historical spend plus this 20,000-microdollar reservation exceeds the cap by one.
    await expect(model.extract("alice", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const withinActualSpendCap = createOwnerModel(pool, {
      ...baseEnv,
      // The completed rows consume 316,587 actual microdollars, not
      // 5,900,000 reserved microdollars. This leaves exactly 20,000.
      MODEL_TOTAL_COST_MICROUSD: "336587",
    })!;
    await expect(
      withinActualSpendCap.extract("alice", source),
    ).resolves.toMatchObject({
      candidates: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    fetchMock.mockRestore();
  }
});

test("daily quota counts actual usage for completed rows and reservations only for reserved/failed rows", async () => {
  // 10 completed embeddings used 90 real tokens but reserved 20,000 each (200,000).
  await pool.query(
    `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,
       input_tokens,output_tokens,embedding_tokens,cost_microusd)
     SELECT gen_random_uuid(),'alice','embed','completed',20000,20000,0,0,9,9
     FROM generate_series(1,10)`,
  );
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, baseEnv)!;
    await expect(model.extract("alice", source)).resolves.toMatchObject({
      candidates: [],
    });
    // A completed row with missing actuals is untrusted: it keeps its full reservation.
    await pool.query(
      `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost)
       SELECT gen_random_uuid(),'carol','extract','completed',20000,20000 FROM generate_series(1,5)`,
    );
    await expect(model.extract("carol", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    // Cost dimension alone: tiny tokens, cost at the daily cost cap.
    await pool.query(
      `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,input_tokens,output_tokens,embedding_tokens,cost_microusd)
       VALUES (gen_random_uuid(),'dave','extract','completed',20000,20000,1,0,0,90000)`,
    );
    await expect(model.extract("dave", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    // Failed and in-flight reservations still count at their reserved size.
    await pool.query(
      `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost)
       VALUES (gen_random_uuid(),'bob','extract','failed',20000,20000),
              (gen_random_uuid(),'bob','extract','failed',20000,20000),
              (gen_random_uuid(),'bob','extract','failed',20000,20000),
              (gen_random_uuid(),'bob','extract','failed',20000,20000),
              (gen_random_uuid(),'bob','extract','reserved',20000,20000)`,
    );
    const before = fetchMock.mock.calls.length;
    await expect(model.extract("bob", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    expect(fetchMock.mock.calls.length).toBe(before);
  } finally {
    fetchMock.mockRestore();
  }
});

test("global reservations serialize competing owners before provider calls", async () => {
  const model = createOwnerModel(pool, {
    ...baseEnv,
    MODEL_TOTAL_COST_MICROUSD: "20000",
  })!;
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => successfulResponse());
  try {
    const results = await Promise.allSettled([
      model.extract("alice", source),
      model.extract("bob", source),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    const rejection = results.find((result) => result.status === "rejected");
    expect(rejection?.status === "rejected" && rejection.reason.message).toBe(
      "model_quota_exceeded",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const rows = await pool.query(
      "SELECT count(*)::int count FROM model_usage",
    );
    expect(rows.rows[0].count).toBe(1);
  } finally {
    fetchMock.mockRestore();
  }
});

test("failed provider reservations retain their full cumulative reserve", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("provider error", { status: 500 }))
    .mockImplementation(async () => successfulResponse());
  try {
    const model = createOwnerModel(pool, {
      ...baseEnv,
      MODEL_TOTAL_COST_MICROUSD: "20000",
    })!;
    await expect(model.extract("alice", source)).rejects.toThrow(
      "model_http_error",
    );
    const row = (
      await pool.query("SELECT * FROM model_usage WHERE owner_id='alice'")
    ).rows[0];
    expect(row).toMatchObject({
      status: "failed",
      reserved_tokens: 20000,
      reserved_cost: "20000",
      cost_microusd: null,
    });
    await expect(model.extract("bob", source)).rejects.toThrow(
      "model_quota_exceeded",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    fetchMock.mockRestore();
  }
});

test.each([
  ["stored cost above its reservation", 20000, 50, 10, 0, 0, 51],
  ["missing input token count", 20000, 20000, null, 0, 0, 0],
  ["negative input token count", 20000, 20000, -1, 0, 0, 0],
  [
    "total actual tokens above the 20K usage bound",
    30000,
    30000,
    20001,
    0,
    0,
    20001,
  ],
  [
    "recomputed pinned-rate cost above its reservation",
    20000,
    60,
    100,
    0,
    0,
    50,
  ],
])(
  "malformed completed accounting (%s) fails closed before a hosted provider call",
  async (
    _label,
    reservedTokens,
    reservedCost,
    inputTokens,
    outputTokens,
    embeddingTokens,
    storedCost,
  ) => {
    await pool.query(
      `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,
         input_tokens,output_tokens,embedding_tokens,cost_microusd,created_at,
         cached_input_tokens,reasoning_tokens,input_price_microusd_per_million,
         output_price_microusd_per_million,embedding_price_microusd_per_million,
         cached_input_price_microusd_per_million,cache_write_tokens,cache_write_price_microusd_per_million,cache_write_accounted)
       VALUES(gen_random_uuid(),'bob','extract','completed',$1,$2,$3,$4,$5,$6,now()-interval '40 days',0,0,1000000,1000000,1000000,500000,0,1000000,true)`,
      [
        reservedTokens,
        reservedCost,
        inputTokens,
        outputTokens,
        embeddingTokens,
        storedCost,
      ],
    );
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => successfulResponse());
    try {
      const model = createOwnerModel(pool, {
        ...baseEnv,
        MODEL_TOTAL_COST_MICROUSD: "20000000",
      })!;
      await expect(model.extract("alice", source)).rejects.toThrow(
        "model_quota_exceeded",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  },
);

test.each(["reserved", "failed"])(
  "%s rows with an underfunded historical reserve still consume the pinned maximum",
  async (status) => {
    await pool.query(
      `INSERT INTO model_usage(id,owner_id,operation,status,reserved_tokens,reserved_cost,created_at)
     VALUES(gen_random_uuid(),'bob','extract',$1,20000,1,now()-interval '2 days')`,
      [status],
    );
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => successfulResponse());
    try {
      const model = createOwnerModel(pool, {
        ...baseEnv,
        MODEL_TOTAL_COST_MICROUSD: "39999",
      })!;
      await expect(model.extract("alice", source)).rejects.toThrow(
        "model_quota_exceeded",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  },
);
