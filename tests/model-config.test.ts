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

test("a provider that refuses token probabilities is asked for them once", async () => {
  const bodies: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init!.body));
    bodies.push(body);
    return "logprobs" in body
      ? new Response('{"error":"logprobs is not supported"}', { status: 400 })
      : new Response(
          JSON.stringify({
            usage: { prompt_tokens: 10, completion_tokens: 2 },
            choices: [
              {
                finish_reason: "stop",
                message: { content: '{"supported":"yes"}' },
              },
            ],
          }),
        );
  });
  const model = createModel({
    ...env,
    MODEL_LOCAL: "true",
    MODEL_BASE_URL: "http://127.0.0.1:1/v1",
    EMBEDDING_BASE_URL: "http://127.0.0.1:1/v1",
  })!;
  const ask = () => model.checkPair!("owner", { left: "a", right: "b" });
  // The refused call is made again without them: a failed check would drop the connection.
  await expect(ask()).resolves.toMatchObject({ p: 1 });
  await expect(ask()).resolves.toMatchObject({ p: 1 });
  expect(bodies.map((body) => "logprobs" in body)).toEqual([
    true,
    false,
    false,
  ]);
});

test("a 400 about something else leaves token probabilities on", async () => {
  const bodies: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    bodies.push(JSON.parse(String(init!.body)));
    return new Response('{"error":"context too long"}', { status: 400 });
  });
  const model = createModel({
    ...env,
    MODEL_LOCAL: "true",
    MODEL_BASE_URL: "http://127.0.0.1:1/v1",
    EMBEDDING_BASE_URL: "http://127.0.0.1:1/v1",
  })!;
  const ask = () => model.checkPair!("owner", { left: "a", right: "b" });
  await expect(ask()).rejects.toThrow();
  await expect(ask()).rejects.toThrow();
  expect(bodies.map((body) => "logprobs" in body)).toEqual([true, true]);
});

test("a hosted reasoning model is asked for little reasoning, with room for it", async () => {
  const bodies: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    bodies.push(JSON.parse(String(init!.body)));
    return new Response(
      JSON.stringify({
        usage: { prompt_tokens: 10, completion_tokens: 2 },
        choices: [
          { finish_reason: "stop", message: { content: '{"notes":[1]}' } },
        ],
      }),
    );
  });
  const model = createModel({
    ...env,
    RECALL_NOTE_ANSWERS: "true",
    ANSWER_REASONING_EFFORT: "medium",
  })!;
  await model.gatherNotes!("owner", {
    question: "q",
    found: [],
    notes: [{ day: "2026-03-05", text: "t" }],
  });
  expect(bodies[0]).toMatchObject({
    reasoning_effort: "low",
    max_completion_tokens: 1560,
  });
  expect(model.gatherConcurrency).toBe(8);
});
