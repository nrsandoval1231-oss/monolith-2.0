import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";
import { migrate } from "@monolith/db/migrate";
import { noteAnswerSchema } from "@monolith/memory";
import {
  captures,
  privatePath,
  sha256,
  type Reference,
} from "../../longmemeval/corpus";
import { codeManifest } from "../../longmemeval/proof";
import { Measurement } from "../../longmemeval/metrics";
import { localModels, judge, gradingProtocol } from "../../longmemeval/models";
import { preflight } from "../../longmemeval/preflight";
import {
  application,
  owner,
  seed,
  usage,
  variants,
  prompts,
} from "../../longmemeval/run";
import { journeys } from "./journeys";

function retain(path: string, value: unknown) {
  const bytes = JSON.stringify(value) + "\n";
  if (existsSync(path)) {
    if (readFileSync(path, "utf8") !== bytes)
      throw Error("Existing development receipt differs");
  } else writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
}

async function main() {
  const target = process.argv[2];
  if (!target || process.argv.length !== 3)
    throw Error("Supply a private development directory");
  const url = new URL(process.env.LME_DEVELOPMENT_DATABASE_URL!);
  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    !url.port ||
    url.pathname !== "/monolith_longmemeval_dev_test" ||
    url.search ||
    url.hash
  )
    throw Error("Require a dedicated loopback development database");
  const dir = await privatePath(process.cwd(), target);
  const pool = new Pool({
    connectionString: url.href,
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  const lock = await pool.connect();
  let owned = false;
  try {
    const {
      rows: [db],
    } = await lock.query(
      "SELECT current_database() AS name,pg_try_advisory_lock(hashtextextended($1,0)) AS locked",
      [owner],
    );
    if (db.name !== "monolith_longmemeval_dev_test" || !db.locked)
      throw Error("Development database is unavailable");
    const {
      rows: [prior],
    } = await lock.query(
      "SELECT to_regclass('public.users') AS users, (SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='public')::int AS tables",
    );
    if (prior.users) {
      if (
        (await lock.query("SELECT 1 FROM users WHERE id<>$1 LIMIT 1", [owner]))
          .rowCount
      )
        throw Error("Unrelated owner");
    } else if (prior.tables) throw Error("Unrelated tables");
    await migrate(pool);
    owned = true;
    const runs = [false, true].map((boundedNoteAnswer) =>
      localModels(pool, { boundedNoteAnswer, extendedLocalResearch: true }),
    );
    const manifest = {
      version: 1,
      synthetic: true,
      extendedLocalResearch: true,
      code: await codeManifest(process.cwd()),
      node: process.version,
      variant: variants.E,
      prompts,
      gradingProtocol,
      reader: runs[0]!.readerSettings,
      judge: runs[0]!.judgeSettings,
      bank: sha256(JSON.stringify(journeys)),
      script: sha256(readFileSync(new URL(import.meta.url))),
      schemas: [false, true].map((bounded) =>
        sha256(JSON.stringify(noteAnswerSchema({ local: true, bounded }))),
      ),
    };
    const key = sha256(JSON.stringify(manifest));
    const out = resolve(dir, key);
    mkdirSync(out, { recursive: true, mode: 0o700 });
    retain(resolve(out, "manifest.json"), manifest);
    if (existsSync(resolve(out, "summary.json")))
      throw Error("Development trial already complete");
    const started = Date.now();
    for (const [i, local] of runs.entries()) {
      const proof = await preflight(pool, local, owner);
      retain(resolve(out, "probe-" + i + "-" + started + ".json"), proof);
    }
    const apps = runs.map((local) =>
      application(pool, local.model, "E", true, 3600000),
    );
    type Trial = {
      grounded: boolean;
      judgment: Awaited<ReturnType<typeof judge>> | null;
      response: Awaited<ReturnType<ReturnType<typeof application>>>["response"];
      usage: Awaited<ReturnType<typeof usage>>;
    };
    const scored: Trial[][] = [];
    for (const [index, scenario] of journeys.entries()) {
      const source = captures(scenario.history, index);
      const measure = new Measurement(source);
      const pair: Trial[] = [];
      for (const mode of [index % 2, 1 - (index % 2)]) {
        const file = resolve(out, scenario.id + "-" + mode + ".json");
        if (existsSync(file)) {
          const record = JSON.parse(readFileSync(file, "utf8"));
          if (
            record.key !== key ||
            record.id !== scenario.id ||
            record.mode !== mode
          )
            throw Error("Incompatible checkpoint");
          pair[mode] = record;
          continue;
        }
        await seed(pool, source);
        const start = performance.now();
        const { response, calls } = await apps[mode]!(scenario.question);
        const latencyMs = performance.now() - start;
        const ref: Reference = {
          questionId: scenario.id,
          kind: scenario.abstention ? "abstention" : "single-session-user",
          answer: scenario.expected,
          abstention: scenario.abstention,
          sessions: new Set(scenario.required.map((r) => r.session)),
          turns: scenario.required,
        };
        const writes = calls.map(({ trace, record, validated }) => ({
          ...measure.writer(ref, trace, record),
          validated,
        }));
        const citations = measure.citations(response);
        const stats = await usage(pool);
        let judgment: Trial["judgment"] = null;
        try {
          judgment = await judge(
            runs[mode]!.judgeSettings,
            scenario.question,
            ref,
            response,
          );
        } catch {
          /* Retain the missing judgment, never count it as correct. */
        }
        const grounded =
          !!judgment?.correct &&
          !response.fallback &&
          response.answerSource === "notes" &&
          stats.calls > 0 &&
          !stats.unsettledCalls &&
          !stats.costMicrousd &&
          writes.some((w) => w.validated) &&
          writes.every(
            (w) => !w.unreportedClips.length && !w.unreportedOmissions.length,
          ) &&
          !citations.invalidClaimReferences &&
          citations.exact === citations.total &&
          judgment.supported.every(Boolean) &&
          !response.parts?.some((p) => p.kind === "claim" && !p.supported) &&
          (scenario.abstention
            ? response.disposition === "unknown"
            : !!judgment.supported.length &&
              writes.some(
                (w) =>
                  w.validated && w.intactMessages && w.deliveredConversations,
              ));
        const row = {
          key,
          id: scenario.id,
          mode,
          kind: scenario.kind,
          latencyMs,
          usage: stats,
          writes,
          citations,
          judgment,
          grounded,
          response,
        };
        retain(file, row);
        pair[mode] = row;
      }
      scored.push(pair);
    }
    const methods = runs.map((_, i) => ({
      grounded: scored.filter((p) => p[i].grounded).length,
      correct: scored.filter((p) => p[i].judgment?.correct).length,
      invalid: scored.filter((p) => !p[i].judgment).length,
      fallbacks: scored.filter((p) => p[i].response.fallback).length,
      unsettled: scored.filter((p) => p[i].usage.unsettledCalls).length,
      costMicrousd: scored.reduce(
        (total, p) => total + p[i].usage.costMicrousd,
        0,
      ),
    }));
    const summary = {
      key,
      synthetic: true,
      extendedLocalResearch: true,
      cases: scored.length,
      methods,
      gains: scored.filter((p) => p[1].grounded && !p[0].grounded).length,
      losses: scored.filter((p) => p[0].grounded && !p[1].grounded).length,
    };
    retain(resolve(out, "summary.json"), summary);
    console.log(JSON.stringify(summary));
  } finally {
    try {
      if (owned) await lock.query("DELETE FROM users WHERE id=$1", [owner]);
    } finally {
      lock.release(true);
      await pool.end();
    }
  }
}
main().catch((error: unknown) => {
  console.error(
    error instanceof Error && !("code" in error)
      ? error.message
      : "Development evaluation stopped",
  );
  process.exitCode = 1;
});
