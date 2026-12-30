import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { configuration } from "../packages/memory/src/config";
import { createModel } from "../packages/memory/src";
import { fixtureModel, fixtureSources } from "@monolith/memory";

// No database and no network: every provider call below is a mocked fetch.
const env = {
  MEMORY_MODE: "remote",
  MODEL_API_KEY: "test-not-a-secret",
  MODEL_BASE_URL: "https://model.invalid/v1",
  EXTRACTION_MODEL: "test-extract",
  EMBEDDING_MODEL: "test-embed",
  EMBEDDING_DIMENSIONS: "32",
  MODEL_TIMEOUT_MS: "1000",
  MODEL_DAILY_TOKENS: "10000000",
  MODEL_DAILY_COST_MICROUSD: "100000000",
  MODEL_INPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "500000",
  MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "1000000",
  MODEL_OUTPUT_MICROUSD_PER_MILLION: "1000000",
  MODEL_EMBEDDING_MICROUSD_PER_MILLION: "1000000",
};
const source = {
  captureId: crypto.randomUUID(),
  capturedAt: new Date().toISOString(),
  originalText: fixtureSources[0],
  correction: null,
};
afterEach(() => vi.restoreAllMocks());

/** Run one extraction against a mocked provider and return the parsed request body. */
async function sentBody(
  settings: Record<string, string | undefined>,
  reply: object = { choices: [{ message: { content: '{"candidates":[]}' } }] },
) {
  // Since Vitest 4, vi.spyOn returns the existing spy and its calls accumulate, so restore first:
  // each call then starts from a fresh fetch spy and the call-count assertions stay per call.
  vi.restoreAllMocks();
  const mock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        usage: { prompt_tokens: 10, completion_tokens: 10 },
        ...reply,
      }),
    ),
  );
  await createModel({ ...env, ...settings })!.extract("owner", source);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(String(mock.mock.calls[0][0])).toBe(
    "https://model.invalid/v1/chat/completions",
  );
  return JSON.parse(String(mock.mock.calls[0][1]!.body));
}

test("defaults send medium effort and the documented 8,192-token output cap", async () => {
  const body = await sentBody({});
  expect(body.reasoning_effort).toBe("medium");
  expect(body.max_completion_tokens).toBe(8192);
  expect(body.model).toBe("test-extract");
  expect(body.response_format).toEqual({ type: "json_object" });
});
test("configured effort and output cap reach the request", async () => {
  const body = await sentBody({
    MODEL_REASONING_EFFORT: "high",
    MODEL_MAX_OUTPUT_TOKENS: "4096",
  });
  expect(body.reasoning_effort).toBe("high");
  expect(body.max_completion_tokens).toBe(4096);
});
test("every allowlisted effort is forwarded verbatim; omit sends no parameter", async () => {
  for (const effort of ["none", "minimal", "low", "medium", "high", "xhigh"])
    expect(
      (await sentBody({ MODEL_REASONING_EFFORT: effort })).reasoning_effort,
    ).toBe(effort);
  const body = await sentBody({ MODEL_REASONING_EFFORT: "omit" });
  expect("reasoning_effort" in body).toBe(false);
  expect(body.max_completion_tokens).toBe(8192);
});
test("embedding requests never carry extraction-only parameters", async () => {
  const mock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        data: [{ index: 0, embedding: new Array(32).fill(0) }],
        usage: { prompt_tokens: 3 },
      }),
    ),
  );
  await createModel(env)!.embed("owner", ["x"]);
  expect(String(mock.mock.calls[0][0])).toBe(
    "https://model.invalid/v1/embeddings",
  );
  const body = JSON.parse(String(mock.mock.calls[0][1]!.body));
  expect(body).toEqual({
    model: "test-embed",
    input: ["x"],
    dimensions: 32,
  });
});
test("effort and output cap are validated; nothing falls back silently", () => {
  for (const bad of ["", " ", "Medium", " low", "extreme", "0", "OMIT"])
    expect(() =>
      configuration({ ...env, MODEL_REASONING_EFFORT: bad }),
    ).toThrow("Invalid model configuration: MODEL_REASONING_EFFORT");
  for (const bad of [
    "",
    " ",
    "255",
    "16001",
    "0",
    "-1",
    "1e3",
    "0x400",
    "8192.0",
    " 8192",
    "NaN",
  ])
    expect(() =>
      configuration({ ...env, MODEL_MAX_OUTPUT_TOKENS: bad }),
    ).toThrow("Invalid model configuration: MODEL_MAX_OUTPUT_TOKENS");
  expect(
    configuration({ ...env, MODEL_MAX_OUTPUT_TOKENS: "256" }),
  ).toMatchObject({ maxOutputTokens: 256 });
  expect(
    configuration({ ...env, MODEL_MAX_OUTPUT_TOKENS: "16000" }),
  ).toMatchObject({ maxOutputTokens: 16000 });
  expect(configuration(env)).toMatchObject({
    effort: "medium",
    maxOutputTokens: 8192,
  });
  expect(
    configuration({ ...env, MODEL_REASONING_EFFORT: "omit" }),
  ).toMatchObject({ effort: null });
});
test("monthly budget is optional for compatibility but cannot exceed USD 24", () => {
  expect(configuration(env)).toMatchObject({ monthlyCostMicroUsd: undefined });
  expect(
    configuration({ ...env, MODEL_MONTHLY_COST_MICROUSD: "24000000" }),
  ).toMatchObject({ monthlyCostMicroUsd: 24000000 });
  for (const value of ["0", "24000001", "-1", "1e3", "24000000.0"])
    expect(() =>
      configuration({ ...env, MODEL_MONTHLY_COST_MICROUSD: value }),
    ).toThrow("MODEL_MONTHLY_COST_MICROUSD");
});
test("cache writes require an explicit rate and malformed usage breakdowns fail closed", async () => {
  const missing: Record<string, string | undefined> = { ...env };
  delete missing.MODEL_CACHE_WRITE_MICROUSD_PER_MILLION;
  expect(() => configuration(missing)).toThrow(
    "MODEL_CACHE_WRITE_MICROUSD_PER_MILLION",
  );
  expect(() =>
    configuration({ ...env, MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "0" }),
  ).toThrow("MODEL_CACHE_WRITE_MICROUSD_PER_MILLION");
  const mock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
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
  const result = await createModel({
    ...env,
    MODEL_INPUT_MICROUSD_PER_MILLION: "2000000",
    MODEL_CACHED_INPUT_MICROUSD_PER_MILLION: "100000",
    MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "2500000",
    MODEL_OUTPUT_MICROUSD_PER_MILLION: "10000000",
  })!.extract("owner", source);
  expect(result.usage).toMatchObject({
    inputTokens: 3000,
    cachedInputTokens: 0,
    cacheWriteTokens: 2048,
    outputTokens: 100,
    costMicrousd: 8024,
  });
  mock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"candidates":[]}' } }],
        usage: {
          prompt_tokens: 3000,
          completion_tokens: 100,
          prompt_tokens_details: {
            cached_tokens: 1000,
            cache_write_tokens: 2048,
          },
        },
      }),
    ),
  );
  await expect(
    createModel({
      ...env,
      MODEL_INPUT_MICROUSD_PER_MILLION: "2000000",
      MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "2500000",
    })!.extract("owner", source),
  ).rejects.toThrow("invalid_model_usage");
  mock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"candidates":[]}' } }],
        usage: {
          prompt_tokens: 3000,
          completion_tokens: 100,
          prompt_tokens_details: { cached_tokens: null, cache_write_tokens: 0 },
        },
      }),
    ),
  );
  await expect(createModel(env)!.extract("owner", source)).rejects.toThrow(
    "invalid_model_usage",
  );
});

test("missing cached-input rate conservatively uses the uncached-input rate", () => {
  const legacy: Record<string, string | undefined> = { ...env };
  delete legacy.MODEL_CACHED_INPUT_MICROUSD_PER_MILLION;
  expect(configuration(legacy)).toMatchObject({ cachedInputPrice: 1000000 });
});
test("invalid effort or cap stops model construction before any provider call", () => {
  const mock = vi.spyOn(globalThis, "fetch");
  expect(() =>
    createModel({ ...env, MODEL_REASONING_EFFORT: "extreme" }),
  ).toThrow();
  expect(() => createModel({ ...env, MODEL_MAX_OUTPUT_TOKENS: "9" })).toThrow();
  expect(mock).not.toHaveBeenCalled();
});
test("disabled and fixture modes ignore the new settings and never call fetch", () => {
  const mock = vi.spyOn(globalThis, "fetch");
  expect(
    createModel({ MODEL_REASONING_EFFORT: "extreme", MEMORY_MODE: "disabled" }),
  ).toBeNull();
  expect(
    createModel({ MODEL_REASONING_EFFORT: "extreme", MEMORY_MODE: "fixture" })
      ?.mode,
  ).toBe("fixture");
  expect(mock).not.toHaveBeenCalled();
});
test("effort is part of the processing version; the output cap is not", () => {
  const version = (settings: Record<string, string> = {}) =>
    createModel({ ...env, ...settings })!.version;
  const base = "extract-v8:test-extract:test-embed:32";
  expect(version()).toBe(`${base}:effort=medium`);
  expect(version({ MODEL_REASONING_EFFORT: "high" })).toBe(
    `${base}:effort=high`,
  );
  expect(version({ MODEL_REASONING_EFFORT: "omit" })).toBe(
    `${base}:effort=provider-default`,
  );
  expect(version({ MODEL_MAX_OUTPUT_TOKENS: "2048" })).toBe(version());
  expect(fixtureModel().version).not.toContain("effort");
});
test("a changed effort needs explicit compatibility; same-effort v7 and pre-effort jobs drain by default", () => {
  const model = createModel(env)!;
  expect(model.compatibleVersions).toEqual([
    "extract-v7:test-extract:test-embed:32:effort=medium",
    "extract-v7:test-extract:test-embed:32",
    "extract-v6:test-extract:test-embed:32",
    "extract-v5:test-extract:test-embed:32",
    "extract-v4:test-extract:test-embed:32",
  ]);
  // A different effort is deliberately NOT adopted until the operator lists it.
  expect(model.compatibleVersions).not.toContain(
    createModel({ ...env, MODEL_REASONING_EFFORT: "high" })!.version,
  );
  expect(model.compatibleVersions).not.toContain(
    "extract-v7:test-extract:test-embed:32:effort=high",
  );
  expect(
    createModel({ ...env, MODEL_REASONING_EFFORT: "omit" })!.compatibleVersions,
  ).toContain("extract-v7:test-extract:test-embed:32:effort=provider-default");
  // Other models are never adopted by default.
  expect(
    createModel({ ...env, EXTRACTION_MODEL: "other" })!.compatibleVersions,
  ).not.toContain(model.version);
});
test("a response cut off by the output cap fails with a content-free code", async () => {
  await expect(
    sentBody(
      {},
      {
        choices: [{ finish_reason: "length", message: { content: "" } }],
      },
    ),
  ).rejects.toThrow("model_output_truncated");
});

const local = {
  ...env,
  MODEL_API_KEY: undefined,
  MODEL_LOCAL: "true",
  MODEL_BASE_URL: "http://127.0.0.1:1/v1",
  EMBEDDING_BASE_URL: "http://127.0.0.1:2/v1",
  MODEL_TIMEOUT_MS: "120000",
};
const embedded = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          data: [{ index: 0, embedding: new Array(32).fill(1) }],
          usage: { prompt_tokens: 1 },
        }),
      ),
  );

test("a local provider is loopback only and opt-in", () => {
  expect(createModel(local)).not.toBeNull();
  for (const [key, value] of [
    ["MODEL_LOCAL", "1"],
    ["MODEL_BASE_URL", "http://192.168.1.2/v1"],
    ["MODEL_BASE_URL", "https://api.example.com/v1"],
    ["EMBEDDING_BASE_URL", "http://example.com/v1"],
    ["MODEL_TIMEOUT_MS", "120001"],
    ["EMBEDDING_QUERY_PREFIX", "x".repeat(101)],
  ])
    expect(() => createModel({ ...local, [key!]: value })).toThrow();
  expect(() => createModel({ ...local, MODEL_LOCAL: undefined })).toThrow();
});

test("embedding prefixes follow the role and are part of the model identity", async () => {
  const fetched = embedded();
  const sent = () => JSON.parse(String(fetched.mock.calls.at(-1)![1]!.body));
  const plain = createModel(local)!;
  expect(plain.embeddingModel).toBe("test-embed");
  await plain.embed("owner", ["a"], "query");
  expect(sent()).toEqual({
    model: "test-embed",
    input: ["a"],
    dimensions: 32,
  });
  const prefixed = createModel({
    ...local,
    EMBEDDING_QUERY_PREFIX: "search_query: ",
    EMBEDDING_DOCUMENT_PREFIX: "search_document: ",
  })!;
  expect(prefixed.embeddingModel).toMatch(/^test-embed~p[0-9a-f]{8}$/);
  expect(prefixed.version).toContain(prefixed.embeddingModel);
  for (const role of ["query", "document"] as const) {
    await prefixed.embed("owner", ["a"], role);
    expect(sent()).toMatchObject({
      model: "test-embed",
      input: [`search_${role}: a`],
    });
  }
});

test("the model key is not sent to another origin's embedding server", async () => {
  const fetched = embedded();
  const keyed = { ...local, MODEL_API_KEY: "model-key" };
  for (const extra of [
    { EMBEDDING_BASE_URL: undefined },
    { EMBEDDING_BASE_URL: "http://127.0.0.1:1/other" },
    { EMBEDDING_BASE_URL: "http://127.0.0.1:2/v1" },
    { EMBEDDING_API_KEY: "embedding-key" },
  ])
    await createModel({ ...keyed, ...extra })!.embed("owner", ["a"]);
  expect(
    fetched.mock.calls.map(
      ([, init]) => (init!.headers as Record<string, string>).Authorization,
    ),
  ).toEqual([
    "Bearer model-key",
    "Bearer model-key",
    undefined,
    "Bearer embedding-key",
  ]);
});

test("a local provider is a literal loopback address, with no environment proxy", () => {
  const local = {
    ...env,
    MODEL_LOCAL: "true",
    MODEL_BASE_URL: "http://127.0.0.1:1/v1",
  };
  expect(configuration(local)).toMatchObject({ local: true });
  expect(
    configuration({ ...local, MODEL_BASE_URL: "http://[::1]:1/v1" }),
  ).toMatchObject({ local: true });
  for (const change of [
    { MODEL_BASE_URL: "http://localhost:1/v1" },
    { EMBEDDING_BASE_URL: "http://localhost:2/v1" },
    { NODE_USE_ENV_PROXY: "1" },
    { NODE_OPTIONS: "--max-old-space-size=512 --use-env-proxy" },
  ])
    expect(() => configuration({ ...local, ...change })).toThrow(
      /configuration/u,
    );
  process.execArgv.push("--use-env-proxy");
  try {
    expect(() => configuration(local)).toThrow(/proxy/u);
  } finally {
    process.execArgv.pop();
  }
  expect(configuration({ ...env, NODE_USE_ENV_PROXY: "1" })).toMatchObject({
    local: false,
  });
});

test("the personal launcher clears every local provider setting", () => {
  const script = readFileSync("infra/personal/personal.ps1", "utf8");
  const cleared = /foreach \(\$name in @\(([^)]*)\)\) \{ Remove-Item/u.exec(
    script,
  )![1]!;
  for (const name of [
    "MODEL_LOCAL",
    "EMBEDDING_BASE_URL",
    "EMBEDDING_API_KEY",
    "EMBEDDING_QUERY_PREFIX",
    "EMBEDDING_DOCUMENT_PREFIX",
    "RECALL_PASSAGE_ANSWERS",
  ])
    expect(cleared).toContain(`'${name}'`);
  expect(
    readFileSync("packages/db/migrations/021_note_index_attempts.sql", "utf8"),
  ).not.toContain("IF NOT EXISTS");
});

test("multi-hop synthesis requires a separate explicit opt-in", () => {
  const standard = createModel(env)!;
  expect(standard.expandSearch).toBeUndefined();
  expect(standard.answerPassages).toBeUndefined();
  const notes = createModel({ ...env, RECALL_NOTE_ANSWERS: "true" })!;
  expect(notes.answerFromNotes).toBeTypeOf("function");
  expect(notes.answerPassages).toBeUndefined();
  const enabled = { ...env, RECALL_PASSAGE_ANSWERS: "true" };
  const passages = createModel(enabled)!;
  expect(passages.answerPassages).toBeTypeOf("function");
  expect(passages.expandSearch).toBeTypeOf("function");
  expect(passages.answerFromNotes).toBeUndefined();
  expect(() =>
    createModel({ ...enabled, RECALL_NOTE_ANSWERS: "true" }),
  ).toThrow(/Choose either/);
  expect(() =>
    createModel({ ...env, RECALL_PASSAGE_ANSWERS: "invalid" }),
  ).toThrow(/RECALL_PASSAGE_ANSWERS/);
});
