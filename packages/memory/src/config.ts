export type ModelEnv = Record<string, string | undefined>;
/** Parse an explicitly configured decimal integer; reject coercions that could disable budget limits. */
export function integer(env: ModelEnv, key: string, min: number, max: number) {
  const raw = env[key];
  const n = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw new Error(`Invalid model configuration: ${key}`);
  return n;
}
/** Validate opt-in model settings and prohibit synthetic fixture processing in production. */
export function configuration(env: ModelEnv) {
  if (!env.MEMORY_MODE || env.MEMORY_MODE === "disabled") return null;
  if (env.MEMORY_MODE === "fixture") {
    if (env.NODE_ENV === "production")
      throw new Error("Fixture model forbidden in production");
    return { mode: "fixture" as const };
  }
  if (env.MEMORY_MODE !== "remote") throw new Error("Invalid MEMORY_MODE");
  for (const key of [
    "MODEL_API_KEY",
    "MODEL_BASE_URL",
    "EXTRACTION_MODEL",
    "EMBEDDING_MODEL",
  ])
    if (!env[key]) throw new Error(`Missing model configuration: ${key}`);
  let url: URL;
  try {
    url = new URL(env.MODEL_BASE_URL!);
  } catch {
    throw new Error("Invalid model endpoint configuration");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid model endpoint configuration");
  const totalCostMicroUsd =
    env.MODEL_TOTAL_COST_MICROUSD === undefined
      ? undefined
      : integer(env, "MODEL_TOTAL_COST_MICROUSD", 1, 100000000);
  const inputPrice = integer(
    env,
    "MODEL_INPUT_MICROUSD_PER_MILLION",
    0,
    100000000,
  );
  const outputPrice = integer(
    env,
    "MODEL_OUTPUT_MICROUSD_PER_MILLION",
    0,
    100000000,
  );
  const embeddingPrice = integer(
    env,
    "MODEL_EMBEDDING_MICROUSD_PER_MILLION",
    0,
    100000000,
  );
  if (totalCostMicroUsd !== undefined) {
    for (const [key, value] of [
      ["MODEL_INPUT_MICROUSD_PER_MILLION", inputPrice],
      ["MODEL_OUTPUT_MICROUSD_PER_MILLION", outputPrice],
      ["MODEL_EMBEDDING_MICROUSD_PER_MILLION", embeddingPrice],
    ] as const)
      if (value === 0) throw new Error(`Invalid model configuration: ${key}`);
  }
  return {
    mode: "remote" as const,
    apiKey: env.MODEL_API_KEY!,
    base: url.href.replace(/\/$/, ""),
    model: env.EXTRACTION_MODEL!,
    embeddingModel: env.EMBEDDING_MODEL!,
    dimensions: integer(env, "EMBEDDING_DIMENSIONS", 1, 4096),
    timeout: integer(env, "MODEL_TIMEOUT_MS", 100, 30000),
    dailyTokens: integer(env, "MODEL_DAILY_TOKENS", 10000, 10000000),
    dailyCost: integer(env, "MODEL_DAILY_COST_MICROUSD", 1, 100000000),
    inputPrice,
    outputPrice,
    embeddingPrice,
    totalCostMicroUsd,
  };
}
