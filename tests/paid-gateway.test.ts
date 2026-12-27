import { spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { createServer as tcp, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const script = "tests/recall-benchmark/paid-gateway.mjs";
const secret = "synthetic-key-not-real";
let folder: string;
let provider: Server;
let seen: Record<string, unknown>[];
let answer: { status: number; body: unknown };
let children: ChildProcess[];
let output: string;
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "paid-gateway-"));
  seen = [];
  children = [];
  output = "";
  answer = {
    status: 200,
    body: {
      choices: [{ finish_reason: "stop", message: {} }],
      usage: { prompt_tokens: 1000, completion_tokens: 100 },
    },
  };
  provider = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    seen.push(JSON.parse(text));
    res.writeHead(answer.status).end(JSON.stringify(answer.body));
  });
  await new Promise<void>((done) => provider.listen(0, "127.0.0.1", done));
});
afterEach(async () => {
  for (const child of children)
    if (child.exitCode === null && child.kill())
      await new Promise((done) => child.once("exit", done));
  await new Promise((done) => provider.close(done));
  rmSync(folder, { recursive: true, force: true });
});
const ledger = () => join(folder, "spend.jsonl");
async function start(cap: string) {
  const free = tcp();
  await new Promise<void>((done) => free.listen(0, "127.0.0.1", done));
  const { port } = free.address() as AddressInfo;
  await new Promise((done) => free.close(done));
  const upstream = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const child = spawn(
    process.execPath,
    [
      script,
      ...["--model", "gpt-6.2-astra", "--ledger", ledger()],
      ...["--port", String(port), "--cap-usd", cap, "--upstream", upstream],
    ],
    { env: { ...process.env, PAID_TRIAL_OPENAI_KEY: secret } },
  );
  children.push(child);
  for (const stream of [child.stdout!, child.stderr!])
    stream.on("data", (chunk) => (output += chunk));
  await new Promise<void>((done, fail) => {
    child.stdout!.once("data", () => done());
    child.once("exit", () => fail(new Error("gateway did not start")));
  });
  const base = `http://127.0.0.1:${port}`;
  return {
    // Windows cannot ask a process to stop, so the lock of a killed one stays, as after a crash.
    stop: async () => {
      child.kill();
      await new Promise((done) => child.once("exit", done));
      rmSync(`${ledger()}.lock`, { force: true });
    },
    ask: (
      thinking = false,
      more: RequestInit = {},
      content: unknown = "private words",
    ) =>
      fetch(`${base}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        ...more,
        body: JSON.stringify({
          model: "local",
          messages: [{ role: "user", content }],
          response_format: { schema: { a: { enum: ["yes", "no"] } } },
          temperature: 0,
          seed: 42,
          logprobs: true,
          reasoning_effort: "none",
          max_completion_tokens: 100,
          chat_template_kwargs: { enable_thinking: thinking },
        }),
      }),
    spend: async () =>
      (await (await fetch(`${base}/spend`)).json()) as {
        committedUsd: number;
        refused: number;
        failed: number;
        unusable: number;
        abandoned: number;
      },
  };
}

test("sends only settings the hosted model accepts and settles at the reported cost", async () => {
  const { ask, spend } = await start("1");
  expect((await ask()).status).toBe(200);
  expect((await ask(true)).status).toBe(200);
  expect(Object.keys(seen[0]!).sort()).toEqual([
    "max_completion_tokens",
    "messages",
    "model",
    "reasoning_effort",
    "response_format",
    "service_tier",
    "store",
  ]);
  expect(seen.map((body) => body.reasoning_effort)).toEqual(["low", "medium"]);
  expect(seen[0]!.response_format).toEqual({
    schema: { a: { type: "string", enum: ["yes", "no"] } },
  });
  // Unreported cache writes count as writes: 1000 x $10 + 100 x $40 per million, twice.
  expect((await spend()).committedUsd).toBeCloseTo(0.028, 6);
  answer.body = {
    usage: {
      prompt_tokens: 1000,
      completion_tokens: 100,
      prompt_tokens_details: { cached_tokens: 500, cache_write_tokens: 0 },
    },
  };
  await ask();
  expect((await spend()).committedUsd).toBeCloseTo(0.0362, 6);
  const written = readFileSync(ledger(), "utf8");
  for (const text of [written, output]) {
    expect(text).not.toContain(secret);
    expect(text).not.toContain("private words");
  }
});

test("never commits more than the cap, even for calls made together, and remembers it after a restart", async () => {
  // Without usage a call keeps its worst cost, about $0.07.
  answer.body = {};
  const first = await start("0.2");
  const statuses = await Promise.all(
    Array.from({ length: 12 }, async () => (await first.ask()).status),
  );
  const sent = seen.length;
  expect(sent).toBeGreaterThan(0);
  expect(statuses.filter((status) => status === 402)).toHaveLength(12 - sent);
  const { committedUsd, refused } = await first.spend();
  expect(committedUsd).toBeLessThanOrEqual(0.2);
  expect(refused).toBe(12 - sent);
  await expect(start("0.2")).rejects.toThrow("did not start");
  await first.stop();
  const again = await start("0.2");
  expect((await again.spend()).committedUsd).toBeCloseTo(committedUsd, 6);
  expect((await again.ask()).status).toBe(402);
  expect(seen).toHaveLength(sent);
});

test("a refused request costs nothing and a server error keeps its worst cost", async () => {
  const { ask, spend } = await start("1");
  answer = { status: 401, body: { error: { code: "bad" } } };
  expect((await ask()).status).toBe(401);
  expect((await spend()).committedUsd).toBe(0);
  let before = 0;
  for (const status of [400, 408, 500]) {
    answer = { status, body: { error: { message: secret } } };
    const reply = await ask();
    expect(reply.status).toBe(status);
    expect(await reply.text()).not.toContain(secret);
    const { committedUsd } = await spend();
    expect(committedUsd).toBeGreaterThan(before + 0.05);
    before = committedUsd;
  }
  expect((await spend()).failed).toBe(4);
  expect(output).not.toContain(secret);
});

test("a call the app gives up on still counts, and a web page cannot spend", async () => {
  const { ask, spend } = await start("1");
  expect((await ask(false, { headers: {} })).status).toBe(403);
  const headers = { "Content-Type": "application/json", Origin: "http://x" };
  expect((await ask(false, { headers })).status).toBe(403);
  expect(seen).toHaveLength(0);
  provider.removeAllListeners("request");
  provider.on("request", (_req, res) =>
    setTimeout(() => res.end(JSON.stringify(answer.body)), 300),
  );
  const signal = AbortSignal.timeout(100);
  await expect(ask(false, { signal })).rejects.toThrow();
  expect((await spend()).committedUsd).toBeGreaterThan(0.05);
  await expect
    .poll(async () => (await spend()).committedUsd)
    .toBeCloseTo(0.014, 6);
  expect((await spend()).abandoned).toBe(1);
});

test("refuses a damaged ledger", async () => {
  for (const text of [
    '{"id":"a","cost":5}\n{"id":"b","co',
    '{"id":"a"}\n',
    '{"id":"a","cost":5}',
    '{"id":"a","cost":-5}\n',
  ]) {
    writeFileSync(ledger(), text);
    await expect(start("1")).rejects.toThrow("did not start");
    expect(existsSync(`${ledger()}.lock`)).toBe(false);
  }
});

test("counts replies the app cannot use, over a restart, and takes text only", async () => {
  const first = await start("1");
  answer.body = {
    choices: [{ finish_reason: "length", message: {} }],
    usage: { prompt_tokens: 1000, completion_tokens: 100 },
  };
  expect((await first.ask()).status).toBe(200);
  const image = [{ type: "image_url", image_url: { url: "https://x.test" } }];
  expect((await first.ask(false, {}, image)).status).toBe(400);
  expect(seen).toHaveLength(1);
  const before = await first.spend();
  expect(before).toMatchObject({ unusable: 1, refused: 1, failed: 0 });
  expect(before.committedUsd).toBeCloseTo(0.014, 6);
  await first.stop();
  expect(await (await start("1")).spend()).toEqual(before);
});
