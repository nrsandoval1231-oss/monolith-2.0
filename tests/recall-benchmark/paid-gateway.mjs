/**
 * Loopback gateway for one capped trial of a hosted model on synthetic notes. The app believes it talks to
 * a local model server, so search and embeddings stay exactly as they are and only the chat model differs.
 *
 *   node --env-file=.env.paid-trial tests/recall-benchmark/paid-gateway.mjs --model gpt-6.2-astra --ledger spend.jsonl
 *
 * Hard stop: each call's worst possible cost is written to the ledger before it is sent, and a call that could
 * pass the cap is refused. A call whose real cost is unknown keeps its worst cost. The ledger outlives restarts,
 * and only one gateway may hold it: use the same ledger for every model, or each gets a cap of its own. After a
 * crash, make sure no gateway runs before deleting its .lock file.
 * Neither the key nor any message text is logged.
 */
import { randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    model: { type: "string" },
    ledger: { type: "string" },
    port: { type: "string", default: "55920" },
    "cap-usd": { type: "string", default: "20" },
    // Tests only: a loopback stand-in for the provider.
    upstream: { type: "string" },
  },
});
// USD per million tokens (so also micro-USD per token), standard tier under 272K input tokens.
// Read 2026-12-26 from https://developers.openai.com/api/docs/pricing
const PRICES = {
  "gpt-6.2-astra": { input: 8, cached: 0.4, write: 10, output: 40 },
  "gpt-6.2-sol": { input: 2, cached: 0.1, write: 2.5, output: 10 },
};
const price = PRICES[options.model];
if (!price || !options.ledger) throw new Error("Supply --model and --ledger");
const cap = Number(options["cap-usd"]) * 1e6;
if (!(cap > 0 && cap <= 20e6)) throw new Error("--cap-usd must be 20 or less");
if (options.upstream && new URL(options.upstream).hostname !== "127.0.0.1")
  throw new Error("--upstream is for a loopback stand-in only");
const upstream = options.upstream ?? "https://api.openai.com/v1";
const key = process.env.PAID_TRIAL_OPENAI_KEY;
if (!key) throw new Error("PAID_TRIAL_OPENAI_KEY is not set");

const lock = `${options.ledger}.lock`;
closeSync(openSync(lock, "wx"));
process.on("exit", () => rmSync(lock, { force: true }));
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => process.exit(0));

/** Anything but zeros here means some answers were not wholly the trial model's. */
const problems = { refused: 0, failed: 0, unusable: 0, abandoned: 0 };
/** Micro-USD per call id: the worst cost until the real one is known. */
const costs = new Map();
if (existsSync(options.ledger)) {
  const text = readFileSync(options.ledger, "utf8");
  if (text && !text.endsWith("\n")) throw new Error("The ledger is cut off");
  for (const line of text.split("\n").slice(0, -1)) {
    const { id, cost, problem } = JSON.parse(line);
    if (typeof id !== "string" || !Number.isSafeInteger(cost) || cost < 0)
      throw new Error("The ledger has an invalid line");
    costs.set(id, cost);
    if (problem) problems[problem]++;
  }
}
const fresh = !existsSync(options.ledger);
const ledger = openSync(options.ledger, "a");
const record = (id, cost, more = {}) => {
  // Counted before it is written, so a failed write can only overstate the total.
  if (cost > (costs.get(id) ?? 0)) costs.set(id, cost);
  writeSync(
    ledger,
    JSON.stringify({ id, cost, at: new Date().toISOString(), ...more }) + "\n",
  );
  fsyncSync(ledger);
  costs.set(id, cost);
};
const committed = () => [...costs.values()].reduce((sum, n) => sum + n, 0);
/** Kept in the ledger too, so a restart does not hide them. */
const problem = (kind, id = randomUUID()) => {
  problems[kind]++;
  record(id, costs.get(id) ?? 0, { problem: kind });
};

/** Strict schemas need a type beside every enum; the local server does not. */
const typed = (node) =>
  Array.isArray(node)
    ? node.map(typed)
    : node && typeof node === "object"
      ? {
          ...(Array.isArray(node.enum) && !node.type
            ? { type: typeof node.enum[0] }
            : {}),
          ...Object.fromEntries(
            Object.entries(node).map(([name, value]) => [name, typed(value)]),
          ),
        }
      : node;
/** Only fields the hosted model accepts; the local server's sampling settings are dropped. */
function translate(body) {
  const thinking = body.chat_template_kwargs?.enable_thinking === true;
  return {
    model: options.model,
    messages: body.messages,
    response_format: typed(body.response_format),
    // These models reject effort "none", and reasoning counts toward the output limit.
    reasoning_effort: thinking ? "medium" : "low",
    max_completion_tokens: thinking ? 4096 : body.max_completion_tokens + 1500,
    store: false,
    service_tier: "default",
  };
}
/** The cost the provider reports, or null when it cannot be worked out. */
function actual(usage) {
  const input = usage?.prompt_tokens;
  const output = usage?.completion_tokens;
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  // Unreported writes are priced as if all uncached input was written.
  const write =
    usage?.prompt_tokens_details?.cache_write_tokens ?? input - cached;
  if (
    ![input, output, cached, write].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    cached + write > input
  )
    return null;
  return Math.ceil(
    (input - cached - write) * price.input +
      cached * price.cached +
      write * price.write +
      output * price.output,
  );
}

const reply = (res, status, value) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(typeof value === "string" ? value : JSON.stringify(value));
};
createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/spend")
    return reply(res, 200, {
      model: options.model,
      capUsd: cap / 1e6,
      committedUsd: committed() / 1e6,
      calls: costs.size,
      ...problems,
    });
  if (req.method !== "POST" || req.url !== "/v1/chat/completions")
    return reply(res, 404, { error: "not_found" });
  // A web page may not spend; the app sends no Origin to a model server.
  if (
    req.headers.origin ||
    !req.headers["content-type"]?.startsWith("application/json")
  )
    return reply(res, 403, { error: "forbidden" });
  let id;
  res.on("close", () => {
    if (!res.writableFinished) problem("abandoned", id);
  });
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = translate(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    if (
      !Number.isSafeInteger(body.max_completion_tokens) ||
      body.max_completion_tokens <= 0
    )
      return reply(res, 400, { error: "no_output_limit" });
    // The size bound below holds for text only; an image costs more than its bytes.
    if (!body.messages?.every?.((m) => typeof m?.content === "string")) {
      problem("refused");
      return reply(res, 400, { error: "text_only" });
    }
    const sent = JSON.stringify(body);
    // Longer requests have higher prices.
    if (Buffer.byteLength(sent) > 200000) {
      problem("refused");
      return reply(res, 413, { error: "too_long" });
    }
    // A token is at least one byte, so the byte count bounds the input tokens.
    const worst = Math.ceil(
      Buffer.byteLength(sent) * Math.max(price.input, price.write) +
        body.max_completion_tokens * price.output,
    );
    // Nothing is awaited between this check and the ledger line, so calls cannot overtake each other.
    if (committed() + worst > cap) {
      problem("refused");
      return reply(res, 402, { error: "trial_cap_reached" });
    }
    id = randomUUID();
    record(id, worst, { reserved: true });
    // Not tied to the app's timeout: a call the app gave up on is still billed and still counted.
    const answer = await fetch(`${upstream}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: sent,
      redirect: "manual",
      signal: AbortSignal.timeout(180000),
    });
    const text = await answer.text();
    if (answer.ok) {
      const { usage, choices } = JSON.parse(text);
      const cost = actual(usage);
      if (cost !== null) record(id, cost, { usage });
      const [choice] = choices ?? [];
      if (choice?.finish_reason !== "stop" || choice.message?.refusal)
        problem("unusable", id);
    } else {
      // These are refused before any work. Another error, 400 included, can follow billed reasoning.
      if ([401, 403, 404, 429].includes(answer.status))
        record(id, 0, { status: answer.status });
      problem("failed", id);
      let code;
      try {
        const { error } = JSON.parse(text);
        code = error?.code ?? error?.type;
      } catch {
        // The status alone has to do.
      }
      console.error(`call ${id}: ${answer.status} ${code ?? ""}`);
    }
    reply(res, answer.status, answer.ok ? text : { error: "provider_error" });
  } catch (error) {
    problem("failed", id);
    console.error(`call ${id ?? "-"}: ${error.name}`);
    if (!res.headersSent) reply(res, 502, { error: "gateway_error" });
  }
}).listen(Number(options.port), "127.0.0.1", () =>
  console.log(
    `${options.model} on 127.0.0.1:${options.port}, cap $${cap / 1e6}, committed $${(committed() / 1e6).toFixed(4)}, ${fresh ? "NEW" : "existing"} ledger ${resolve(options.ledger)}`,
  ),
);
