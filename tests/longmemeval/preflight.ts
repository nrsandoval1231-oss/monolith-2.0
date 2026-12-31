import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Pool } from "pg";
import type { EvidenceRecord, RecallResponse } from "@monolith/contracts";
import { judgeNoteAnswer, noteAnswerMessage } from "@monolith/memory";
import { judge, type localModels, readerOutputTokens } from "./models";

type Local = ReturnType<typeof localModels>;
type Settings = Local["readerSettings"];

async function verifyArtifact(role: "READER" | "JUDGE", settings: Settings) {
  const file = process.env[`LME_${role}_ARTIFACT`];
  if (!file || !(await stat(file)).isFile()) throw new Error();
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if ("sha256:" + hash.digest("hex") !== settings.revision) throw new Error();
  return { model: settings.model, revision: settings.revision };
}

// An advertised ID and a verified file do not attest which weights a server loaded.
async function listed({ base, model }: Settings) {
  const response = await fetch(base + "/models", {
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error();
  const { data } = (await response.json()) as { data: { id: string }[] };
  if (!Array.isArray(data) || !data.some((entry) => entry.id === model))
    throw new Error();
}

const savedAt = "2025-04-10T10:00:00.000Z";
const question = "What is the color of the studio door?";
const fact = "The studio door is turquoise.";
const wrong = "The studio door is orange.";
const control = (long: boolean, unknown: boolean): EvidenceRecord => {
  const filler = "The linen was stored on a shelf in the hallway. ";
  const texts = long
    ? [fact, ...Array<string>(5).fill(filler.repeat(195))]
    : [fact];
  return {
    question: unknown ? "What did the studio door cost?" : question,
    delivery: {
      selected: texts.length,
      omitted: 0,
      unavailable: 0,
      partial: 0,
    },
    items: texts.map((text, i) => ({
      n: i + 1,
      savedAt,
      source: "notebook",
      passage: [{ text }],
    })),
  };
};

async function probeReader(
  local: Local,
  owner: string,
  long: boolean,
  unknown: boolean,
) {
  const record = control(long, unknown);
  const bytes = Buffer.byteLength(noteAnswerMessage(record));
  if (long && (bytes < 46_000 || bytes > 48_000)) throw new Error();
  const start = performance.now();
  const { output, usage } = await local.model.answerFromNotes!(owner, record, {
    intelligentReading: true,
  });
  const latencyMs = performance.now() - start;
  const { inputTokens, outputTokens } = usage;
  if (
    inputTokens <= 0 ||
    outputTokens <= 0 ||
    outputTokens > readerOutputTokens ||
    usage.embeddingTokens !== 0 ||
    usage.costMicrousd !== 0
  )
    throw new Error();
  const checked = judgeNoteAnswer(output, record, [], true);
  const raw = output as { disposition: string; claims: { cites: number[] }[] };
  if (unknown) {
    if (raw.disposition !== "unknown" || raw.claims.length) throw new Error();
  } else {
    const claim = checked.claims[0];
    if (
      checked.disposition !== "answered" ||
      raw.claims.length !== 1 ||
      raw.claims[0]!.cites.join() !== "1" ||
      checked.claims.length !== 1 ||
      claim?.lines.join() !== "1" ||
      claim.warnings.length ||
      claim.unverified.length ||
      !/\bturquoise\b/iu.test(claim.text) ||
      /\b(?:not|never)\b/iu.test(claim.text)
    )
      throw new Error();
  }
  return { inputTokens, outputTokens, latencyMs, bytes };
}

async function probeJudge(local: Local, positive: boolean) {
  const answer = positive ? fact : wrong;
  const response: RecallResponse = {
    mode: "remote",
    answer,
    evidence: [],
    relationships: [],
    uncertainties: [],
    missingEvidence: false,
    parts: [
      {
        kind: "claim",
        text: answer,
        citations: [],
        passages: [1],
        supported: false,
      },
    ],
    directPassages: [
      {
        captureId: "synthetic",
        noteVersion: 1,
        capturedAt: savedAt,
        quote: fact,
        spanStart: 0,
        spanEnd: fact.length,
      },
    ],
  };
  const result = await judge(
    local.judgeSettings,
    question,
    {
      kind: "single-session-user",
      answer: fact,
      questionId: "synthetic",
      abstention: false,
      sessions: new Set([0]),
      turns: [{ session: 0, turn: 0 }],
    },
    response,
  );
  if (
    result.correct !== positive ||
    result.supported[0] !== positive ||
    !result.inputTokens ||
    !result.outputTokens
  )
    throw new Error();
  return result;
}

// The runner holds the exclusive benchmark lock and has checked the disposable DB.
export async function preflight(pool: Pool, local: Local, owner: string) {
  let stage = "independent identities";
  try {
    const r = local.readerSettings,
      j = local.judgeSettings;
    for (const settings of [r, j]) {
      const url = new URL(settings.base);
      if (
        !["127.0.0.1", "[::1]"].includes(url.hostname) ||
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error();
    }
    if (
      r.model.trim().toLowerCase() === j.model.trim().toLowerCase() ||
      r.revision === j.revision
    )
      throw new Error();
    stage = "reader artifact";
    const reader = await verifyArtifact("READER", r);
    stage = "judge artifact";
    const judgeIdentity = await verifyArtifact("JUDGE", j);
    stage = "reader model listing";
    await listed(r);
    stage = "judge model listing";
    await listed(j);
    stage = "fixture initialization";
    const previous = await pool.query<{ id: string }>(
      "SELECT id FROM model_usage WHERE owner_id=$1",
      [owner],
    );
    const { rowCount: created } = await pool.query(
      "INSERT INTO users(id) VALUES ($1) ON CONFLICT DO NOTHING",
      [owner],
    );
    const scope = [owner, previous.rows.map((row) => row.id)];
    const filter = "owner_id=$1 AND id<>ALL($2::uuid[])";
    try {
      stage = "cited answer";
      const cited = await probeReader(local, owner, false, false);
      stage = "unknown answer";
      const unknown = await probeReader(local, owner, false, true);
      stage = "long context";
      const long = await probeReader(local, owner, true, false);
      if (long.inputTokens <= cited.inputTokens) throw new Error();
      stage = "reader usage";
      const { rowCount } = await pool.query(
        `SELECT id FROM model_usage WHERE ${filter} AND status='completed' AND cost_microusd=0 AND reserved_cost=0`,
        scope,
      );
      if (rowCount !== 3) throw new Error();
      stage = "positive judge control";
      const positive = await probeJudge(local, true);
      stage = "negative judge control";
      const negative = await probeJudge(local, false);
      return {
        version: 1,
        passed: true,
        costMicrousd: 0,
        reader,
        judge: judgeIdentity,
        artifactsVerified: true,
        modelsListed: true,
        controls: {
          cited: true,
          unknown: true,
          longBytes: long.bytes,
          positive: true,
          negative: true,
        },
        readerCalls: [cited, unknown, long],
        judgeCalls: [positive, negative],
      };
    } finally {
      await pool.query(`DELETE FROM model_usage WHERE ${filter}`, scope);
      if (created) await pool.query("DELETE FROM users WHERE id=$1", [owner]);
    }
  } catch {
    // Do not put artifact paths, provider bodies or connection details into receipts.
    throw new Error(`Local inference preflight failed at ${stage}`);
  }
}
