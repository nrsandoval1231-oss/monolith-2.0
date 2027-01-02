import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { mkdir, open, readFile } from "node:fs/promises";
import { availableParallelism, cpus, totalmem } from "node:os";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type {
  EvidenceRecord,
  OwnerModel,
  RecallResponse,
} from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { NoteRecall, type NoteEvidenceTrace } from "@monolith/db/note-recall";
import { NoteSearch } from "@monolith/db/note-search";
import {
  GATHER_PROMPT,
  IMAGINE_PROMPT,
  judgeNoteAnswer,
  noteAnswerPrompt,
} from "@monolith/memory";
import { Pool } from "pg";
import { createApp } from "../../apps/api/src/app";
import { createIntelligence } from "../../apps/api/src/intelligence";
import {
  captures,
  dataset,
  history,
  loadCorpus,
  privatePath,
  reference,
  sha256,
  writeJson,
  type Capture,
} from "./corpus";
import { preflight } from "./preflight";
import { Measurement } from "./metrics";
import {
  belongs,
  codeManifest,
  fileSha256,
  parseShard,
  questionCount,
  readCases,
  verifyCases,
  type Shard,
} from "./proof";
import {
  deadlineMs,
  deterministicReader,
  gradingProtocol,
  judge,
  localModels,
  readerOutputTokens,
} from "./models";

export const prompts = {
  readerA: sha256(noteAnswerPrompt(false, false)),
  readerB: sha256(noteAnswerPrompt(false, true)),
  readerCD: sha256(noteAnswerPrompt(true, true)),
  imagine: sha256(IMAGINE_PROMPT),
  gather: sha256(GATHER_PROMPT),
};
export const variants = {
  A: { evidenceDelivery: false, intelligentReading: false, multiHop: false },
  B: { evidenceDelivery: true, intelligentReading: false, multiHop: false },
  C: { evidenceDelivery: true, intelligentReading: true, multiHop: false },
  D: { evidenceDelivery: true, intelligentReading: true, multiHop: true },
  E: {
    evidenceDelivery: true,
    intelligentReading: true,
    multiHop: false,
    experimentalIntent: true,
  },
} as const;
type Variant = keyof typeof variants;
type Config = "historical" | Variant;
const suite: Config[] = ["historical", "A", "B", "C", "D"];
export const owner = "longmemeval-s-benchmark-v1";
const origin = "http://127.0.0.1:5173";
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();

const isMain =
  !!process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
const { values } = parseArgs({
  args: isMain ? process.argv.slice(2) : [],
  options: {
    mode: { type: "string", default: "deterministic" },
    "preflight-only": { type: "boolean" },
    dataset: { type: "string", default: `.tmp/longmemeval/${dataset.file}` },
    output: { type: "string", default: ".tmp/longmemeval/run" },
    configs: { type: "string" },
    limit: { type: "string", default: "500" },
    download: { type: "boolean" },
    resume: { type: "boolean" },
    shard: { type: "string", default: "1/1" },
    merge: { type: "string", multiple: true },
    "source-boundary-check": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  },
});

function databaseUrl() {
  const url = new URL(process.env.LME_DATABASE_URL ?? "");
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    !url.port ||
    !/^\/monolith_longmemeval(?:_[a-z0-9]{1,12})?_test$/u.test(url.pathname) ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Set LME_DATABASE_URL to a disposable literal-loopback /monolith_longmemeval_test database with explicit port",
    );
  return { connectionString: url.href, name: url.pathname.slice(1) };
}

export async function seed(pool: Pool, source: Capture[]) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM users WHERE id=$1", [owner]);
    await client.query("INSERT INTO users(id) VALUES ($1)", [owner]);
    // Fixture-only ingestion. Explicit IDs make the application's ranking tie-break reproducible.
    await client.query(
      `INSERT INTO captures (id, owner_id, type, original_text, captured_at, created_at, idempotency_key)
       SELECT fixture.id, $1, 'text', fixture.text, fixture.at, fixture.at, fixture.id
       FROM jsonb_to_recordset($2::jsonb) AS fixture(id uuid,text text,at timestamptz)`,
      [
        owner,
        JSON.stringify(
          source.map(({ id, text, capturedAt: at }) => ({ id, text, at })),
        ),
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function usage(pool: Pool) {
  const {
    rows: [result],
  } = await pool.query<{
    calls: number;
    unsettledCalls: number;
    inputTokens: number;
    outputTokens: number;
    costMicrousd: number;
  }>(
    `SELECT count(*)::int AS calls, count(*) FILTER (WHERE status<>'completed')::int AS "unsettledCalls",
     coalesce(sum(input_tokens),0)::int AS "inputTokens", coalesce(sum(output_tokens),0)::int AS "outputTokens",
     coalesce(sum(cost_microusd),0)::int AS "costMicrousd" FROM model_usage WHERE owner_id=$1`,
    [owner],
  );
  return result!;
}

export function application(
  pool: Pool,
  model: OwnerModel,
  config: Variant,
  inference: boolean,
  deadline = deadlineMs,
) {
  let trace: NoteEvidenceTrace | undefined;
  let calls: Array<{
    trace: NoteEvidenceTrace;
    record: EvidenceRecord;
    validated: boolean;
  }> = [];
  let traceMismatch = false;
  const observed: OwnerModel = {
    ...model,
    async answerFromNotes(who, record, options) {
      // A mismatch must surface even if the application catches a model exception and falls back.
      const current = trace && { trace, record, validated: false };
      if (!current || current.trace.reasoning !== options?.reasoning)
        traceMismatch = true;
      else calls.push(current);
      trace = undefined;
      const result = await model.answerFromNotes!(who, record, options);
      if (current) {
        try {
          // Fixtures have no reviews, so the same production validator can
          // identify the response this isolated application could consume.
          if (inference)
            judgeNoteAnswer(
              result.output,
              record,
              [],
              Boolean(record.delivery),
            );
          current.validated = true;
        } catch {
          // The real route handles failed validation and may retry or fall back.
        }
      }
      return result;
    },
  };
  const services = createIntelligence(pool, {
    NODE_ENV: "test",
    MEMORY_MODE: "disabled",
  });
  const noteRecall = new NoteRecall(pool, observed, {
    ...variants[config],
    githubApproved: false,
    deadlineMs: deadline,
    trace(next) {
      if (trace) traceMismatch = true;
      trace = next;
    },
  });
  const app = createApp(
    new CaptureRepository(pool),
    {
      APP_ORIGIN: origin,
      async authenticateRequest() {
        return { id: owner, mode: "development" };
      },
    },
    undefined,
    { ...services, model: observed, noteRecall },
  );
  return async (question: string) => {
    trace = undefined;
    calls = [];
    traceMismatch = false;
    const response = await app.request("/api/recall", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ question, timeZone: "UTC" }),
    });
    if (!response.ok)
      throw new Error(
        `Application recall endpoint returned HTTP ${response.status}`,
      );
    if (traceMismatch || trace)
      throw new Error("Writer trace was not paired with a model call");
    return { response: (await response.json()) as RecallResponse, calls };
  };
}

type Historical = {
  config: "historical";
  fold: ReturnType<Measurement["historical"]>;
};
type AppCase = {
  config: Variant;
  writes: Array<ReturnType<Measurement["writer"]> & { validated: boolean }>;
  prediction: string | null;
  disposition: RecallResponse["disposition"];
  fallback: boolean;
  citations: ReturnType<Measurement["citations"]>;
  flaggedClaims: number;
  judgment: Awaited<ReturnType<typeof judge>> | null;
  judgmentError: boolean;
  usage: Awaited<ReturnType<typeof usage>> | null;
};
export type Result = (Historical | AppCase) & {
  questionId: string;
  questionIndex: number;
  kind: string;
  latencyMs: number;
  cpuUs: number;
  rssBytes: number;
};

function latency(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (fraction: number) =>
    sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
  return {
    p50: percentile(0.5),
    p95: percentile(0.95),
    max: sorted.at(-1) ?? null,
  };
}

export function summarize(results: Result[], configs: Config[], full: boolean) {
  return Object.fromEntries(
    configs.map((config) => {
      const cases = results.filter((row) => row.config === config);
      const answerable = cases.filter((row) => row.kind !== "abstention");
      const apps = cases.filter(
        (row): row is AppCase & Result => row.config !== "historical",
      );
      const firstWriter = (row: AppCase) => row.writes[0];
      const lastWriter = (row: AppCase) =>
        row.fallback
          ? undefined
          : [...row.writes].reverse().find((write) => write.validated);
      const delivered = (row: Result, final = false) =>
        row.config === "historical"
          ? row.fold
          : final
            ? lastWriter(row)
            : firstWriter(row);
      const cover = (rows: Result[], final = false) => ({
        allConversationsRanked: rows.filter(
          (row) => delivered(row, final)?.rankedConversations,
        ).length,
        allMessagesRanked: rows.filter(
          (row) => delivered(row, final)?.rankedMessages,
        ).length,
        allConversationsRepresented: rows.filter(
          (row) => delivered(row, final)?.deliveredConversations,
        ).length,
        allMessagesRepresented: rows.filter(
          (row) => delivered(row, final)?.representedMessages,
        ).length,
        allMessagesIntact: rows.filter(
          (row) => delivered(row, final)?.intactMessages,
        ).length,
        answerable: rows.length,
      });
      const grades = (rows: AppCase[]) => ({
        correct: rows.filter((row) => row.judgment?.correct).length,
        judged: rows.filter((row) => row.judgment !== null).length,
        total: rows.length,
      });
      const count = <T>(rows: T[], take: (row: T) => number) =>
        rows.reduce((sum, row) => sum + take(row), 0);
      const judged = apps.filter((row) => row.judgment !== null);
      const attempts = apps.flatMap((row) => row.writes);
      const knownUsage = apps.flatMap((row) => row.usage ?? []);
      const types = [...new Set(cases.map((row) => row.kind))];
      const byType = Object.fromEntries(
        types.map((kind) => [
          kind,
          {
            ...cover(answerable.filter((row) => row.kind === kind)),
            accuracy: judged.length
              ? grades(apps.filter((row) => row.kind === kind))
              : "PENDING",
          },
        ]),
      );
      const missing = answerable.filter(
        (row) => row.config === "historical" || row.judgment?.correct !== true,
      );
      return [
        config,
        {
          questions: cases.length,
          fullRun: full && cases.length === 500,
          firstInput: cover(answerable),
          finalInput: cover(answerable, true),
          ...(config === "historical"
            ? { topTen: 10, snippetCodePoints: 500 }
            : {}),
          accuracy: judged.length ? grades(apps) : "PENDING",
          writerAccuracy: judged.length
            ? grades(apps.filter((row) => !row.fallback))
            : "PENDING",
          fallbackAccuracy: judged.length
            ? grades(apps.filter((row) => row.fallback))
            : "PENDING",
          accuracyWithCompleteEvidence: judged.length
            ? grades(
                apps.filter(
                  (row) =>
                    row.kind !== "abstention" &&
                    !row.fallback &&
                    lastWriter(row)?.intactMessages,
                ),
              )
            : "PENDING",
          abstention: judged.length
            ? grades(apps.filter((row) => row.kind === "abstention"))
            : "PENDING",
          unsupportedClaims: judged.length
            ? {
                unsupported: count(
                  judged,
                  (row) =>
                    row.judgment!.supported.filter((value) => !value).length,
                ),
                judged: count(judged, (row) => row.judgment!.supported.length),
              }
            : "PENDING",
          answerableFailureBuckets: {
            fallback: missing.filter(
              (row) => row.config !== "historical" && row.fallback,
            ).length,
            neverRetrieved: missing.filter(
              (row) =>
                (row.config === "historical" || !row.fallback) &&
                delivered(row, true)?.rankedMessages !== true,
            ).length,
            retrievedButIncomplete: missing.filter((row) => {
              const evidence = delivered(row, true);
              return (
                evidence?.rankedMessages === true && !evidence.intactMessages
              );
            }).length,
            intactButIncorrect: judged.length
              ? missing.filter(
                  (row) =>
                    row.config !== "historical" &&
                    row.judgment?.correct === false &&
                    lastWriter(row)?.intactMessages,
                ).length
              : "PENDING",
            intactAwaitingJudgment: missing.filter(
              (row) =>
                delivered(row, true)?.intactMessages === true &&
                (row.config === "historical" || row.judgment === null),
            ).length,
          },
          integrity: {
            directPassages: count(apps, (row) => row.citations.total),
            exactDirectPassages: count(apps, (row) => row.citations.exact),
            invalidClaimReferences: count(
              apps,
              (row) => row.citations.invalidClaimReferences,
            ),
            appFlaggedClaims: count(apps, (row) => row.flaggedClaims),
            writerAttempts: attempts.length,
            writerResultsValidated: attempts.filter((write) => write.validated)
              .length,
            noWriter: apps.filter((row) => !row.writes.length).length,
            fallback: apps.filter((row) => row.fallback).length,
            declaredOmissions: count(attempts, (write) => write.omitted.length),
            declaredShortening: count(
              attempts,
              (write) => write.shortened.length,
            ),
            unreportedOmissions: count(
              attempts,
              (write) => write.unreportedOmissions.length,
            ),
            unreportedClips: count(
              attempts,
              (write) => write.unreportedClips.length,
            ),
            judgmentErrors: apps.filter((row) => row.judgmentError).length,
          },
          inputBytes: latency(
            cases.flatMap((row) =>
              row.config === "historical"
                ? [row.fold.bytes]
                : row.writes.map((write) => write.bytes),
            ),
          ),
          latencyMs: latency(cases.map((row) => row.latencyMs)),
          processCpuUs: count(cases, (row) => row.cpuUs),
          sampledPeakRssBytes: Math.max(0, ...cases.map((row) => row.rssBytes)),
          readerUsage: knownUsage.length
            ? {
                calls: count(knownUsage, (u) => u.calls),
                unsettledCalls: count(knownUsage, (u) => u.unsettledCalls),
                inputTokens: count(knownUsage, (u) => u.inputTokens),
                outputTokens: count(knownUsage, (u) => u.outputTokens),
                costMicrousd: count(knownUsage, (u) => u.costMicrousd),
              }
            : "PENDING",
          judgeUsage: judged.length
            ? {
                latencyMs: latency(
                  judged.map((row) => row.judgment!.latencyMs),
                ),
                inputTokens: count(judged, (row) => row.judgment!.inputTokens),
                outputTokens: count(
                  judged,
                  (row) => row.judgment!.outputTokens,
                ),
              }
            : "PENDING",
          byType,
        },
      ];
    }),
  );
}

type BenchmarkProtocol = {
  dataset: typeof dataset;
  mode: string;
  configs: Config[];
  limit: number;
  commit: string;
  shard: Shard;
  code: Awaited<ReturnType<typeof codeManifest>>;
  selector?: ReturnType<typeof sourceBoundaryCases>;
};

async function merge(root: string, output: string, paths: string[]) {
  const results: Result[] = [];
  const shards = new Set<number>();
  const sources: unknown[] = [];
  let common: Omit<BenchmarkProtocol, "shard"> | undefined;
  let count = 0;
  for (const path of paths) {
    const directory = await privatePath(root, path);
    const source = JSON.parse(
      await readFile(resolve(directory, "summary.json"), "utf8"),
    ) as {
      protocol: BenchmarkProtocol;
      database: unknown;
      machine: unknown;
      executionMs: number;
      databaseBytes: number;
      resourceUsage: unknown;
      rawResultsSha256: string;
    };
    const { shard, ...protocol } = source.protocol;
    if (protocol.selector)
      throw new Error(
        "A source-boundary check cannot be merged as a full matrix",
      );
    if (
      JSON.stringify(protocol.dataset) !== JSON.stringify(dataset) ||
      (common && JSON.stringify(protocol) !== JSON.stringify(common)) ||
      shard.count !== paths.length ||
      shards.has(shard.index) ||
      shard.index < 1 ||
      shard.index > shard.count ||
      !Number.isInteger(shard.index)
    )
      throw new Error(
        "Shards must use the same complete, non-overlapping dataset, protocol and executable revision",
      );
    if (!common) {
      common = protocol;
      count = shard.count;
    }
    const resultPath = resolve(directory, "results.jsonl");
    if ((await fileSha256(resultPath)) !== source.rawResultsSha256)
      throw new Error("Shard results fail their recorded SHA-256");
    const rows = await readCases<Result>(resultPath);
    verifyCases(rows, protocol.configs, protocol.limit, shard, true);
    results.push(...rows);
    shards.add(shard.index);
    sources.push({
      shard,
      database: source.database,
      machine: source.machine,
      executionMs: source.executionMs,
      databaseBytes: source.databaseBytes,
      resourceUsage: source.resourceUsage,
      rawResultsSha256: source.rawResultsSha256,
    });
  }
  if (!common || shards.size !== count)
    throw new Error("Supply every shard once");
  verifyCases(
    results,
    common.configs,
    common.limit,
    { index: 1, count: 1 },
    true,
  );
  results.sort(
    (a, b) =>
      a.questionIndex - b.questionIndex || a.config.localeCompare(b.config),
  );
  const resultPath = resolve(output, "results.jsonl");
  const file = await open(resultPath, "ax", 0o600);
  try {
    for (const result of results)
      await file.appendFile(JSON.stringify(result) + "\n");
  } finally {
    await file.close();
  }
  const summary = {
    protocol: common,
    shards: sources,
    rawResultsSha256: await fileSha256(resultPath),
    results: summarize(results, common.configs, common.limit === 500),
  };
  await writeJson(resolve(output, "summary.json"), summary);
  console.log(JSON.stringify(summary.results, null, 2));
  console.log(`Merged LongMemEval artifacts saved in ${output}`);
}

class HistoricalSearch extends NoteSearch {
  candidates: string[] = [];
  override async ranking(...args: Parameters<NoteSearch["ranking"]>) {
    const result = await super.ranking(...args);
    this.candidates = result.ids;
    return result;
  }
}

/** Select diagnostics from stored source shape only, without consulting question text or labels. */
function sourceBoundaryCases(corpus: Awaited<ReturnType<typeof loadCorpus>>) {
  const affected: number[] = [];
  const controls: number[] = [];
  let affectedCaptures = 0;
  for (const [index, row] of corpus.entries()) {
    const edges = captures(history(row), index).filter(({ text }) =>
      /^\s|\s$/u.test(text),
    ).length;
    if (edges) {
      affected.push(index);
      affectedCaptures += edges;
    } else if (controls.length < 4) {
      controls.push(index);
    }
  }
  return {
    version: "capture-edge-whitespace-v1",
    affected,
    controls,
    affectedCaptures,
  };
}

async function main() {
  if (values.help) {
    console.log(
      "npm run test:longmemeval -- [--download] [--mode deterministic|inference] [--dataset PATH] [--output DIRECTORY] [--configs historical,A,B,C,D,E] [--limit 500] [--shard INDEX/COUNT] [--resume]",
    );
    console.log(
      "npm run test:longmemeval -- --merge DIRECTORY --merge DIRECTORY ... --output DIRECTORY",
    );
    console.log(
      "npm run test:longmemeval -- --source-boundary-check --output DIRECTORY",
    );
    return;
  }
  if (values.mode !== "deterministic" && values.mode !== "inference")
    throw new Error("--mode must be deterministic or inference");
  const boundaryCheck = values["source-boundary-check"] === true;
  const configs = [
    ...new Set(
      (values.configs ?? (boundaryCheck ? "B,C,D" : suite.join(","))).split(
        ",",
      ),
    ),
  ] as Config[];
  if (
    !configs.length ||
    configs.some((config) => !suite.includes(config) && config !== "E")
  )
    throw new Error("--configs must contain historical, A, B, C, D or E");
  const probeOnly = values["preflight-only"] === true;
  const checkLocal = values.mode === "inference" && configs.includes("E");
  if (probeOnly && (!checkLocal || values.merge || values.resume))
    throw new Error(
      "--preflight-only requires --mode inference --configs E without merge or resume",
    );
  if (
    checkLocal &&
    (configs.length !== 1 || values.shard !== "1/1" || values.merge)
  )
    throw new Error("Use an isolated serial run for E inference");
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    throw new Error("--limit must be an integer from 1 to 500");
  const root = git("rev-parse", "--show-toplevel");
  const output = await privatePath(root, values.output);
  await mkdir(output, { recursive: true, mode: 0o700 });
  if (values.merge) {
    if (boundaryCheck)
      throw new Error(
        "A source-boundary check cannot be merged as a full matrix",
      );
    await merge(root, output, values.merge);
    return;
  }
  const shard = parseShard(values.shard);
  if (
    boundaryCheck &&
    (values.mode !== "deterministic" ||
      limit !== 500 ||
      shard.count !== 1 ||
      configs.length !== 3 ||
      ["B", "C", "D"].some((name) => !configs.includes(name as Variant)))
  ) {
    throw new Error(
      "A source-boundary check requires an unsharded deterministic B,C,D run over the pinned corpus",
    );
  }
  if (!questionCount(limit, shard))
    throw new Error("The shard contains no questions");
  const { connectionString, name: databaseName } = databaseUrl();
  const corpus = probeOnly
    ? []
    : await loadCorpus(
        await privatePath(root, values.dataset),
        values.download === true,
      );
  const selector = boundaryCheck ? sourceBoundaryCases(corpus) : undefined;
  const selected =
    selector && new Set([...selector.affected, ...selector.controls]);
  const out = (filename: string) => resolve(output, filename);
  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 5_000,
  });
  const local = values.mode === "inference" ? localModels(pool) : null;

  const model = local?.model ?? deterministicReader();
  const receipt = {
    dataset,
    mode: values.mode,
    configs,
    limit,
    commit: git("rev-parse", "HEAD"),
    shard,
    ...(selector ? { selector } : {}),
    code: await codeManifest(root),
    node: process.version,
    variants,
    embeddings: "disabled for all conditions",
    writerDeadlineMs: deadlineMs,
    readerOutputTokens,
    gradingProtocol,
    prompts,
    inference: local
      ? {
          readerModel: local.readerSettings.model,
          readerRevision: local.readerSettings.revision,
          judgeModel: local.judgeSettings.model,
          judgeRevision: local.judgeSettings.revision,
        }
      : "PENDING",
  };
  const results: Result[] = [];
  if (values.resume) {
    const earlier = await readFile(out("receipt.json"), "utf8");
    if (
      JSON.stringify(JSON.parse(earlier).protocol) !== JSON.stringify(receipt)
    )
      throw new Error(
        "Resume requires the original revision, protocol, prompts and model artifacts",
      );
    results.push(...(await readCases<Result>(out("results.jsonl"))));
    verifyCases(
      results,
      configs,
      limit,
      shard,
      false,
      selected ? [...selected] : undefined,
    );
  }

  const lock = await pool.connect();
  let ownsDatabase = false;
  try {
    const {
      rows: [session],
    } = await lock.query(
      "SELECT current_database() AS name, pg_try_advisory_lock(hashtextextended($1,0)) AS locked",
      [owner],
    );
    if (session?.name !== databaseName || session.locked !== true)
      throw new Error(
        "The isolated benchmark database is unavailable or another run holds its lock",
      );
    // Refuse unrelated databases before applying migrations. An existing benchmark schema may
    // contain only the benchmark owner left by a previously interrupted process.
    const {
      rows: [prior],
    } = await lock.query(
      "SELECT to_regclass('public.users') AS users, (SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='public')::int AS tables",
    );
    if (prior?.users) {
      const { rowCount } = await lock.query(
        "SELECT 1 FROM users WHERE id<>$1 LIMIT 1",
        [owner],
      );
      if (rowCount)
        throw new Error("Benchmark database contains a non-benchmark owner");
    } else if (prior?.tables) {
      throw new Error("Benchmark database contains unrelated tables");
    }
    await migrate(pool);
    ownsDatabase = true;
    const database = (
      await lock.query(
        "SELECT current_setting('server_version') AS postgres, extversion AS pgvector FROM pg_extension WHERE extname='vector'",
      )
    ).rows[0];
    const machine = {
      platform: process.platform,
      arch: process.arch,
      cpus: availableParallelism(),
      cpu: cpus()[0]?.model,
      totalMemoryBytes: totalmem(),
    };
    const compatibility =
      checkLocal && local ? await preflight(pool, local, owner) : undefined;
    if (probeOnly) {
      await writeJson(out("preflight.json"), {
        protocol: receipt,
        database,
        machine,
        preflight: compatibility,
      });
      console.log(
        "Synthetic reader and independent judge compatibility checks passed",
      );
      return;
    }
    const file = await open(
      out("results.jsonl"),
      values.resume ? "a" : "ax",
      0o600,
    );
    const used = new Set(
      results.map((row) => `${row.config}/${row.questionIndex}`),
    );
    const applications = Object.fromEntries(
      configs.flatMap((config) =>
        config === "historical"
          ? []
          : [[config, application(pool, model, config, Boolean(local))]],
      ),
    ) as Record<Variant, ReturnType<typeof application>>;
    const historical = new HistoricalSearch(pool, null, {
      githubApproved: false,
    });
    const started = performance.now();
    let completed = 0;
    try {
      await writeJson(out("receipt.json"), {
        protocol: receipt,
        ...(compatibility ? { preflight: compatibility } : {}),
        database,
        machine,
      });
      for (const [index, row] of corpus.slice(0, limit).entries()) {
        if (!belongs(index, shard) || (selected && !selected.has(index)))
          continue;
        // Rotate order across and within shards to distribute cache and warm-up effects.
        const phase =
          (index + (shard.count === 1 ? 0 : Math.floor(index / shard.count))) %
          configs.length;
        const available = [
          ...configs.slice(phase),
          ...configs.slice(0, phase),
        ].filter((config) => !used.has(`${config}/${index}`));
        if (!available.length) continue;
        const source = captures(history(row), index);
        await seed(pool, source);
        const measure = new Measurement(source);
        for (const config of available) {
          const start = performance.now();
          const cpu = process.cpuUsage();
          let result: Result;
          if (config === "historical") {
            const { passages } = await historical.search(owner, row.question);
            const latencyMs = performance.now() - start;
            const ref = reference(row);
            result = {
              config,
              questionId: ref.questionId,
              questionIndex: index,
              kind: ref.kind,
              latencyMs,
              cpuUs: 0,
              rssBytes: 0,
              fold: measure.historical(ref, historical.candidates, passages),
            };
          } else {
            if (local)
              await pool.query("DELETE FROM model_usage WHERE owner_id=$1", [
                owner,
              ]);
            const { response, calls } = await applications[config](
              row.question,
            );
            const latencyMs = performance.now() - start;
            const ref = reference(row);
            let judgment: AppCase["judgment"] = null;
            let judgmentError = false;
            if (local) {
              try {
                judgment = await judge(
                  local.judgeSettings,
                  row.question,
                  ref,
                  response,
                );
              } catch {
                // Retain predictions even when local judging fails. The case remains unverified.
                judgmentError = true;
              }
            }
            result = {
              config,
              questionId: ref.questionId,
              questionIndex: index,
              kind: ref.kind,
              latencyMs,
              cpuUs: 0,
              rssBytes: 0,
              prediction: local ? response.answer : null,
              disposition: response.disposition,
              fallback:
                !!response.fallback ||
                response.answerSource !== "notes" ||
                response.disposition === "changed",
              citations: measure.citations(response),
              flaggedClaims: (response.parts ?? []).filter(
                (part) => part.kind === "claim" && !part.supported,
              ).length,
              writes: calls.map(({ trace, record, validated }) => ({
                ...measure.writer(ref, trace, record),
                validated,
              })),
              judgment,
              judgmentError,
              usage: local ? await usage(pool) : null,
            };
          }
          const spent = process.cpuUsage(cpu);
          result.cpuUs = spent.user + spent.system;
          result.rssBytes = process.memoryUsage.rss();
          await file.appendFile(JSON.stringify(result) + "\n");
          results.push(result);
        }
        completed++;
        if (completed % 25 === 0)
          console.log(
            `LongMemEval shard ${shard.index}/${shard.count} processed ${completed}/${selected?.size ?? questionCount(limit, shard)} cases`,
          );
      }
      const databaseBytes = Number(
        (
          await lock.query(
            "SELECT pg_database_size(current_database()) AS bytes",
          )
        ).rows[0]?.bytes,
      );
      verifyCases(
        results,
        configs,
        limit,
        shard,
        true,
        selected ? [...selected] : undefined,
      );
      const summary = {
        protocol: receipt,
        rawResultsSha256: await fileSha256(out("results.jsonl")),
        database,
        machine,
        databaseBytes,
        executionMs: performance.now() - started,
        resourceUsage: process.resourceUsage(),
        results: summarize(
          results,
          configs,
          !selector && limit === 500 && shard.count === 1,
        ),
      };
      await writeJson(out("summary.json"), summary);
      console.log(JSON.stringify(summary.results, null, 2));
      console.log(`LongMemEval artifacts saved in ${output}`);
      if (
        local &&
        results.some((row) => row.config !== "historical" && !row.judgment)
      )
        process.exitCode = 1;
    } finally {
      await file.close();
    }
  } finally {
    try {
      if (ownsDatabase)
        await lock.query("DELETE FROM users WHERE id=$1", [owner]);
    } finally {
      lock.release(true);
      await pool.end();
    }
  }
}

if (isMain)
  main().catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "LongMemEval failed",
    );
    process.exitCode = 1;
  });
