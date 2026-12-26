/** Controlled synthetic, disabled-provider HTTP acceptance. Never proves live-model quality. */
import assert from "node:assert/strict";
import { serve } from "@hono/node-server";
import { once } from "node:events";
import { exec, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { AcceptanceFailure, runAcceptance } from "./acceptance-run";
import { testPool } from "./db";
import { migrate } from "@monolith/db/migrate";
import { CaptureRepository } from "@monolith/db";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
const execFile = promisify(execFileCallback);
/** RESTART_DB_COMMAND replaces the Docker restart when the test database runs elsewhere. */
async function restartDatabase() {
  const command = process.env.RESTART_DB_COMMAND;
  if (command) return void (await promisify(exec)(command));
  await execFile("docker", ["compose", "restart", "db"]);
  await execFile("docker", ["compose", "up", "-d", "--wait", "db"]);
}
const origin = "http://localhost:5173";
const pool = testPool();
pool.on("error", () => console.warn("Pilot test database reconnecting."));
const owner = "private-pilot-synthetic-" + crypto.randomUUID();
const services = createIntelligence(pool, {
  MEMORY_MODE: "disabled",
  NODE_ENV: "test",
});
const corpus = [
  "Synthetic Atlas project: we proposed a field-notes pilot on October 20. The original plan was to invite twelve volunteers.",
  "Synthetic Atlas decision, October 23: start with three volunteers instead of twelve so we can inspect every source citation. The reason is review capacity, not lack of interest.",
  "Synthetic Harbor project depends on Atlas source export. Its next milestone is a demonstration using invented notes only.",
  "Synthetic Atlas commitment: prepare the consent script and ask each volunteer before any remote processing. No real personal information is included in this test.",
  "Synthetic Atlas correction target: the proposed review was Thursday. This is an original test note; a separate interpretation will clarify Friday.",
];
const config = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: owner,
  APP_ORIGIN: origin,
  DATABASE_URL: "postgresql://unused/db",
});
const app = createApp(new CaptureRepository(pool), config, undefined, services);
let runtime: ReturnType<typeof serve> | undefined;
let base: string;
const receipts: Record<string, unknown> = {
  dataset:
    "Five invented project/decision/commitment memories; no personal data",
  mode: "disabled",
  realProviderValidated: false,
  productionEnabled: false,
  providerBlocker:
    "No approved endpoint/models/key/dimensions/prices/budgets or provider privacy approval configured",
  steps: {},
};
const steps = receipts.steps as Record<string, unknown>;
async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + path, {
    method,
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  return { status: response.status, data: await response.json() };
}
try {
  await runAcceptance(
    async () => {
      runtime = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
      await once(runtime, "listening");
      const address = runtime.address();
      assert(address && typeof address === "object");
      base = "http://127.0.0.1:" + address.port;
      await migrate(pool);
      const captures: Array<{ id: string }> = [];
      for (const [index, originalText] of corpus.entries()) {
        const input = {
          originalText,
          capturedAt: `2026-10-${[20, 23, 24, 25, 26][index]}T12:00:00.000Z`,
          idempotencyKey: crypto.randomUUID(),
        };
        const saved = await request("/api/captures", "POST", input);
        assert.equal(saved.status, 201);
        assert.equal(saved.data.capture.originalText, originalText);
        const retry = await request("/api/captures", "POST", input);
        assert.equal(retry.status, 200);
        assert.equal(retry.data.capture.id, saved.data.capture.id);
        captures.push(saved.data.capture);
      }
      steps.capture = {
        verified: true,
        count: captures.length,
        idempotentRetries: true,
        originalIntegrity: true,
      };
      const processing = await request(
        `/api/captures/${captures[0].id}/reprocess`,
        "POST",
        { idempotencyKey: crypto.randomUUID() },
      );
      assert.equal(processing.status, 409);
      steps.realProcessing = {
        blocked: true,
        status: 409,
        noSimulatedSuccess: true,
      };
      const found = await request("/api/captures?q=Atlas");
      assert.equal(found.status, 200);
      assert.equal(found.data.captures.length, 5);
      const recall = await request("/api/recall", "POST", {
        question:
          "Why did the Atlas pilot change from twelve volunteers to three?",
      });
      assert.equal(recall.status, 200);
      assert.equal(recall.data.mode, "disabled");
      assert.deepEqual(recall.data.evidence, []);
      const followup = await request("/api/recall", "POST", {
        question: "What does Harbor depend on?",
        context: "Why did the Atlas pilot change?",
      });
      assert.equal(followup.status, 200);
      assert.deepEqual(followup.data.evidence, []);
      steps.remember = {
        originalKeywordRetrievalVerified: true,
        liveRecallAndFollowup:
          "blocked by provider; correctly abstains without processed evidence",
      };
      const source = await request(`/api/captures/${captures[1].id}`);
      assert.equal(source.data.capture.originalText, corpus[1]);
      steps.originalSource = { verified: true };
      const graph = await request("/api/graph");
      assert.equal(graph.status, 200);
      assert.equal(graph.data.captures.length, 5);
      assert.deepEqual(graph.data.nodes, []);
      assert.deepEqual(graph.data.edges, []);
      steps.explore = {
        originalProjectionVerified: true,
        noInventedRelationships: true,
        liveEvidenceHandoff:
          "blocked until real extraction; existing fixture browser proof remains separate",
      };
      const corrected = await request(
        `/api/captures/${captures[4].id}/corrections`,
        "POST",
        {
          text: "Synthetic interpretation: Friday is the corrected review date. Preserve the original Thursday note.",
          expectedVersion: 0,
          idempotencyKey: crypto.randomUUID(),
        },
      );
      assert.equal(corrected.status, 201);
      const history = await request(
        `/api/captures/${captures[4].id}/corrections`,
      );
      assert.equal(history.data.corrections[0].version, 1);
      assert.equal(
        (await request(`/api/captures/${captures[4].id}`)).data.capture
          .originalText,
        corpus[4],
      );
      steps.correction = {
        versionHistoryAndOriginalVerified: true,
        derivedReprocessing: "blocked; no live-model claim",
      };
      const deleted = await request(
        `/api/captures/${captures[0].id}`,
        "DELETE",
      );
      assert.equal(deleted.status, 200);
      assert.equal(
        (await request(`/api/captures/${captures[0].id}`)).status,
        404,
      );
      const afterGraph = await request("/api/graph");
      assert(
        !afterGraph.data.captures.some(
          (item: { id: string }) => item.id === captures[0].id,
        ),
      );
      const exported = await request("/api/export");
      assert.equal(exported.status, 200);
      assert(
        !exported.data.captures.some(
          (item: { id: string }) => item.id === captures[0].id,
        ),
      );
      steps.deletion = {
        activeOriginalProjectionAndExportExclusionVerified: true,
      };
      await restartDatabase();
      assert.equal(
        (await request(`/api/captures/${captures[1].id}`)).data.capture
          .originalText,
        corpus[1],
      );
      assert.equal(
        (await request(`/api/captures/${captures[4].id}/corrections`)).data
          .corrections[0].version,
        1,
      );
      assert.equal(
        (await request(`/api/captures/${captures[0].id}`)).status,
        404,
      );
      steps.restart = {
        survivingOriginalAndCorrectionVerified: true,
        deletedSourceStillAbsent: true,
      };
      receipts.independentLocalStepsPassed = true;
    },
    [
      {
        name: "runtime_close",
        run: async () => {
          if (runtime)
            await new Promise<void>((resolve, reject) =>
              runtime!.close((error) => (error ? reject(error) : resolve())),
            );
        },
      },
      {
        name: "synthetic_user_delete",
        run: async () => {
          await pool.query("DELETE FROM users WHERE id=$1", [owner]);
        },
      },
      { name: "pool_end", run: () => pool.end() },
    ],
    async () => {
      await mkdir("tests/evidence/private-pilot", { recursive: true });
      const receipt =
        "tests/evidence/private-pilot/controlled-memory-journey.json";
      const temporary = receipt + "." + crypto.randomUUID() + ".tmp";
      try {
        await writeFile(temporary, JSON.stringify(receipts, null, 2) + "\n", {
          flag: "wx",
        });
        await rename(temporary, receipt);
      } catch (error) {
        // A failed write/rename must preserve both the old receipt and its
        // original failure, even if removing the temporary file also fails.
        try {
          await rm(temporary, { force: true });
        } catch {
          console.error("acceptance_temporary_receipt_cleanup_failed");
        }
        throw error;
      }
    },
  );
  console.log(
    "PASS: synthetic authenticated HTTP capture/retry, original retrieval, correction/export/deletion, honest processing abstention and PostgreSQL restart. Real-provider gate remains BLOCKED.",
  );
} catch (error) {
  // Preserve failures in AcceptanceFailure for inspection without logging private
  // assertion values, database errors, credentials or provider response bodies.
  console.error(
    "FAIL: controlled synthetic acceptance did not complete successfully.",
  );
  if (error instanceof AcceptanceFailure) {
    if (error.runFailed) console.error("acceptance_run_failed");
    for (const name of error.cleanupFailures)
      console.error(`acceptance_cleanup_failed:${name}`);
  } else {
    console.error("acceptance_receipt_publication_failed");
  }
  process.exitCode = 1;
}
