import assert from "node:assert/strict";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { Pool, type PoolClient } from "pg";
import { migrate } from "@monolith/db/migrate";
import { captures, sha256, type Reference } from "../longmemeval/corpus";
import { Measurement } from "../longmemeval/metrics";
import { deterministicReader } from "../longmemeval/models";
import { application, owner, seed } from "../longmemeval/run";
import { journeys } from "../recall-lab-002/development/journeys";

export function databaseUrl(value: string | undefined) {
  const url = new URL(value ?? "");
  assert(
    url.protocol === "postgresql:" &&
      url.hostname === "127.0.0.1" &&
      url.port &&
      url.pathname === "/mnemosyne_app_test" &&
      !url.search &&
      !url.hash,
    "Require a dedicated literal-loopback mnemosyne_app_test database",
  );
  return url.href;
}

const normal = (s: string) =>
  s.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
async function main() {
  const [output, ...extra] = process.argv.slice(2);
  const weight = process.env.MNEMOSYNE_INTENT_WEIGHT;
  assert(output && !extra.length && (weight === "12" || weight === "3"));
  for (const path of [
    output,
    output + ".inputs.jsonl",
    output + ".references.jsonl",
  ])
    assert(!existsSync(resolve(path)), "Output already exists");
  assert.equal(
    process.env.MNEMOSYNE_HOOK_APPLIED,
    weight,
    "Run with application-hook.ts preloaded",
  );
  const sourceHash = process.env.MNEMOSYNE_INTENT_SOURCE;
  assert(sourceHash && /^[0-9a-f]{64}$/u.test(sourceHash));
  const pool = new Pool({
    connectionString: databaseUrl(process.env.TEST_DATABASE_URL),
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  let lock: PoolClient | undefined;
  let owned = false;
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
    if (prior.users) {
      assert.equal(
        (await lock.query("SELECT 1 FROM users WHERE id<>$1 LIMIT 1", [owner]))
          .rowCount,
        0,
      );
    } else assert.equal(prior.tables, 0);
    await migrate(pool);
    owned = true;
    const app = application(pool, deterministicReader(), "E", false);
    const cases = [];
    const inputs: Array<{ id: string; question: string; lines: string[] }> = [];
    const references = [];
    for (const [index, scenario] of journeys.entries()) {
      const source = captures(scenario.history, index);
      const measure = new Measurement(source);
      const ref: Reference = {
        questionId: scenario.id,
        kind: scenario.kind,
        answer: scenario.expected,
        abstention: scenario.abstention,
        sessions: new Set(scenario.required.map((r) => r.session)),
        turns: scenario.required,
      };
      await seed(pool, source);
      const start = performance.now();
      const { response, calls } = await app(scenario.question);
      const ms = performance.now() - start;
      const writes = calls.map(({ trace, record }) =>
        measure.writer(ref, trace, record),
      );
      const record = calls.at(-1)?.record;
      const lines = (record?.items ?? []).flatMap((item) => {
        let speaker: "user" | "assistant" = "assistant";
        return item.passage.flatMap((line) => {
          if (/^ChatGPT · Imported chat$/u.test(line.text)) return [];
          const label = /^(You|ChatGPT):\s*/u.exec(line.text);
          const voice = label?.[1] ?? line.speaker;
          if (voice) speaker = voice === "You" ? "user" : "assistant";
          const text = line.text.replace(/^(You|ChatGPT):\s*/u, "").trim();
          return text ? [`${item.savedDay} ${speaker}: ${text}`] : [];
        });
      });
      inputs.push({ id: scenario.id, question: scenario.question, lines });
      references.push({
        id: scenario.id,
        expected: scenario.expected,
        abstention: scenario.abstention,
        required: scenario.required,
      });
      const citations = measure.citations(response);
      assert(
        citations.exact === citations.total &&
          !citations.invalidClaimReferences,
      );
      cases.push({
        id: scenario.id,
        kind: scenario.kind,
        abstention: scenario.abstention,
        literalMatch:
          !scenario.abstention &&
          normal(response.answer) === normal(scenario.expected),
        unknown: response.disposition === "unknown",
        fallback: Boolean(response.fallback),
        source: response.answerSource === "notes",
        citations,
        intactEvidence: writes.some((w) => w.intactMessages === true),
        representedEvidence: writes.some((w) => w.representedMessages === true),
        ms: Math.round(ms * 1000) / 1000,
      });
    }
    const receipt = {
      synthetic: true,
      reader: "deterministic fixture",
      weight: Number(weight),
      bank: sha256(JSON.stringify(journeys)),
      intentSource: sourceHash,
      script: sha256(readFileSync(fileURLToPath(import.meta.url))),
      cases,
    };
    writeFileSync(resolve(output), JSON.stringify(receipt, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    for (const [suffix, rows] of [
      ["inputs", inputs],
      ["references", references],
    ] as const)
      writeFileSync(
        resolve(output + "." + suffix + ".jsonl"),
        rows.map((row) => JSON.stringify(row) + "\n").join(""),
        { flag: "wx", mode: 0o600 },
      );
    console.log(
      `Verified ${cases.length} synthetic application cases at weight ${weight}.`,
    );
  } finally {
    try {
      if (owned && lock)
        await lock.query("DELETE FROM users WHERE id=$1", [owner]);
    } finally {
      lock?.release(true);
      await pool.end();
    }
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(() => {
    console.error(
      "Synthetic application baseline failed. Check database and hook configuration.",
    );
    process.exitCode = 1;
  });
}
