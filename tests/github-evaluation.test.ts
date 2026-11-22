import { createApp } from "../apps/api/src/app";
import { GithubService } from "../apps/api/src/github-service";
import { GithubClient } from "../packages/memory/src/github";
import { CaptureRepository } from "@monolith/db";
import { parseConfig } from "@monolith/config";
import { queueHealth } from "../packages/db/src/jobs";
import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { OwnerModel, CandidateInput } from "@monolith/contracts";
import { fixtureVector } from "../packages/memory/src/fixtures";
import { testPool } from "./db";
import { migrate } from "../packages/db/src/migrate";
import { GithubRepository } from "../packages/db/src/github";
import { ProcessingRepository } from "../packages/db/src/processing";
import { RecallRepository } from "../packages/db/src/recall";
const pool = testPool(),
  db = new GithubRepository(pool),
  sha = "a".repeat(40),
  names = ["Monolith", "Orloom", "Foxglove", "gl3", "APEX"];
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const model: OwnerModel = {
  mode: "fixture",
  model: "github-synthetic-v1",
  embeddingModel: "github-synthetic-v1",
  dimensions: 32,
  version: "github-synthetic-v1",
  async extract(_owner, s) {
    const name = names.find((n) => s.originalText.startsWith(n)) ?? "Monolith";
    const quotes = s.originalText.match(/[^.]+\./g) ?? [];
    const candidates: CandidateInput[] = quotes.map((quote, index) => {
      const at = s.originalText.indexOf(quote);
      const text = quote.trim();
      return {
        kind: text.includes("chose") ? "decision" : "project",
        source: "capture",
        start: Array.from(s.originalText.slice(0, at + quote.indexOf(text)))
          .length,
        end: Array.from(s.originalText.slice(0, at + quote.length)).length,
        subject: name,
        predicate: text.includes("uses")
          ? "architecture"
          : text.includes("chose")
            ? "storage decision"
            : "purpose",
        value: text,
        entities: [name],
        temporal: "current",
        attribution: "third_party",
        confidence: 1,
        durable: true,
        rationale: text.includes("because"),
        claimStatus: "reported_implemented",
      };
    });
    return { candidates, usage };
  },
  async embed(_owner, texts) {
    return { vectors: texts.map((t) => fixtureVector(t)), usage };
  },
};
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());
test("five-project synthetic intelligence: architecture, rationale, citations, scope, conflicts and verification abstention", async () => {
  await db.connect("pilot", "11", "synthetic");
  const metadata = names.map((name, i) => ({
    id: 101 + i,
    full_name: "synthetic/" + name.toLowerCase(),
    description: `Synthetic ${name} project`,
    default_branch: "main",
    private: true,
  }));
  const service = new GithubService(
    db,
    { mode: "test", approved: true },
    async () =>
      new GithubClient("synthetic", async (input) => {
        const path = new URL(String(input)).pathname;
        if (path === "/installation/repositories")
          return Response.json({ repositories: metadata, total_count: 5 });
        // Content is addressed by immutable repository id: /repositories/{id}/... ; metadata is /repositories/{id}.
        const byId = path.match(/^\/repositories\/(\d+)(\/.*)?$/)!;
        if (path.startsWith("/repositories/") && !byId[2])
          return Response.json(metadata.find((r) => String(r.id) === byId[1]));
        const name = names[Number(byId[1]) - 101];
        const text = `${name} understands project evidence. ${name} uses PostgreSQL. ${name} chose PostgreSQL because durable evidence matters.`;
        return Response.json(
          path.includes("/commits/")
            ? { sha, commit: { tree: { sha } } }
            : path.includes("/git/trees/")
              ? {
                  truncated: false,
                  tree: [
                    {
                      path: "README.md",
                      type: "blob",
                      mode: "100644",
                      sha,
                      size: text.length,
                    },
                  ],
                }
              : { encoding: "base64", content: btoa(text) },
        );
      }),
  );
  const config = parseConfig({
    NODE_ENV: "test",
    AUTH_MODE: "development",
    DEV_USER_ID: "pilot",
    DATABASE_URL: "postgres://unused:unused@localhost/unused",
    APP_ORIGIN: "http://localhost:5173",
  });
  const app = createApp(
    new CaptureRepository(pool, { processingVersion: model.version }),
    config,
    async () => true,
    {
      model,
      processing: new ProcessingRepository(pool, model),
      recall: new RecallRepository(pool, model),
      queueHealth: (owner) => queueHealth(pool, owner),
    },
    service,
  );
  const post = async (path: string, input: unknown) => {
    const response = await app.request(path, {
      method: "POST",
      headers: {
        Origin: config.APP_ORIGIN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    });
    expect(response.status).toBeLessThan(300);
    return response.json();
  };
  const discovery = await (
    await app.request("/api/github/discover?installationId=11")
  ).json();
  expect(discovery.repositories).toHaveLength(5);
  const runs: any[] = [];
  for (let i = 0; i < 5; i++) {
    const repositoryId = String(101 + i);
    await post("/api/github/select", { installationId: "11", repositoryId });
    let run = await post("/api/github/sync", {
      repositoryId,
      idempotencyKey: crypto.randomUUID(),
    });
    for (let step = 0; step < 5 && run.status !== "completed"; step++)
      run = await post(`/api/github/runs/${run.id}/step`, {});
    expect(run.status).toBe("completed");
    expect(run.imported).toBe(1);
    runs.push(run);
  }
  const processing = new ProcessingRepository(pool, model);
  for (let i = 0; i < 3; i++) await processing.runBatch("pilot");
  const recall = new RecallRepository(pool, model);
  const answer = await post("/api/recall", {
    question: "Monolith Orloom PostgreSQL",
    repositoryIds: ["101", "102"],
  });
  expect(
    new Set(answer.evidence.map((e: any) => e.github.repositoryId)),
  ).toEqual(new Set(["101", "102"]));
  const results = [];
  for (let i = 0; i < 5; i++) {
    const r = await recall.recall("pilot", `${names[i]} PostgreSQL`, 8, [
      String(101 + i),
    ]);
    expect(r.evidence.some((e) => e.quote.includes("PostgreSQL"))).toBe(true);
    expect(
      r.evidence.every((e) => e.github?.repositoryId === String(101 + i)),
    ).toBe(true);
    for (const e of r.evidence) {
      expect(e.github?.commitSha).toBe(sha);
      expect(e.github?.url).toContain(`/blob/${sha}/README.md`);
      expect(e.attribution).toBe("third_party");
    }
    // "<Project> PostgreSQL" asks about PostgreSQL. Since 45b91f6 recall cites only sentences that support
    // the question's non-entity terms, so "<Project> understands project evidence." (which never mentions
    // PostgreSQL and matched on the project name alone before) is correctly not returned. Main returned 3.
    expect(r.evidence).toHaveLength(2);
    expect(r.evidence.every((e) => e.quote.includes("PostgreSQL"))).toBe(true);
    expect(r.evidence.map((e) => e.quote).join(" ")).not.toContain(
      "understands project evidence",
    );
    results.push({
      project: names[i],
      returned: r.evidence.length,
      correct: r.evidence.filter(
        (e) => e.github?.repositoryId === String(101 + i),
      ).length,
    });
  }
  const { GraphRepository } = await import("../packages/db/src/graph");
  const graph = await new GraphRepository(pool, "fixture").projection("pilot", {
    repositoryIds: ["101"],
  } as any);
  expect(graph?.nodes.length).toBeGreaterThan(0);
  expect(
    graph?.nodes.every((n) => n.evidence.github?.repositoryId === "101"),
  ).toBe(true);
  const why = await recall.recall(
    "pilot",
    "Why did Monolith decide PostgreSQL?",
    8,
    ["101"],
  );
  expect(
    why.evidence.some((e) => e.hasRationale && e.quote.includes("because")),
  ).toBe(true);
  const cross = await recall.recall("pilot", "Monolith Orloom PostgreSQL", 20, [
    "101",
    "102",
  ]);
  expect(new Set(cross.evidence.map((e) => e.github?.repositoryId))).toEqual(
    new Set(["101", "102"]),
  );
  expect(
    (
      await pool.query(
        "SELECT * FROM memory_relationships r JOIN memories a ON a.id=r.from_memory_id JOIN memories b ON b.id=r.to_memory_id JOIN github_versions av ON av.capture_id=a.capture_id JOIN github_versions bv ON bv.capture_id=b.capture_id WHERE av.repository_id<>bv.repository_id",
      )
    ).rowCount,
  ).toBe(0);
  const verified = await recall.recall(
    "pilot",
    "Is Monolith implementation independently verified?",
    8,
    ["101"],
  );
  expect(verified.missingEvidence).toBe(true);
  expect(verified.answer).toMatch(/cannot verify|not independently verified/i);
  const missing = await recall.recall("pilot", "quasar9982 shipping9999", 8, [
    "101",
  ]);
  expect(missing.missingEvidence).toBe(true);
  runs[0] = await db.start("pilot", "101", crypto.randomUUID());
  await db.importDocument(
    "pilot",
    runs[0].id,
    {
      path: "docs/ARCHITECTURE.md",
      type: "architecture",
      commitSha: sha,
      blobSha: sha,
      text: "Monolith uses SQLite instead.",
    },
    model.version,
  );
  await processing.runBatch("pilot");
  const conflict = await recall.recall("pilot", "Monolith", 20, ["101"]);
  expect(
    conflict.relationships.some(
      (r) =>
        r.type === "potential_conflict" || r.type === "potential_supersedes",
    ),
  ).toBe(true);
  let validCitations = 0,
    totalCitations = 0;
  for (let i = 0; i < 5; i++) {
    const result = await recall.recall("pilot", `${names[i]} PostgreSQL`, 8, [
      String(101 + i),
    ]);
    for (const item of result.evidence) {
      totalCitations++;
      const original = (
        await pool.query(
          "SELECT original_text FROM captures WHERE owner_id='pilot' AND id=$1",
          [item.captureId],
        )
      ).rows[0].original_text;
      if (
        Array.from(original).slice(item.spanStart, item.spanEnd).join("") ===
          item.quote &&
        item.github?.commitSha === sha
      )
        validCitations++;
    }
  }
  // Retained evidence changes only through `npm run evidence:github-evaluation`; a normal test run writes to a temp path.
  const evidencePath =
    process.env.GITHUB_EVALUATION_EVIDENCE_PATH ??
    join(tmpdir(), "monolith-github-evaluation.json");
  await mkdir(dirname(evidencePath), { recursive: true });
  expect(results.map((r) => [r.returned, r.correct])).toEqual(
    names.map(() => [2, 2]),
  );
  await writeFile(
    evidencePath,
    JSON.stringify(
      {
        synthetic: true,
        liveModelQuality: false,
        projects: 5,
        sourceCoverage: results.filter((r) => r.returned > 0).length / 5,
        retrievalSourcePrecision:
          results.reduce((a, r) => a + r.correct / r.returned, 0) / 5,
        retrievalSourceRecall:
          results.filter((r) => r.correct > 0).length / results.length,
        citationAccuracy: validCitations / totalCitations,
        citationCount: totalCitations,
        importAttempts: 5,
        importFailureRate:
          (
            await pool.query(
              "SELECT count(*)::int n FROM github_sync_runs WHERE status='failed'",
            )
          ).rows[0].n / 5,
        importFailureRateMeaning:
          "Five successful synthetic document ingestions, not a live GitHub reliability estimate",
        processingFailures: (
          await pool.query(
            "SELECT count(*)::int n FROM processing_jobs WHERE status='failed'",
          )
        ).rows[0].n,
        providerCostMicrousd: 0,
        costMeaning: "Deterministic fixtures only; no live cost estimate",
        results,
      },
      null,
      2,
    ) + "\n",
  );
});
test("A→B→A restores conflict suggestions without duplicate memories", async () => {
  await db.connect("pilot", "11", "synthetic");
  await db.select("pilot", "11", {
    id: "101",
    fullName: "synthetic/monolith",
    description: "",
    defaultBranch: "main",
    private: true,
  });
  const run = await db.start("pilot", "101", crypto.randomUUID());
  const process = new ProcessingRepository(pool, model),
    recall = new RecallRepository(pool, model);
  const save = (path: string, text: string, commit = sha) =>
    db.importDocument(
      "pilot",
      run.id,
      { path, type: "architecture", commitSha: commit, blobSha: sha, text },
      model.version,
    );
  await save("README.md", "Monolith uses PostgreSQL.");
  await save("docs/ARCHITECTURE.md", "Monolith uses SQLite instead.");
  await process.runBatch("pilot");
  expect(
    (await recall.recall("pilot", "Monolith", 20, ["101"])).relationships
      .length,
  ).toBeGreaterThan(0);
  await save("README.md", "Monolith understands evidence.", "b".repeat(40));
  await process.runBatch("pilot");
  const before = (await pool.query("SELECT count(*)::int n FROM memories"))
    .rows[0].n;
  await save("README.md", "Monolith uses PostgreSQL.", "c".repeat(40));
  expect(
    (await pool.query("SELECT count(*)::int n FROM memories")).rows[0].n,
  ).toBe(before);
  expect(
    (await recall.recall("pilot", "Monolith", 20, ["101"])).relationships.some(
      (r) =>
        r.type === "potential_conflict" || r.type === "potential_supersedes",
    ),
  ).toBe(true);
});
