import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync, openSync, writeSync, closeSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { Pool, type PoolClient } from "pg";
import { migrate } from "@monolith/db/migrate";
import type {
  EvidenceRecord,
  OwnerModel,
  RecallResponse,
} from "@monolith/contracts";
import {
  privatePath,
  captures,
  type History,
  type Reference,
} from "../../longmemeval/corpus";
import { Measurement } from "../../longmemeval/metrics";
import { deterministicReader } from "../../longmemeval/models";
import { application, owner, seed } from "../../longmemeval/run";
import { auditCase } from "./eligibility";
import { multiCaptures } from "./multi-source";
import { expandTurnQuotes, type DeliveredSpan } from "./turn-quote";
import { multiInput } from "./multi-input";
import { provenanceCaptures } from "./provenance";
import { queryParts, fusePositions } from "./query-parts";
import { instruction } from "../../../packages/memory/src/text";
import { databaseUrl } from "../application";

type Case = {
  id: string;
  category: string;
  question: string;
  history: History;
  expected: string | null;
  required: Array<{ session: number; turn: number }>;
};
type ReaderLine = { text: string; date: string; speaker: "user" | "assistant" };

/** Reader-only challengers share the provenance control layout. */
export const segmentModes = ["segment", "modelsplit", "blend", "isolated", "joined", "preserved"] as const;
export const planModes = ["planner", "cascade", "partition"] as const;
export const jointModes = ["joint", "probed"] as const;
export const gatedModes = ["gated", "repair"] as const;
export const indexModes = ["indexed", "indexedgate"] as const;
export const scopeModes = ["contrast", "scope"] as const;
export const boundModes = ["yearcheck", "bound"] as const;
export const rolebindModes = ["rolebind"] as const;
export const cacheModes = ["cacheraw", "cachevote", "cachecheck", "condraw", "condsplit", "condcount", "condrule", "condlearn", "scopeyear", "scopeorder", "timeverify", "timealign"] as const;
export const countModes = ["countsyntax", "countmodel"] as const;
export const factModes = ["fact", "repeat", "linecpu", "repeatcpu", "factcpu", "softline", "softrepeat", "softfact", "relfixed", "relation", "openfixed", "openframe", "polarity", "dateblind", "dateaware", "parallel", "contrastive", "graphloose", "graphstrict", "nameguard", "entityfirst", "pathreader", "typedpath", "parsedpath", "parseonly", "idveto", "idstate", "idrelation", "idproof", "idedges", "edgeproof", "edgeclause", "discourse", "discproof", "turnedge", "turndisc", "slotmatch", "slotalign", "slotmerge", "prefnorm", "prefguard", "prefboth", "interspan", "intercheck", "interboth", "eventframe", "answergap", "eventagree", "adjunctgap", "eventbound", "calposition", "calformat", "calboth", "measnarrow", "measbroad", "measguard", "swcontrol", "swroute", "swverify", "fusefill", "fuseguard", "fuseparse", "focusclean", "focuscheck", "focusboth", "venuescope", "venueintro", "venueboth", "prefixrule", "prefixnb", "prefixsafe", "recordsource", "recorddate", "recordboth", "disputeveto", "disputescope", "disputegraph", "linecontrol", "linedate", "lineturn", "linestrict", "pairlex", "pairframe", "pairagree", "verblex", "verbframe", "verbagree", "refutescope", "refutecheck", "refuteboth", "rivalanchor", "rivalvalue", "rivalboth", "evtail", "evpolarity", "evboth", "sourcebase", "sourcecontext", "sourceguard", "sourceboth", "attrslots", "attralign", "attragree", "refguard", "refread", "refboth"] as const;
function indexMode(mode: string | undefined) {
  return [...indexModes, ...scopeModes, ...boundModes, ...rolebindModes, ...cacheModes, ...countModes, ...factModes].some((candidate) => candidate === mode);
}
function gatedMode(mode: string | undefined) {
  return gatedModes.some((candidate) => candidate === mode);
}
function sourceReaderMode(mode: string) {
  return (
    mode === "span" ||
    mode === "slot" ||
    [...segmentModes, ...planModes, ...jointModes, ...gatedModes, ...indexModes, ...scopeModes, ...boundModes, ...rolebindModes, ...cacheModes, ...countModes, ...factModes].some(
      (candidate) => candidate === mode,
    )
  );
}
export function sourceLayout(mode: string) {
  return sourceReaderMode(mode) ? "provenance" : mode;
}
type Prediction = {
  answer: string | null;
  evidence: number[];
  tokens: number;
  retries?: number;
  invalid?: boolean;
  replay?: { request: string; reply: string; spec: string };
  calc?: string;
  bindings?: Array<{ text: string; evidence: number[] }>;
};

/** The only data crossing the reader boundary is the question and delivered lines. */
export function readerInput(record: EvidenceRecord) {
  const items: number[] = [];
  const lines: ReaderLine[] = record.items.flatMap((item) => {
    let speaker: "user" | "assistant" = "assistant";
    return item.passage.map((line) => {
      const label = /^(You|ChatGPT):\s*/u.exec(line.text);
      const voice = label?.[1] ?? line.speaker;
      if (voice) speaker = /^(You|user)$/iu.test(voice) ? "user" : "assistant";
      items.push(item.n);
      return {
        text: line.text.replace(/^(You|ChatGPT):\s*/u, ""),
        date: item.savedDay ?? item.savedAt.slice(0, 10),
        speaker,
      };
    });
  });
  return { lines, items, payload: { question: record.question, lines } };
}

/** One turn per synthetic note. Only delivered speaker evidence may identify a
 * voice. An item without its source marker cannot be assigned to either author. */
export function sourceInput(record: EvidenceRecord, structured: boolean) {
  const items: number[] = [];
  const lines: ReaderLine[] = [];
  let omitted = 0;
  for (const item of record.items) {
    const body = item.passage.map((line) => line.text);
    const first = body[0] ?? "";
    let speaker: ReaderLine["speaker"];
    if (structured) {
      if (
        first !== "Recorded speaker = user." &&
        first !== "Recorded speaker = assistant."
      ) {
        omitted++;
        continue;
      }
      speaker = first === "Recorded speaker = user." ? "user" : "assistant";
      body.shift();
    } else {
      if (first === "ChatGPT · Imported chat") body.shift();
      const prefix = /^(You|ChatGPT):\s*/u.exec(body[0] ?? "");
      if (!prefix) {
        omitted++;
        continue;
      }
      speaker = prefix[1] === "You" ? "user" : "assistant";
      body[0] = body[0]!.slice(prefix[0].length);
    }
    for (const text of body) {
      if (!text.trim()) continue;
      items.push(item.n);
      lines.push({
        text,
        speaker,
        date: item.savedDay ?? item.savedAt.slice(0, 10),
      });
    }
  }
  return {
    lines,
    items,
    omitted,
    payload: { question: record.question, lines },
  };
}

export function eligiblePositions(record: EvidenceRecord) {
  return record.items
    .flatMap((item) => item.passage)
    .flatMap((line, i) =>
      !line.label &&
      !line.changed &&
      !instruction.test(line.text) &&
      !line.text.startsWith("ChatGPT · Imported chat")
        ? [i]
        : [],
    );
}

export function cacheTrace(raw: unknown) {
  assert(raw && typeof raw === "object", "Missing cache response");
  const trace = (raw as { cacheTrace?: unknown }).cacheTrace;
  assert(trace && typeof trace === "object" && !Array.isArray(trace), "Missing cache trace");
  return trace;
}

export function writerReply(raw: unknown, items: number[], mode?: string) {
  assert(raw && typeof raw === "object", "Invalid reader response");
  const p = raw as Prediction;
  assert(
    p.answer === null ||
      (typeof p.answer === "string" && p.answer.trim().length > 0),
    "Invalid answer",
  );
  assert(
    Array.isArray(p.evidence) &&
      p.evidence.every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n < items.length,
      ),
    "Invalid evidence indices",
  );
  assert(
    new Set(p.evidence).size === p.evidence.length,
    "Duplicate evidence indices",
  );
  assert(
    (p.answer === null) === (p.evidence.length === 0),
    "Answer and evidence disagree",
  );
  assert(
    Number.isSafeInteger(p.tokens) && p.tokens >= 0,
    "Invalid token count",
  );
  if (gatedMode(mode)) {
    assert(
      p.retries === undefined ||
        (Number.isSafeInteger(p.retries) && p.retries >= 0 && p.retries <= 1),
      "Invalid protocol retry count",
    );
  }
  if ("bindings" in p) {
    assert(mode === "atomic" || gatedMode(mode) || indexMode(mode), "Bindings require atomic mode");
    assert(
      p.answer !== null &&
        !p.calc &&
        Array.isArray(p.bindings) &&
        p.bindings.length === 2,
      "Invalid bindings",
    );
    const union = new Set<number>();
    for (const binding of p.bindings) {
      assert(
        binding &&
          typeof binding === "object" &&
          Object.keys(binding).every(
            (key) => key === "text" || key === "evidence",
          ) &&
          typeof binding.text === "string" &&
          binding.text.trim().length > 0 &&
          Array.isArray(binding.evidence) &&
          binding.evidence.length > 0 &&
          binding.evidence.every(
            (n) => Number.isSafeInteger(n) && p.evidence.includes(n),
          ) &&
          new Set(binding.evidence).size === binding.evidence.length,
        "Invalid binding",
      );
      binding.evidence.forEach((n) => union.add(n));
    }
    assert(
      union.size === p.evidence.length &&
        p.bindings.map((b) => b.text).join("; ") === p.answer,
      "Bindings disagree with answer or evidence",
    );
  }
  return {
    output:
      p.answer === null
        ? { disposition: "unknown", claims: [], missing: [] }
        : {
            disposition: "answered",
            claims: p.bindings
              ? p.bindings.map((b) => ({
                  text: b.text,
                  cites: [...new Set(b.evidence.map((n) => items[n]!))],
                  calc: "",
                }))
              : [
                  {
                    text: p.answer,
                    cites: [...new Set(p.evidence.map((n) => items[n]!))],
                    calc: p.calc ?? "",
                  },
                ],
            missing: [],
          },
    invalid: p.invalid === true,
    replay: p.replay,
    tokens: p.tokens,
    ...(gatedMode(mode) ? { retries: p.retries ?? 0 } : {}),
    evidence: p.evidence,
  };
}

/** One outstanding request at a time. Any framing or process error poisons the reader. */
class Reader {
  private child: ChildProcessWithoutNullStreams;
  private pending?: {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
  };
  private failure?: Error;
  constructor(mode: string) {
    this.child = spawn(
      process.env.MNEMOSYNE_PYTHON ?? "python",
      ["-u", resolve("tests/mnemosyne/phase2/reader.py"), mode],
      { stdio: "pipe", windowsHide: true },
    );
    const fail = (error: Error) => {
      this.failure ??= error;
      if (this.pending) {
        clearTimeout(this.pending.timer);
        this.pending.reject(this.failure);
        this.pending = undefined;
      }
    };
    this.child.on("error", fail);
    this.child.on("exit", () => fail(new Error("Reader exited")));
    this.child.stdin.on("error", fail);
    this.child.stderr.resume();
    createInterface({ input: this.child.stdout }).on("line", (line) => {
      if (!this.pending) {
        fail(new Error("Unexpected reader output"));
        return;
      }
      const pending = this.pending;
      this.pending = undefined;
      clearTimeout(pending.timer);
      try {
        pending.resolve(JSON.parse(line));
      } catch {
        pending.reject(new Error("Invalid reader JSON"));
        fail(new Error("Invalid reader JSON"));
      }
    });
  }
  async ask(payload: object) {
    if (this.failure) throw this.failure;
    assert(!this.pending, "Concurrent reader request");
    return new Promise<unknown>((resolveReply, reject) => {
      const timer = setTimeout(() => {
        this.pending = undefined;
        this.failure = new Error("Reader timed out");
        this.child.kill();
        reject(this.failure);
      }, 80_000);
      this.pending = { resolve: resolveReply, reject, timer };
      this.child.stdin.write(JSON.stringify(payload) + "\n");
    });
  }
  close() {
    this.child.kill();
  }
}

export function citationCheck(
  response: RecallResponse,
  source: ReturnType<typeof captures>,
) {
  const byId = new Map(source.map((s) => [s.id, s]));
  const passages = response.directPassages ?? [];
  const valid = passages.map((p) => {
    const capture = byId.get(p.captureId);
    return (
      !!capture &&
      p.noteVersion === 0 &&
      !p.correctionId &&
      Number.isInteger(p.spanStart) &&
      Number.isInteger(p.spanEnd) &&
      p.spanStart >= 0 &&
      p.spanEnd > p.spanStart &&
      p.spanEnd <= Array.from(capture.text).length &&
      Array.from(capture.text).slice(p.spanStart, p.spanEnd).join("") ===
        p.quote
    );
  });
  const claims = (response.parts ?? []).filter((part) => part.kind === "claim");
  const cited =
    claims.length > 0 &&
    claims.every(
      (part) =>
        part.supported &&
        !part.warnings?.length &&
        !part.unverified?.length &&
        !!part.passages?.length &&
        part.passages.every(
          (n) => Number.isInteger(n) && valid[n - 1] === true,
        ),
    ) &&
    valid.every(Boolean);
  return {
    cited,
    passagesValid: valid.every(Boolean),
    claims: claims.length,
    passages: passages.length,
  };
}

/** Required turns are covered only when the final cited spans contain their full text. */
export function requiredCitationCoverage(
  response: RecallResponse,
  source: ReturnType<typeof captures>,
  required: Case["required"],
) {
  const passages = response.directPassages ?? [];
  const citedIndices = new Set(
    (response.parts ?? [])
      .filter((p) => p.kind === "claim")
      .flatMap((p) => p.passages ?? []),
  );
  const covered = new Set<string>();
  const referenced = new Set<string>();
  for (const capture of source) {
    const points = Array.from(capture.text);
    const spans = passages
      .filter((p, index) => citedIndices.has(index + 1))
      .filter(
        (p) =>
          p.captureId === capture.id &&
          p.noteVersion === 0 &&
          !p.correctionId &&
          Number.isInteger(p.spanStart) &&
          Number.isInteger(p.spanEnd) &&
          p.spanStart >= 0 &&
          p.spanEnd <= points.length &&
          p.spanEnd > p.spanStart &&
          points.slice(p.spanStart, p.spanEnd).join("") === p.quote,
      );
    for (const turn of capture.turns) {
      if (spans.some((p) => p.spanStart < turn.end && p.spanEnd > turn.start))
        referenced.add(`${capture.session}:${turn.turn}`);
      if (
        turn.complete &&
        spans.some((p) => p.spanStart <= turn.start && p.spanEnd >= turn.end)
      )
        covered.add(`${capture.session}:${turn.turn}`);
    }
  }
  const count = required.filter((r) =>
    covered.has(`${r.session}:${r.turn}`),
  ).length;
  return {
    total: required.length,
    covered: count,
    unrelated: [...referenced].filter(
      (k) => !required.some((r) => k === `${r.session}:${r.turn}`),
    ).length,
    all: count === required.length,
    referenced: [...referenced].sort(),
    complete: [...covered].sort(),
    spans: passages.flatMap((p, index) =>
      citedIndices.has(index + 1)
        ? [
            {
              session: source.find((s) => s.id === p.captureId)?.session,
              start: p.spanStart,
              end: p.spanEnd,
              quote: p.quote,
            },
          ]
        : [],
    ),
  };
}

/** Keep the original passage numbering when measuring each claim separately. */
export function claimLinks(
  response: RecallResponse,
  source: ReturnType<typeof captures>,
) {
  return (response.parts ?? [])
    .filter((p) => p.kind === "claim")
    .map((part) => {
      const coverage = requiredCitationCoverage(
        { ...response, parts: [part] },
        source,
        [],
      );
      return {
        text: part.text,
        supported: part.supported,
        passages: part.passages ?? [],
        complete: coverage.complete,
      };
    });
}
export function parseBank(raw: unknown): Case[] {
  assert(Array.isArray(raw) && raw.length > 0, "Expected nonempty bank");
  const ids = new Set<string>();
  for (const c of raw) {
    assert(
      c && typeof c.id === "string" && c.id && !ids.has(c.id),
      "Invalid or duplicate case ID",
    );
    ids.add(c.id);
    assert(
      typeof c.category === "string" &&
        typeof c.question === "string" &&
        c.question.trim(),
      "Invalid case",
    );
    assert(
      c.expected === null || typeof c.expected === "string",
      "Invalid reference",
    );
    assert(
      Array.isArray(c.history) && Array.isArray(c.required),
      "Invalid history or requirements",
    );
    for (const session of c.history) {
      assert(
        session &&
          typeof session.capturedAt === "string" &&
          Number.isFinite(Date.parse(session.capturedAt)) &&
          Array.isArray(session.turns),
        "Invalid session",
      );
      for (const turn of session.turns)
        assert(
          turn &&
            (turn.role === "user" || turn.role === "assistant") &&
            typeof turn.content === "string" &&
            turn.content.length > 0,
          "Invalid turn",
        );
    }
    for (const r of c.required)
      assert(
        r &&
          Number.isSafeInteger(r.session) &&
          r.session >= 0 &&
          Number.isSafeInteger(r.turn) &&
          r.turn >= 0 &&
          c.history[r.session]?.turns[r.turn],
        "Invalid required turn",
      );
    assert(
      c.expected === null || c.required.length > 0,
      "Reference evidence mismatch",
    );
  }
  return raw as Case[];
}

async function main() {
  const [bankPath, outputPath, mode, ...extra] = process.argv.slice(2);
  assert(
    bankPath &&
      outputPath &&
      mode &&
      [
        "symbolic",
        "statistical",
        "neural",
        "local",
        "hybrid",
        "grounded",
        "minimal",
        "arithmetic",
        "timegraph",
        "proofreader",
        "checker",
        "compact",
        "router",
        "eligible",
        "compose",
        "decompose",
        "extractive",
        "atomic",
        "transcript",
        "provenance",
        "span",
        "slot",
        ...segmentModes,
        ...planModes,
        ...jointModes,
        ...gatedModes,
        ...indexModes,
        ...scopeModes,
        ...boundModes,
        ...rolebindModes,
        ...cacheModes,
        ...countModes,
        ...factModes,
        "capture",
        "replay",
      ].includes(mode) &&
      !extra.length,
    "Usage: route.ts bank.json predictions.jsonl mode",
  );
  // Input must be a synthetic development bank under the declared schema.
  const bank = parseBank(JSON.parse(readFileSync(bankPath, "utf8")));
  const layout = sourceLayout(mode);
  const pairedSource = layout === "transcript" || layout === "provenance";
  // Preflight both arms before opening the database. Never drop a blocked row.
  const multiple =
    pairedSource && bank.some((c) => c.history.some((s) => s.turns.length > 1));
  const prepared = pairedSource
    ? bank.map((c, i) =>
        (multiple ? multiCaptures : provenanceCaptures)(c.history, i),
      )
    : undefined;
  const output = await privatePath(process.cwd(), outputPath);
  const pool = new Pool({
    connectionString: databaseUrl(process.env.TEST_DATABASE_URL),
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  let lock: PoolClient | undefined;
  let owned = false;
  let fd: number | undefined;
  let reader: Reader | undefined;
  try {
    lock = await pool.connect();
    const {
      rows: [state],
    } = await lock.query(
      "SELECT current_database() AS name,pg_try_advisory_lock(hashtextextended($1,0)) AS locked",
      ["mnemosyne-application-v1"],
    );
    assert(
      state?.name === "mnemosyne_app_test" && state.locked,
      "Database unavailable",
    );
    const {
      rows: [prior],
    } = await lock.query(
      "SELECT to_regclass('public.users') AS users,(SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='public')::int AS tables",
    );
    if (prior.users)
      assert.equal(
        (await lock.query("SELECT 1 FROM users WHERE id<>$1 LIMIT 1", [owner]))
          .rowCount,
        0,
        "Unexpected database owners",
      );
    else assert.equal(prior.tables, 0, "Unexpected database contents");
    fd = openSync(output, "wx", 0o600);
    await migrate(pool);
    owned = true;
    const retain = process.env.MNEMOSYNE_PREMISES_LOADED === "1";
    const premises = new WeakMap<object, number[]>();
    if (retain)
      Reflect.set(
        globalThis,
        Symbol.for("mnemosyne.development.premises"),
        premises,
      );
    assert(
      !pairedSource || !retain,
      "Source comparisons require the stock judge",
    );
    reader = new Reader(
      sourceReaderMode(mode) ? mode : pairedSource
          ? "atomic"
          : mode === "arithmetic"
            ? "grounded"
            : mode === "eligible"
              ? "router"
              : mode,
    );
    const activeReader = reader;
    let readerError: unknown;
    let invalid = false;
    let excluded = false;
    if (retain)
      Reflect.set(
        globalThis,
        Symbol.for("mnemosyne.development.reject"),
        () => {
          excluded = true;
          invalid = true;
        },
      );
    let tokens = 0;
    let attempts = 0;
    const countTraces: unknown[] = [];
    const cacheTraces: unknown[] = [];
    let protocolRetries = 0;
    let proposalHashes: string[] = [];
    let omittedItems = 0;
    let projectedHashes: string[] = [];
    let probes: ReaderLine[][] = [];
    let probeCount = 0;
    let readerLines = 0;
    const turnLabels = ["linecontrol", "linedate", "lineturn", "linestrict", "sourcebase", "sourcecontext", "sourceguard", "sourceboth", "attrslots", "attralign", "attragree"].includes(mode ?? "");
    const plainInputHashes: string[] = [];
    const plainProposalHashes: string[] = [];
    let finalInputHashes: string[] = [];
    let replay: NonNullable<Prediction["replay"]>[] = [];
    const model: OwnerModel = {
      ...deterministicReader(),
      async answerFromNotes(_owner, record) {
        try {
          const projected = pairedSource
            ? (multiple ? multiInput : sourceInput)(
                record,
                layout === "provenance",
              )
            : undefined;
          const input = projected ?? readerInput(record);
          if (projected) {
            omittedItems += projected.omitted;
            projectedHashes.push(
              createHash("sha256")
                .update(JSON.stringify(projected.payload))
                .digest("hex"),
            );
          }
          const positions =
            mode === "probed" && probes.length === 2
              ? fusePositions(input.lines, probes)
              : mode === "eligible"
                ? eligiblePositions(record)
                : input.lines.map((_, i) => i);
          if (turnLabels) {
            assert(multiple && pairedSource && layout === "provenance");
            const annotated = multiInput(record, true, undefined, true);
            assert.deepEqual(annotated.items, input.items);
            assert.deepEqual(annotated.lines.map(({ turn, ...line }) => {
              assert(Number.isInteger(turn));
              return line;
            }), input.lines);
            plainInputHashes.push(createHash("sha256").update(JSON.stringify(input.payload)).digest("hex"));
            input.lines = annotated.lines;
          }
          const payload = {
            question: input.payload.question,
            lines: positions.map((i) => input.lines[i]!),
          };
          if (mode === "probed" || mode === "joint" || gatedMode(mode) || indexMode(mode)) {
            readerLines += payload.lines.length;
            finalInputHashes.push(
              createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
            );
          }
          const raw = await activeReader.ask(payload);
          const reply = writerReply(
            raw,
            positions.map((i) => input.items[i]!),
            gatedMode(mode) || indexMode(mode) ? mode : pairedSource ? "atomic" : mode,
          );
          if (
            retain &&
            (!["arithmetic", "router", "eligible"].includes(mode) ||
              reply.output.claims.some((c) => c.calc))
          )
            premises.set(
              reply.output,
              reply.evidence.map((i) => positions[i]! + 1),
            );
          // Compare identical proposals before application judgment. Exclude the
          // grouping under test and timing, and preserve every retry separately.
          if (pairedSource || mode === "atomic" || mode === "extractive") {
            const prediction = raw as Prediction;
            if (turnLabels) {
              plainProposalHashes.push(createHash("sha256").update(JSON.stringify([
                input.payload, input.items, prediction.answer, prediction.evidence, reply.invalid,
              ])).digest("hex"));
            }
            proposalHashes.push(
              createHash("sha256")
                .update(
                  JSON.stringify([
                    payload,
                    input.items,
                    prediction.answer,
                    prediction.evidence,
                    reply.invalid,
                  ]),
                )
                .digest("hex"),
            );
          }
          invalid ||= reply.invalid;
          if (mode === "replay") {
            assert(reply.replay);
            replay.push(reply.replay);
          }
          if ([...countModes, ...factModes].some((candidate) => candidate === mode)) {
            const trace = (raw as { countTrace?: unknown }).countTrace;
            assert(trace && typeof trace === "object", "Missing request count trace");
            countTraces.push(trace);
          }
          if (cacheModes.some((m) => m === mode)) {
            cacheTraces.push(cacheTrace(raw));
          }
          tokens += reply.tokens;
          if (gatedMode(mode)) protocolRetries += reply.retries ?? 0;
          attempts++;
          return {
            output: reply.output,
            usage: {
              inputTokens: 0,
              outputTokens: 0,
              embeddingTokens: 0,
              costMicrousd: 0,
            },
          };
        } catch (error) {
          readerError = error;
          throw error;
        }
      },
    };
    const app = application(pool, model, "E", false);
    for (const [index, c] of bank.entries()) {
      const source =
        layout === "provenance"
          ? prepared![index]!
          : captures(c.history, index);
      const measure = new Measurement(source);
      const ref: Reference = {
        questionId: c.id,
        kind: c.category,
        answer: c.expected ?? "",
        abstention: false,
        sessions: new Set(c.required.map((r) => r.session)),
        turns: c.required,
      };
      await seed(pool, source);
      invalid = false;
      excluded = false;
      tokens = 0;
      attempts = 0;
      countTraces.length = 0;
      cacheTraces.length = 0;
      protocolRetries = 0;
      proposalHashes = [];
      omittedItems = 0;
      projectedHashes = [];
      probes = [];
      probeCount = 0;
      readerLines = 0;
      finalInputHashes = [];
      plainInputHashes.length = 0;
      plainProposalHashes.length = 0;
      replay = [];
      readerError = undefined;
      const start = performance.now();
      if (mode === "probed") {
        const parts = queryParts(c.question);
        if (parts.length === 2) {
          for (const part of parts) {
            const probeApp = application(pool, deterministicReader(), "E", false);
            const probe = await probeApp(part);
            const record = probe.calls[0]?.record;
            probes.push(
              record ? (multiple ? multiInput : sourceInput)(record, true).lines : [],
            );
            probeCount++;
          }
        }
      }
      const { response: original, calls } = await app(c.question);
      // Only the last writer input may supply extra quote context. No references,
      // score fields, prior attempts or other turns participate in selection.
      const contextual = mode === "turnedge" || mode === "turndisc";
      const last = calls.at(-1);
      const delivered: DeliveredSpan[] = [];
      if (contextual && last && multiple) {
        const visible = new Set<object>();
        multiInput(last.record, true, (line) => visible.add(line));
        last.trace.items.forEach(({ captureId, spans }, item) => {
          spans.forEach(({ start, end }, index) => {
            const line = last.record.items[item]!.passage[index]!;
            if (visible.has(line) && !line.label && !instruction.test(line.text))
              delivered.push({ captureId, start, end, text: line.text });
          });
        });
      }
      const response = contextual
        ? expandTurnQuotes(original, source, delivered)
        : original;
      if (readerError)
        throw new Error("Reader failed; partial output is not a complete run", {
          cause: readerError,
        });
      const ms = performance.now() - start;
      const writes = calls.map(({ trace, record }) =>
        measure.writer(ref, trace, record),
      );
      const eligibility = auditCase(
        c,
        index,
        calls.flatMap(({ trace, record }) =>
          trace.items.flatMap(({ captureId, spans }, item) =>
            spans.map(({ start, end }, i) => ({
              captureId,
              start,
              end,
              text: record.items[item]!.passage[i]!.text,
            })),
          ),
        ),
        source,
      );
      const checks = citationCheck(response, source);
      const intact =
        c.required.length > 0 && writes.some((w) => w.intactMessages === true);
      const abstained =
        response.disposition === "unknown" &&
        !(response.parts ?? []).some((p) => p.kind === "claim");
      const answer = abstained ? null : response.answer.trim() || null;
      assert(
        !response.fallback,
        "Application fallback is not a reader prediction",
      );
      assert(checks.passagesValid, "Invalid application passage");
      const coveredRequired = requiredCitationCoverage(
        response,
        source,
        c.required,
      );

      assert(
        answer !== null || abstained,
        "Unexpected empty application response",
      );
      const row = {
        id: c.id,
        eligibility,
        retain,
        invalid,
        excluded,
        answer,
        intact,
        cited: checks.cited,
        ms,
        tokens,
        disposition: response.disposition ?? null,
        fallback: response.fallback ?? null,
        attempts,
        ...(turnLabels ? { plainInputHashes, plainProposalHashes } : {}),
        ...(countTraces.length ? { countTraces } : {}),
        ...(cacheTraces.length ? { cacheTraces } : {}),
        ...(gatedMode(mode) ? { protocolRetries } : {}),
        ...(mode === "probed" || mode === "joint" || gatedMode(mode) || indexMode(mode)
          ? { probeCount, readerLines, finalInputHashes }
          : {}),
        abstained,
        coveredRequired,
        ...(contextual ? {
          citationContext: {
            original: requiredCitationCoverage(original, source, [] as Case["required"]),
            delivered,
          },
        } : {}),
        claimLinks: claimLinks(response, source),
        ...(pairedSource
          ? {
              layout,
              projectedHashes,
              omittedItems,
            }
          : {}),
        ...(proposalHashes.length ? { proposalHashes } : {}),
        checks,
        ...(replay.length ? { replay } : {}),
        writerHashes: writes.map((w) => w.sha256),
      };
      writeSync(fd, JSON.stringify(row) + "\n");
    }
  } finally {
    reader?.close();
    if (owned) await pool.query("DELETE FROM users WHERE id=$1", [owner]);
    lock?.release();
    await pool.end();
    if (fd !== undefined) closeSync(fd);
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error: unknown) => {
    if (error instanceof Error) {
      const frames = (error.stack ?? "")
        .split("\n")
        .slice(1, 5)
        .map((line) => line.match(/[\w.-]+\.(?:ts|js):\d+:\d+/)?.[0])
        .filter(Boolean);
      const reason =
        error.cause instanceof Error ? error.cause.name : error.name;
      process.stderr.write(`${reason} ${frames.join(" ")}\n`);
    }
    process.stderr.write(
      "Mnemosyne route failed. Output, if present, is incomplete.\n",
    );
    process.exitCode = 1;
  });
