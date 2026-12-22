import { readFile, writeFile, mkdir, rename, lstat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import type { RecallResponse } from "../packages/contracts/src/intelligence";
import { CaptureRepository } from "../packages/db/src/captures";
import { ProcessingRepository } from "../packages/db/src/processing";
import { createOwnerModel } from "../packages/db/src/model";
import { RecallRepository } from "../packages/db/src/recall";
import { LifecycleRepository } from "../packages/db/src/lifecycle";
import { auditRecall } from "./live-evaluation-audit";
import {
  readEvaluationSpend,
  wrapEvaluationBudget,
} from "./live-evaluation-budget";

const ownerScope = "live-evaluation-20261218";
const budgetMicroUsd = 20_000_000;
const approved = {
  base: "https://api.openai.com/v1",
  extraction: "gpt-6.2-astra",
  embedding: "text-embedding-3-small",
  dimensions: "1536",
  effort: "medium",
  timeout: "30000",
  inputPrice: "8000000",
  cacheWritePrice: "10000000",
  outputPrice: "40000000",
  embeddingPrice: "20000",
  dailyTokens: "10000000",
  dailyCost: "100000000",
};
const wallClockLimitMs = 20 * 60 * 1000;
const defaultCorpus = "tests/evidence/launch-audit/live-acceptance-corpus.json";
const defaultState = ".tmp/live-provider-evaluation-state.json";
const deniedDb = "live_evaluation_database_not_approved";

type CorpusMemory = { id: string; capturedAt: string; originalText: string };
type CorpusQuestion = {
  id: string;
  question: string;
  expectedSources: string[];
  expectedAnswer: string;
  category: string;
  context?: string;
};
type Corpus = { memories: CorpusMemory[]; questions: CorpusQuestion[] };
type StateEntry = {
  idempotencyKey: string;
  input: { originalText: string; capturedAt: string; idempotencyKey: string };
  captureId?: string;
};
type State = {
  schemaVersion: 1;
  owner: string;
  generation: number;
  status: "in_progress" | "terminal";
  entries: Record<string, StateEntry>;
};

export type LiveProviderEvaluationReport = {
  schemaVersion: 1;
  status: "running" | "passed" | "failed" | "blocked";
  mode: "remote-provider";
  humanReviewRequired: true;
  timing?: { startedAt: string; completedAt?: string; durationMs?: number };
  processingBatches: Array<{
    limit: number;
    processed: number;
    durationMs: number;
  }>;
  model: {
    extraction: string;
    embedding: string;
    dimensions: number;
    maxCompletionTokens: 8192;
  };
  budget: {
    authorizedTotalMicroUsd: number;
    accountedCommittedMicroUsd: number;
    availableBudgetMicroUsd: number;
    usedAdapterReservationsMicroUsd: number;
  };
  providerPreflight?: {
    status: number;
    extractionModelAvailable: boolean;
    embeddingModelAvailable: boolean;
  };
  providerPreflightFailureStatus?: number;
  sources: Array<{
    corpusId: string;
    captureRef: string;
    processing: string;
    attempts: number;
    failureCodes: string[];
  }>;
  interpretations: Array<{
    corpusId: string;
    memories: Array<Record<string, unknown>>;
    relationshipCount: number;
  }>;
  queueFailures: Array<{ code: string; status?: number; operation?: string }>;
  questions: Array<Record<string, unknown>>;
  usage: {
    available: boolean;
    completed: {
      rows: number;
      reservedMicroUsd: number;
      inputTokens: number;
      outputTokens: number;
      embeddingTokens: number;
      reportedCostMicroUsd: number;
    };
    reservations: {
      reservedRows: number;
      reservedMicroUsd: number;
      failedRows: number;
      failedReservedMicroUsd: number;
      failedActualUsageUnknown: true;
    };
  };
  cleanup: { attempted: boolean; deleted: number; failedCorpusIds: string[] };
  failureCode?: string;
};

export type LiveProviderEvaluationOptions = {
  pool: Pool;
  env: Record<string, string | undefined>;
  statePath: string;
  reportPath: string;
  corpusPath?: string;
};

function codepointLength(text: string) {
  return Array.from(text).length;
}

function safeFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return "evaluation_failed";
  const allowed = new Set([
    "evaluation_budget_exceeded",
    "evaluation_budget_unavailable",
    "model_quota_exceeded",
    "model_request_over_budget",
    "model_http_error",
    "model_timeout",
    "provider_unavailable",
    "invalid_model_response",
    "invalid_model_usage",
    "invalid_embedding",
    "invalid_provenance",
    "processing_failed",
    "source_or_lease_invalid",
    "live_evaluation_interrupted",
    "live_evaluation_not_authorized",
    "approved_provider_configuration_missing",
    "approved_provider_configuration_mismatch",
    "evaluation_pool_capacity_insufficient",
    "live_evaluation_database_not_approved",
    "staging_schema_not_current",
    "approved_corpus_shape_mismatch",
    "approved_corpus_source_invalid",
    "approved_corpus_question_invalid",
    "state_path_must_be_under_tmp",
    "state_file_symlink",
    "state_missing_for_existing_owner_data",
    "state_file_invalid",
    "provider_preflight_unavailable",
    "provider_preflight_failed",
    "provider_preflight_invalid_response",
    "approved_models_unavailable",
    "remote_provider_required",
    "existing_source_mismatch",
    "live_evaluation_wall_clock_limit",
    "evaluation_budget_or_provider_quota_exhausted",
    "provider_configuration_blocked",
    "processing_terminal_failures",
    "report_path_already_exists",
    "state_entry_invalid",
    "live_evaluation_already_running",
  ]);
  if (allowed.has(error.message)) return error.message;
  const status = (error as Error & { status?: unknown }).status;
  if (Number.isInteger(status)) return `provider_http_${status}`;
  return "evaluation_failed";
}

function assertTmpPath(path: string) {
  const absolute = resolve(path);
  const root = resolve(".tmp");
  const rel = relative(root, absolute);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    throw new Error("state_path_must_be_under_tmp");
  return absolute;
}

async function atomicWrite(path: string, contents: string) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${crypto.randomUUID()}.tmp`;
  await writeFile(temp, contents, { encoding: "utf8", flag: "wx" });
  await rename(temp, path);
}

async function loadState(path: string, pool: Pool): Promise<State> {
  let exists = true;
  try {
    if ((await lstat(path)).isSymbolicLink())
      throw new Error("state_file_symlink");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") exists = false;
    else throw error;
  }
  if (!exists) {
    const prior = await pool.query(
      `SELECT EXISTS(SELECT 1 FROM captures WHERE owner_id=$1) AS captures,
              EXISTS(SELECT 1 FROM capture_tombstones WHERE owner_id=$1) AS tombstones,
              EXISTS(SELECT 1 FROM audit_events WHERE owner_id=$1) AS ledger,
              EXISTS(SELECT 1 FROM users WHERE id=$1) AS user_row,
              EXISTS(SELECT 1 FROM model_usage WHERE owner_id=$1) AS usage`,
      [ownerScope],
    );
    if (
      prior.rows[0]?.captures ||
      prior.rows[0]?.tombstones ||
      prior.rows[0]?.ledger ||
      prior.rows[0]?.user_row ||
      prior.rows[0]?.usage
    )
      throw new Error("state_missing_for_existing_owner_data");
    return {
      schemaVersion: 1,
      owner: ownerScope,
      generation: 1,
      status: "in_progress",
      entries: {},
    };
  }
  const parsed = JSON.parse(await readFile(path, "utf8")) as State;
  if (
    parsed.schemaVersion !== 1 ||
    parsed.owner !== ownerScope ||
    !Number.isSafeInteger(parsed.generation) ||
    parsed.generation < 1 ||
    !["in_progress", "terminal"].includes(parsed.status) ||
    !parsed.entries ||
    typeof parsed.entries !== "object"
  )
    throw new Error("state_file_invalid");
  if (parsed.status === "terminal") {
    parsed.generation++;
    parsed.status = "in_progress";
    parsed.entries = {};
  }
  return parsed;
}

async function writeState(path: string, state: State) {
  await atomicWrite(path, JSON.stringify(state, null, 2) + "\n");
}

function validateCorpus(corpus: Corpus) {
  if (corpus.memories.length !== 20 || corpus.questions.length !== 24)
    throw new Error("approved_corpus_shape_mismatch");
  const ids = new Set<string>();
  for (const item of corpus.memories) {
    if (
      !/^M\d{2}$/.test(item.id) ||
      ids.has(item.id) ||
      !item.originalText.trim() ||
      new TextEncoder().encode(item.originalText).length >= 1000 ||
      codepointLength(item.originalText) > 4000
    )
      throw new Error("approved_corpus_source_invalid");
    ids.add(item.id);
  }
  if (
    ids.size !== 20 ||
    Array.from(
      { length: 20 },
      (_, i) => `M${String(i + 1).padStart(2, "0")}`,
    ).some((id) => !ids.has(id))
  )
    throw new Error("approved_corpus_shape_mismatch");
  const questionIds = new Set<string>();
  for (const question of corpus.questions) {
    if (
      !/^Q\d{2}$/.test(question.id) ||
      questionIds.has(question.id) ||
      !question.question.trim() ||
      !question.expectedSources.every((id) => ids.has(id)) ||
      new TextEncoder().encode(question.question + (question.context ?? ""))
        .length >= 1000
    )
      throw new Error("approved_corpus_question_invalid");
    questionIds.add(question.id);
  }
  if (
    questionIds.size !== 24 ||
    Array.from(
      { length: 24 },
      (_, i) => `Q${String(i + 1).padStart(2, "0")}`,
    ).some((id) => !questionIds.has(id))
  )
    throw new Error("approved_corpus_shape_mismatch");
}

function validateStateEntries(state: State, corpus: Corpus) {
  const memories = new Map(
    corpus.memories.map((memory) => [memory.id, memory]),
  );
  for (const [corpusId, entry] of Object.entries(state.entries)) {
    const memory = memories.get(corpusId);
    if (
      !memory ||
      !entry ||
      !entry.input ||
      entry.idempotencyKey !== entry.input.idempotencyKey ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        entry.idempotencyKey,
      ) ||
      entry.input.originalText !== memory.originalText ||
      entry.input.capturedAt !== memory.capturedAt ||
      (entry.captureId !== undefined &&
        !/^[0-9a-f-]{36}$/i.test(entry.captureId))
    )
      throw new Error("state_entry_invalid");
  }
}

function reportBase(): LiveProviderEvaluationReport {
  return {
    schemaVersion: 1,
    status: "running",
    mode: "remote-provider",
    humanReviewRequired: true,
    processingBatches: [],
    model: {
      extraction: approved.extraction,
      embedding: approved.embedding,
      dimensions: Number(approved.dimensions),
      maxCompletionTokens: 8192,
    },
    budget: {
      authorizedTotalMicroUsd: budgetMicroUsd,
      accountedCommittedMicroUsd: 0,
      availableBudgetMicroUsd: budgetMicroUsd,
      usedAdapterReservationsMicroUsd: 0,
    },
    sources: [],
    interpretations: [],
    queueFailures: [],
    questions: [],
    usage: {
      available: false,
      completed: {
        rows: 0,
        reservedMicroUsd: 0,
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        reportedCostMicroUsd: 0,
      },
      reservations: {
        reservedRows: 0,
        reservedMicroUsd: 0,
        failedRows: 0,
        failedReservedMicroUsd: 0,
        failedActualUsageUnknown: true,
      },
    },
    cleanup: { attempted: false, deleted: 0, failedCorpusIds: [] },
  };
}

async function aggregateUsage(
  pool: Pool,
  owner: string,
  report: LiveProviderEvaluationReport,
) {
  report.usage.available = false;
  const result = await pool.query(
    `SELECT status,COUNT(*)::int rows,COALESCE(SUM(reserved_cost),0)::text reserved,
      COALESCE(SUM(cost_microusd),0)::text actual,COALESCE(SUM(input_tokens),0)::int input,
      COALESCE(SUM(output_tokens),0)::int output,COALESCE(SUM(embedding_tokens),0)::int embedding
     FROM model_usage WHERE owner_id=$1 GROUP BY status`,
    [owner],
  );
  const n = (value: unknown) => Number(value ?? 0);
  report.usage = {
    available: false,
    completed: {
      rows: 0,
      reservedMicroUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      embeddingTokens: 0,
      reportedCostMicroUsd: 0,
    },
    reservations: {
      reservedRows: 0,
      reservedMicroUsd: 0,
      failedRows: 0,
      failedReservedMicroUsd: 0,
      failedActualUsageUnknown: true,
    },
  };
  for (const row of result.rows) {
    const rows = n(row.rows),
      reserved = n(row.reserved);
    if (row.status === "completed")
      report.usage.completed = {
        rows,
        reservedMicroUsd: reserved,
        inputTokens: n(row.input),
        outputTokens: n(row.output),
        embeddingTokens: n(row.embedding),
        reportedCostMicroUsd: n(row.actual),
      };
    if (row.status === "reserved") {
      report.usage.reservations.reservedRows += rows;
      report.usage.reservations.reservedMicroUsd += reserved;
    }
    if (row.status === "failed") {
      report.usage.reservations.failedRows += rows;
      report.usage.reservations.failedReservedMicroUsd += reserved;
    }
  }
  report.budget.usedAdapterReservationsMicroUsd =
    report.usage.reservations.reservedMicroUsd +
    report.usage.reservations.failedReservedMicroUsd +
    report.usage.completed.reservedMicroUsd;
  const accounted = await readEvaluationSpend(pool, owner, {
    inputPrice: Number(approved.inputPrice),
    cacheWritePrice: Number(approved.cacheWritePrice),
    outputPrice: Number(approved.outputPrice),
    embeddingPrice: Number(approved.embeddingPrice),
  });
  if (accounted > BigInt(Number.MAX_SAFE_INTEGER)) {
    report.usage.available = false;
    throw new Error("usage_aggregation_invalid");
  }
  report.budget.accountedCommittedMicroUsd = Number(accounted);
  report.budget.availableBudgetMicroUsd = Math.max(
    0,
    budgetMicroUsd - report.budget.accountedCommittedMicroUsd,
  );
  report.usage.available = true;
}

async function providerPreflight(env: Record<string, string | undefined>) {
  const key = env.MODEL_API_KEY;
  if (!key) throw new Error("approved_provider_configuration_missing");
  let response: Response;
  try {
    response = await fetch(`${approved.base}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      redirect: "manual",
      signal: AbortSignal.timeout(Number(approved.timeout)),
    });
  } catch {
    throw new Error("provider_preflight_unavailable");
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    throw Object.assign(new Error("provider_preflight_failed"), {
      status: response.status,
    });
  }
  let payload: { data?: Array<{ id?: string }> };
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    throw new Error("provider_preflight_invalid_response");
  }
  const ids = new Set(
    (Array.isArray(payload.data) ? payload.data : []).map((item) => item?.id),
  );
  const extractionModelAvailable = ids.has(approved.extraction);
  const embeddingModelAvailable = ids.has(approved.embedding);
  if (!extractionModelAvailable || !embeddingModelAvailable)
    throw new Error("approved_models_unavailable");
  return { status: 200, extractionModelAvailable, embeddingModelAvailable };
}

async function writeReport(path: string, report: LiveProviderEvaluationReport) {
  await atomicWrite(path, JSON.stringify(report, null, 2) + "\n");
}

/** Execute the bounded live-provider evaluation only after explicit runtime authorization. */
export async function runLiveProviderEvaluation({
  pool,
  env,
  statePath,
  reportPath,
  corpusPath = defaultCorpus,
}: LiveProviderEvaluationOptions): Promise<LiveProviderEvaluationReport> {
  const stateFile = assertTmpPath(statePath);
  const outputFile = resolve(reportPath);
  const report = reportBase();
  const started = Date.now();
  report.timing = { startedAt: new Date(started).toISOString() };
  let runLock: import("pg").PoolClient | undefined;
  let state: State | undefined;
  let corpus: Corpus | undefined;
  let processing: ProcessingRepository | undefined;
  let capturesRepo: CaptureRepository | undefined = new CaptureRepository(pool);
  const lifecycle = new LifecycleRepository(pool);
  const failureStatuses = new Map<number, number>();
  const queueFailureEvents: Array<{
    code: string;
    status?: number;
    operation?: string;
  }> = [];
  const activeCaptures = new Map<string, string>();

  const persist = async () => {
    try {
      await aggregateUsage(pool, ownerScope, report);
    } catch {
      report.usage.available = false;
      report.failureCode ??= "usage_aggregation_unavailable";
    }
    await writeReport(outputFile, report);
  };

  try {
    try {
      await lstat(outputFile);
      throw new Error("report_path_already_exists");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (
      env.LIVE_EVALUATION_APPROVED !== "true" ||
      env.LIVE_EVALUATION_BUDGET_MICROUSD !== String(budgetMicroUsd)
    )
      throw new Error("live_evaluation_not_authorized");
    for (const [key, value] of Object.entries({
      MODEL_BASE_URL: approved.base,
      EXTRACTION_MODEL: approved.extraction,
      EMBEDDING_MODEL: approved.embedding,
      EMBEDDING_DIMENSIONS: approved.dimensions,
      MODEL_REASONING_EFFORT: approved.effort,
      MODEL_TIMEOUT_MS: approved.timeout,
      MODEL_INPUT_MICROUSD_PER_MILLION: approved.inputPrice,
      MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: approved.cacheWritePrice,
      MODEL_OUTPUT_MICROUSD_PER_MILLION: approved.outputPrice,
      MODEL_EMBEDDING_MICROUSD_PER_MILLION: approved.embeddingPrice,
      MODEL_DAILY_TOKENS: approved.dailyTokens,
      MODEL_DAILY_COST_MICROUSD: approved.dailyCost,
      MEMORY_MODE: "remote",
    }))
      if (env[key] !== value)
        throw new Error("approved_provider_configuration_mismatch");
    if (!pool.options.max || pool.options.max < 3)
      throw new Error("evaluation_pool_capacity_insufficient");
    const db = await pool.query("SELECT current_database() AS name");
    if (db.rows[0]?.name !== "monolith_activation_staging")
      throw new Error(deniedDb);
    // Runtime roles cannot read schema_migrations, so look for the column migration 010 adds.
    const migration = await pool.query(
      "SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.github_auth_states') AND attname='claimed' AND NOT attisdropped",
    );
    if (!migration.rowCount) throw new Error("staging_schema_not_current");
    runLock = await pool.connect();
    try {
      const locked = await runLock.query(
        "SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked",
        [`live-evaluation-run:${ownerScope}`],
      );
      if (locked.rows[0]?.locked !== true)
        throw new Error("live_evaluation_already_running");
    } catch (error) {
      runLock.release(new Error("evaluation_run_lock_acquire_failed"));
      runLock = undefined;
      throw error;
    }
    corpus = JSON.parse(await readFile(corpusPath, "utf8")) as Corpus;
    validateCorpus(corpus);
    const loadedState = await loadState(stateFile, pool);
    validateStateEntries(loadedState, corpus);
    state = loadedState;
    await writeState(stateFile, state);

    const preflight = await providerPreflight(env);
    report.providerPreflight = preflight;
    const rawModel = createOwnerModel(pool, env);
    if (!rawModel || rawModel.mode !== "remote")
      throw new Error("remote_provider_required");
    const budgetedModel = wrapEvaluationBudget(rawModel, {
      pool,
      owner: ownerScope,
      totalMicroUsd: budgetMicroUsd,
      inputPrice: Number(approved.inputPrice),
      cacheWritePrice: Number(approved.cacheWritePrice),
      outputPrice: Number(approved.outputPrice),
      embeddingPrice: Number(approved.embeddingPrice),
    });
    const modelErrors: unknown[] = [];
    const model: typeof rawModel = {
      ...budgetedModel,
      async extract(owner, source) {
        try {
          return await budgetedModel.extract(owner, source);
        } catch (error) {
          modelErrors.push(error);
          throw error;
        }
      },
      async embed(owner, texts) {
        try {
          return await budgetedModel.embed(owner, texts);
        } catch (error) {
          modelErrors.push(error);
          throw error;
        }
      },
    };
    capturesRepo = new CaptureRepository(pool, {
      processingVersion: rawModel.version,
    });
    const processingFailures = (
      code: string,
      detail?: { status: number; operation: string },
    ) => {
      const event = {
        code,
        ...(detail
          ? { status: detail.status, operation: detail.operation }
          : {}),
      };
      queueFailureEvents.push(event);
      report.queueFailures.push(event);
      if (detail && [400, 401, 403, 404, 429].includes(detail.status)) {
        const count = (failureStatuses.get(detail.status) ?? 0) + 1;
        failureStatuses.set(detail.status, count);
      }
    };
    processing = new ProcessingRepository(pool, model, processingFailures);
    const byCorpus = new Map(
      corpus.memories.map((memory) => [memory.id, memory]),
    );

    for (const memory of corpus.memories) {
      if (Date.now() - started >= wallClockLimitMs)
        throw new Error("live_evaluation_wall_clock_limit");
      let entry: StateEntry | undefined = state.entries[memory.id];
      if (entry?.captureId) {
        const existing = await capturesRepo.get(ownerScope, entry.captureId);
        if (existing) {
          if (
            existing.source !== "web" ||
            existing.originalText !== memory.originalText
          )
            throw new Error("existing_source_mismatch");
          activeCaptures.set(memory.id, existing.id);
          report.sources.push({
            corpusId: memory.id,
            captureRef: memory.id,
            processing: existing.state,
            attempts: 0,
            failureCodes: [],
          });
          continue;
        }
        if (await lifecycle.submissionDeleted(ownerScope, entry.idempotencyKey))
          entry = undefined;
      }
      if (!entry) {
        const input = {
          originalText: memory.originalText,
          capturedAt: memory.capturedAt,
          idempotencyKey: crypto.randomUUID(),
        };
        entry = { idempotencyKey: input.idempotencyKey, input };
        state.entries[memory.id] = entry;
        await writeState(stateFile, state);
      }
      // Whether the ID checkpoint is present or not, replay the exact saved key
      // and input. This recovers a create that committed before its response was lost.
      const result = await capturesRepo.create(ownerScope, entry.input);
      if (
        result.capture.source !== "web" ||
        result.capture.originalText !== memory.originalText
      )
        throw new Error("existing_source_mismatch");
      entry.captureId = result.capture.id;
      await writeState(stateFile, state);
      activeCaptures.set(memory.id, result.capture.id);
      report.sources.push({
        corpusId: memory.id,
        captureRef: memory.id,
        processing: result.capture.state,
        attempts: 0,
        failureCodes: [],
      });
      await persist();
    }

    // Drain the real owner-scoped processing queue. Run one first to expose obvious
    // configuration incompatibility, then use the supported two-job maximum.
    let batchLimit = 1;
    let compatibilitySampleSucceeded = false;
    const captureIds = [...activeCaptures.values()];
    while (true) {
      if (Date.now() - started >= wallClockLimitMs)
        throw new Error("live_evaluation_wall_clock_limit");
      const snapshots = await Promise.all(
        captureIds.map(async (id) => ({
          id,
          jobs: (await processing!.status(ownerScope, id)) ?? [],
        })),
      );
      const done = snapshots.every(({ jobs }) =>
        jobs.some(
          (job) =>
            job.status === "completed" ||
            (job.status === "failed" && job.attempts >= 3),
        ),
      );
      if (done) break;
      if (
        queueFailureEvents.some((event) =>
          ["model_quota_exceeded", "model_request_over_budget"].includes(
            event.code,
          ),
        )
      )
        throw new Error("evaluation_budget_or_provider_quota_exhausted");
      if ([...failureStatuses.values()].some((count) => count >= 2))
        throw new Error("provider_configuration_blocked");
      const batchStarted = Date.now();
      const processed = await processing.runBatch(ownerScope, batchLimit);
      report.processingBatches.push({
        limit: batchLimit,
        processed,
        durationMs: Date.now() - batchStarted,
      });
      const recentModelError = modelErrors.at(-1);
      if (recentModelError) {
        const code = safeFailureCode(recentModelError);
        if (code.includes("budget") || code.includes("quota"))
          throw new Error("evaluation_budget_or_provider_quota_exhausted");
      }
      const current = await Promise.all(
        captureIds.map(async (id) => ({
          id,
          jobs: (await processing!.status(ownerScope, id)) ?? [],
        })),
      );
      if (
        !compatibilitySampleSucceeded &&
        current.some(({ jobs }) =>
          jobs.some((job) => job.status === "completed"),
        )
      ) {
        compatibilitySampleSucceeded = true;
        batchLimit = 2;
      }
      for (const { id, jobs } of current) {
        const latest = jobs.at(-1);
        const corpusId = [...activeCaptures].find(
          ([, captureId]) => captureId === id,
        )?.[0];
        const row = report.sources.find(
          (source) => source.corpusId === corpusId,
        );
        if (row) {
          row.processing = latest?.status ?? "missing";
          row.attempts = latest?.attempts ?? 0;
          row.failureCodes = jobs.flatMap((job) =>
            job.errorCode ? [job.errorCode] : [],
          );
        }
      }
      await persist();
      const waitingRetry = current.some(({ jobs }) =>
        jobs.some((job) => job.status === "failed" && job.attempts < 3),
      );
      if (waitingRetry)
        await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
      if (
        current.every(({ jobs }) =>
          jobs.some((job) => job.status === "failed" && job.attempts >= 3),
        ) &&
        !current.some(({ jobs }) =>
          jobs.some((job) => job.status === "completed"),
        )
      )
        break;
    }

    const failedSources = report.sources.filter(
      (source) => source.processing !== "completed",
    );
    if (failedSources.length) throw new Error("processing_terminal_failures");

    const sourceMap: Record<
      string,
      { corpusId: string; originalText: string }
    > = {};
    const recalls = new RecallRepository(pool, model);
    for (const [corpusId, captureId] of activeCaptures) {
      const source = byCorpus.get(corpusId)!;
      sourceMap[captureId] = { corpusId, originalText: source.originalText };
      const details = await recalls.detail(ownerScope, captureId);
      report.interpretations.push({
        corpusId,
        memories: (details?.current ?? []).map((memory) => ({
          quote: memory.quote,
          text: memory.text,
          kind: memory.kind,
          confidence: memory.confidence,
          attribution: memory.attribution,
          reviewState: memory.reviewState,
          hasRationale: memory.hasRationale,
          model: memory.model,
          processingVersion: memory.processingVersion,
          subject: memory.subject,
          predicate: memory.predicate,
          value: memory.value,
          entities: memory.entities,
        })),
        relationshipCount: details?.relationships.length ?? 0,
      });
    }
    for (let index = 0; index < corpus.questions.length; index++) {
      const item = corpus.questions[index]!;
      const row: Record<string, unknown> = {
        id: item.id,
        category: item.category,
        question: item.question,
        expectedAnswer: item.expectedAnswer,
        expectedSources: item.expectedSources,
        status: "not_run",
      };
      if (item.context) row.context = item.context;
      report.questions.push(row);
      if (Date.now() - started >= wallClockLimitMs) {
        row.status = "not_run_wall_clock_limit";
        report.status = "blocked";
        report.failureCode = "live_evaluation_wall_clock_limit";
        await persist();
        break;
      }
      const questionStarted = Date.now();
      try {
        const errorsBeforeRecall = modelErrors.length;
        const response: RecallResponse = await recalls.recall(
          ownerScope,
          item.question,
          8,
          undefined,
          item.context,
        );
        if (modelErrors.length > errorsBeforeRecall) throw modelErrors.at(-1);
        const expectedCorpusIds = item.expectedSources.filter((id) =>
          activeCaptures.has(id),
        );
        const audit = await auditRecall({
          response,
          sources: sourceMap,
          expectedSources: expectedCorpusIds,
        });
        row.status = "completed";
        row.answer = response.answer;
        row.evidence = response.evidence.map((evidence) => ({
          corpusId: sourceMap[evidence.captureId]?.corpusId ?? "unmapped",
          quote: evidence.quote,
          spanStart: evidence.spanStart,
          spanEnd: evidence.spanEnd,
          sourceSha256: evidence.sourceSha256,
          kind: evidence.kind,
          reviewState: evidence.reviewState,
          confidence: evidence.confidence,
        }));
        row.uncertainties = response.uncertainties;
        row.missingEvidence = response.missingEvidence;
        row.audit = audit;
      } catch (error) {
        const code = safeFailureCode(error);
        row.status = "failed";
        row.failureCode = code;
        const status = Number((error as Error & { status?: unknown }).status);
        if ([400, 401, 403, 404, 429].includes(status)) {
          const count = (failureStatuses.get(status) ?? 0) + 1;
          failureStatuses.set(status, count);
        }
        if (code.includes("budget") || code.includes("quota")) {
          report.status = "blocked";
          report.failureCode = code;
        }
        if ([...failureStatuses.values()].some((count) => count >= 2)) {
          report.status = "blocked";
          report.failureCode = "provider_configuration_blocked";
        }
      }
      row.latencyMs = Date.now() - questionStarted;
      await persist();
      if (report.status === "blocked") {
        for (const remaining of corpus.questions.slice(index + 1))
          report.questions.push({
            id: remaining.id,
            category: remaining.category,
            question: remaining.question,
            expectedAnswer: remaining.expectedAnswer,
            expectedSources: remaining.expectedSources,
            status: "not_run_blocked",
          });
        break;
      }
    }
    if (report.status !== "blocked")
      report.status =
        report.questions.length === corpus.questions.length &&
        report.questions.every((q) => q.status === "completed")
          ? "passed"
          : "failed";
  } catch (error) {
    report.status = "blocked";
    report.failureCode = safeFailureCode(error);
    const preflightStatus = (error as Error & { status?: unknown }).status;
    if (
      report.failureCode === "provider_preflight_failed" &&
      Number.isInteger(preflightStatus)
    )
      report.providerPreflightFailureStatus = preflightStatus as number;
    if (corpus && report.questions.length < corpus.questions.length) {
      const startedQuestions = new Set(report.questions.map((row) => row.id));
      for (const item of corpus.questions)
        if (!startedQuestions.has(item.id))
          report.questions.push({
            id: item.id,
            category: item.category,
            question: item.question,
            expectedAnswer: item.expectedAnswer,
            expectedSources: item.expectedSources,
            status: "not_run_blocked",
          });
    }
  } finally {
    report.timing = {
      startedAt: new Date(started).toISOString(),
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
    };
    if (state) {
      const deletionTargets = new Map(activeCaptures);
      if (capturesRepo && corpus) {
        for (const [corpusId, entry] of Object.entries(state.entries)) {
          const source = corpus.memories.find((item) => item.id === corpusId);
          if (!source) {
            report.cleanup.failedCorpusIds.push(corpusId);
            continue;
          }
          try {
            let owned = entry.captureId
              ? await capturesRepo.get(ownerScope, entry.captureId)
              : null;
            if (owned) {
              if (
                owned.source !== "web" ||
                owned.originalText !== source.originalText
              )
                throw new Error("source_mismatch");
            } else if (
              await lifecycle.submissionDeleted(
                ownerScope,
                entry.idempotencyKey,
              )
            ) {
              continue;
            } else {
              const recovered = await capturesRepo.create(
                ownerScope,
                entry.input,
              );
              if (
                recovered.capture.source !== "web" ||
                recovered.capture.originalText !== source.originalText
              )
                throw new Error("source_mismatch");
              entry.captureId = recovered.capture.id;
              owned = recovered.capture;
              await writeState(stateFile, state);
            }
            if (!entry.captureId && owned) entry.captureId = owned.id;
            if (entry.captureId) deletionTargets.set(corpusId, entry.captureId);
          } catch {
            report.cleanup.failedCorpusIds.push(corpusId);
          }
        }
      }
      report.cleanup.attempted =
        deletionTargets.size > 0 || report.cleanup.failedCorpusIds.length > 0;
      for (const [corpusId, captureId] of deletionTargets) {
        try {
          const deleted = await lifecycle.delete(ownerScope, captureId);
          if (deleted?.activeDataDeleted) report.cleanup.deleted++;
          else report.cleanup.failedCorpusIds.push(corpusId);
        } catch {
          report.cleanup.failedCorpusIds.push(corpusId);
        }
      }
      state.status = report.cleanup.failedCorpusIds.length
        ? "in_progress"
        : "terminal";
      report.timing = {
        startedAt: new Date(started).toISOString(),
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      };
      await writeState(stateFile, state).catch(() => undefined);
      if (report.cleanup.failedCorpusIds.length && report.status === "passed")
        report.status = "failed";
      await aggregateUsage(pool, ownerScope, report).catch(() => {
        report.usage.available = false;
        report.failureCode ??= "usage_aggregation_unavailable";
      });
      if (!report.usage.available && report.status === "passed")
        report.status = "failed";
      await writeReport(outputFile, report).catch(() => undefined);
    }
    if (runLock) {
      let unlockFailed = false;
      try {
        const unlocked = await runLock.query(
          "SELECT pg_advisory_unlock(hashtextextended($1,0)) AS unlocked",
          [`live-evaluation-run:${ownerScope}`],
        );
        unlockFailed = unlocked.rows[0]?.unlocked !== true;
      } catch {
        unlockFailed = true;
      }
      runLock.release(
        unlockFailed
          ? new Error("evaluation_run_lock_release_failed")
          : undefined,
      );
    }
  }
  return report;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  try {
    const report = await runLiveProviderEvaluation({
      pool,
      env: process.env,
      statePath: process.env.LIVE_EVALUATION_STATE_PATH ?? defaultState,
      reportPath:
        process.env.LIVE_EVALUATION_REPORT_PATH ??
        ".tmp/live-provider-evaluation-report.json",
      corpusPath: process.env.LIVE_EVALUATION_CORPUS_PATH,
    });
    console.log(
      JSON.stringify({
        status: report.status,
        questions: report.questions.length,
        sources: report.sources.length,
        cleanup: report.cleanup,
        failureCode: report.failureCode,
      }),
    );
    if (report.status !== "passed") process.exitCode = 1;
  } catch {
    console.error(
      JSON.stringify({
        status: "blocked",
        failureCode: "evaluation_runner_failed",
      }),
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
