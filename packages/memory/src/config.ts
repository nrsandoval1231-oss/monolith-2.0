export type ModelEnv = Record<string, string | undefined>;
/** Parse an explicitly configured decimal integer; reject coercions that could disable budget limits. */
export function integer(env: ModelEnv, key: string, min: number, max: number) {
  const raw = env[key];
  const n = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw new Error(`Invalid model configuration: ${key}`);
  return n;
}
/** Values forwarded as `reasoning_effort`. "omit" sends no parameter, for providers that reject it. */
export const REASONING_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "omit",
] as const;
/** Extraction output cap (reasoning tokens count toward it on reasoning models). */
export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;
/** Optional setting: unset means the documented default; any other value must validate. */
function optional<T>(
  env: ModelEnv,
  key: string,
  parse: (raw: string) => T,
  fallback: T,
) {
  const raw = env[key];
  return raw === undefined ? fallback : parse(raw);
}
/** An opt-in switch: unset or "false" is off, "true" is on, anything else is a mistake. */
function flag(env: ModelEnv, key: string) {
  const raw = env[key];
  if (raw === undefined || raw === "false") return false;
  if (raw === "true") return true;
  throw new Error(`Invalid model configuration: ${key}`);
}
/** Literal addresses only: a name such as localhost can be made to resolve elsewhere. */
const LOOPBACK = ["127.0.0.1", "[::1]"];
/** Remote providers require HTTPS. A local provider must be on loopback, where plain HTTP is allowed. */
function endpoint(raw: string, local: boolean) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid model endpoint configuration");
  }
  if (
    (local
      ? !["http:", "https:"].includes(url.protocol) ||
        !LOOPBACK.includes(url.hostname)
      : url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid model endpoint configuration");
  return url.href.replace(/\/$/, "");
}
/** Text the embedding model expects before an input. Unset means none. */
function prefix(env: ModelEnv, key: string) {
  const raw = env[key] ?? "";
  if (raw.length > 100) throw new Error(`Invalid model configuration: ${key}`);
  return raw;
}
/**
 * Stored vectors are identified by the model name. Prefixes change the vectors, so they are part of
 * that identity (FNV-1a of the pair); without prefixes it is the model name alone.
 */
function embeddingIdentity(name: string, query: string, document: string) {
  if (!query && !document) return name;
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify([query, document]))
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  return `${name}~p${hash.toString(16).padStart(8, "0")}`;
}
function reasoningEffort(env: ModelEnv, key: string, fallback: string | null) {
  return optional<string | null>(
    env,
    key,
    (raw) => {
      if (!(REASONING_EFFORTS as readonly string[]).includes(raw))
        throw new Error(`Invalid model configuration: ${key}`);
      return raw === "omit" ? null : raw;
    },
    fallback,
  );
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
  const local = flag(env, "MODEL_LOCAL");
  // Note answers are opt-in and off by default.
  const noteAnswers = flag(env, "RECALL_NOTE_ANSWERS");
  // Multi-hop synthesis may send several batches of note passages to the configured provider.
  const passageAnswers = flag(env, "RECALL_PASSAGE_ANSWERS");
  const evidenceMultiHop =
    noteAnswers && flag(env, "RECALL_EVIDENCE_MULTI_HOP");
  if (noteAnswers && passageAnswers)
    throw new Error(
      "Choose either RECALL_NOTE_ANSWERS or RECALL_PASSAGE_ANSWERS",
    );
  // Node can send fetch through an environment proxy, which would carry notes off this machine.
  if (
    local &&
    (env.NODE_USE_ENV_PROXY ||
      env.NODE_OPTIONS?.includes("--use-env-proxy") ||
      globalThis.process?.execArgv?.includes("--use-env-proxy"))
  )
    throw new Error("Invalid model configuration: MODEL_LOCAL with a proxy");
  for (const key of [
    // A local server needs no credential.
    ...(local ? [] : ["MODEL_API_KEY"]),
    "MODEL_BASE_URL",
    "EXTRACTION_MODEL",
    "EMBEDDING_MODEL",
  ])
    if (!env[key]) throw new Error(`Missing model configuration: ${key}`);
  const base = endpoint(env.MODEL_BASE_URL!, local);
  const embeddingBase = optional(
    env,
    "EMBEDDING_BASE_URL",
    (raw) => endpoint(raw, local),
    base,
  );
  const totalCostMicroUsd =
    env.MODEL_TOTAL_COST_MICROUSD === undefined
      ? undefined
      : integer(env, "MODEL_TOTAL_COST_MICROUSD", 1, 100000000);
  // Optional for compatibility with existing deployments. The private alpha
  // can set a stricter calendar-month cap, but no runtime can raise USD 24.
  const monthlyCostMicroUsd =
    env.MODEL_MONTHLY_COST_MICROUSD === undefined
      ? undefined
      : integer(env, "MODEL_MONTHLY_COST_MICROUSD", 1, 24000000);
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
  // Older deployments have no cache-rate setting. Pricing cached input at
  // the uncached input rate is conservative and preserves compatibility.
  const cachedInputPrice =
    env.MODEL_CACHED_INPUT_MICROUSD_PER_MILLION === undefined
      ? inputPrice
      : integer(env, "MODEL_CACHED_INPUT_MICROUSD_PER_MILLION", 0, 100000000);
  // Require a write rate so a provider-reported cache write cannot be silently
  // undercounted in reservations or settlement.
  const cacheWritePrice = integer(
    env,
    "MODEL_CACHE_WRITE_MICROUSD_PER_MILLION",
    0,
    100000000,
  );
  if (cacheWritePrice === 0 && !local)
    throw new Error(
      "Invalid model configuration: MODEL_CACHE_WRITE_MICROUSD_PER_MILLION",
    );
  if (totalCostMicroUsd !== undefined || monthlyCostMicroUsd !== undefined) {
    for (const [key, value] of [
      ["MODEL_INPUT_MICROUSD_PER_MILLION", inputPrice],
      ["MODEL_OUTPUT_MICROUSD_PER_MILLION", outputPrice],
      ["MODEL_EMBEDDING_MICROUSD_PER_MILLION", embeddingPrice],
      ["MODEL_CACHED_INPUT_MICROUSD_PER_MILLION", cachedInputPrice],
      ["MODEL_CACHE_WRITE_MICROUSD_PER_MILLION", cacheWritePrice],
    ] as const)
      if (value === 0) throw new Error(`Invalid model configuration: ${key}`);
  }
  const queryPrefix = prefix(env, "EMBEDDING_QUERY_PREFIX");
  const documentPrefix = prefix(env, "EMBEDDING_DOCUMENT_PREFIX");
  const effort = reasoningEffort(env, "MODEL_REASONING_EFFORT", "medium");
  const maxOutputTokens = optional(
    env,
    "MODEL_MAX_OUTPUT_TOKENS",
    () => integer(env, "MODEL_MAX_OUTPUT_TOKENS", 256, 16000),
    DEFAULT_MAX_OUTPUT_TOKENS,
  );
  return {
    mode: "remote" as const,
    apiKey: env.MODEL_API_KEY,
    embeddingApiKey: env.EMBEDDING_API_KEY,
    local,
    base,
    embeddingBase,
    model: env.EXTRACTION_MODEL!,
    noteAnswers,
    passageAnswers,
    evidenceMultiHop,
    answerModel: env.ANSWER_MODEL || env.EXTRACTION_MODEL!,
    answerEffort: reasoningEffort(env, "ANSWER_REASONING_EFFORT", effort),
    // Reasoning and reply together. Note answers need a local context of 12288 tokens per request, input included.
    answerMaxOutputTokens: optional(
      env,
      "ANSWER_MAX_OUTPUT_TOKENS",
      () => integer(env, "ANSWER_MAX_OUTPUT_TOKENS", 256, 4096),
      local ? 2400 : Math.min(maxOutputTokens, 4096),
    ),
    // The written answer is the one call a person waits for while it reasons.
    answerTimeout: optional(
      env,
      "ANSWER_TIMEOUT_MS",
      () => integer(env, "ANSWER_TIMEOUT_MS", 100, 80000),
      // A local reply may take longer; the request's own deadline still applies.
      local ? 75000 : 70000,
    ),
    embeddingName: env.EMBEDDING_MODEL!,
    embeddingModel: embeddingIdentity(
      env.EMBEDDING_MODEL!,
      queryPrefix,
      documentPrefix,
    ),
    queryPrefix,
    documentPrefix,
    cachedInputPrice,
    cacheWritePrice,
    dimensions: integer(env, "EMBEDDING_DIMENSIONS", 1, 4096),
    // null means "send no reasoning_effort". Unset defaults to medium; an empty
    // or unknown value is rejected rather than silently falling back.
    effort,
    maxOutputTokens,
    // A local model on consumer hardware is slower than a hosted one.
    timeout: integer(env, "MODEL_TIMEOUT_MS", 100, local ? 120000 : 30000),
    dailyTokens: integer(env, "MODEL_DAILY_TOKENS", 10000, 10000000),
    dailyCost: integer(env, "MODEL_DAILY_COST_MICROUSD", 1, 100000000),
    inputPrice,
    outputPrice,
    embeddingPrice,
    totalCostMicroUsd,
    monthlyCostMicroUsd,
  };
}
