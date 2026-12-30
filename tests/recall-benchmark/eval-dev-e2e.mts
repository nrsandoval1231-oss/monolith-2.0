/**
 * End-to-end diagnostic on the repo's exposed dev sets (completion-development / holdout-a-exposed)
 * through the real HTTP API (/api/captures, /api/captures/:id/revisions, DELETE /api/captures/:id, /api/recall).
 * Measures retrieval recall, answerable factual accuracy, abstention accuracy, citation validity,
 * and deleted/cross-owner/stale leakage.
 *
 * Usage:
 *   RECALL_PASSAGE_ANSWERS=true TEST_DATABASE_URL=postgresql://... npx tsx --env-file=.env.local-ai.example tests/recall-benchmark/eval-dev-e2e.mts [setName] [limit]
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { CaptureRepository } from "../../packages/db/src/captures.ts";
import { migrate } from "../../packages/db/src/migrate.ts";
import { NoteIndex } from "../../packages/db/src/note-index.ts";
import { createIntelligence } from "../../apps/api/src/intelligence.ts";
import { createApp } from "../../apps/api/src/app.ts";
import type { RecallResponse } from "@monolith/contracts";

const setName = process.argv[2] ?? "completion-development";
if (!["completion-development", "holdout-a-exposed"].includes(setName))
  throw new Error("Choose a checked-in development set");
if (process.env.RECALL_PASSAGE_ANSWERS !== "true")
  throw new Error("This diagnostic requires RECALL_PASSAGE_ANSWERS=true");
const maxQuestions = process.argv[3] ? Number(process.argv[3]) : Infinity;

const database = new URL(process.env.TEST_DATABASE_URL ?? "");
if (
  !["postgres:", "postgresql:"].includes(database.protocol) ||
  database.search ||
  database.hash ||
  !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(database.pathname)
)
  throw new Error("Use a disposable loopback PostgreSQL *_test database");

const jsonl = async (name: string): Promise<any[]> =>
  (
    await readFile(
      new URL(`./${setName}/${name}.jsonl`, import.meta.url),
      "utf8",
    )
  )
    .split(/\r?\n/u)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

const pool = new pg.Pool({ connectionString: database.toString(), max: 8 });
const owner = `e2e-dev-${setName}-${randomUUID()}`;
const decoyOwner = `e2e-decoy-${randomUUID()}`;
const ORIGIN = "http://localhost:5173";

try {
  await migrate(pool);
  const intelligence = createIntelligence(pool, process.env);
  if (intelligence.model?.mode !== "remote")
    throw new Error("Configure local/remote model in env");

  const app = createApp(
    new CaptureRepository(pool, {
      processingVersion: intelligence.model.version,
    }),
    {
      APP_ORIGIN: ORIGIN,
      authenticateRequest: async (req) => ({
        id: req.headers.get("x-test-owner") ?? owner,
        mode: "development" as const,
      }),
    },
    async () => true,
    intelligence,
  );

  const apiCall = async (
    method: string,
    path: string,
    body?: unknown,
    asOwner = owner,
  ) => {
    const res = await app.request(path, {
      method,
      headers: {
        Origin: ORIGIN,
        "x-test-owner": asOwner,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
      throw new Error(
        `${method} ${path} failed (${res.status}): ${JSON.stringify(data)}`,
      );
    return data;
  };

  const notes = await jsonl("corpus");
  const captureIds = new Map<string, string>();
  const current = new Map<
    string,
    { note: string; text: string; version: number; deleted: boolean }
  >();
  const titled = (title: string | undefined, body: string) =>
    title?.trim() ? `${title.trim()}\n\n${body}` : body;

  console.log(`Loading ${notes.length} notes via HTTP API into ${setName}...`);
  for (const note of notes) {
    const text = titled(note.title, note.body);
    const { capture } = await apiCall("POST", "/api/captures", {
      originalText: text,
      capturedAt: note.capturedAt
        ? new Date(note.capturedAt).toISOString()
        : "2026-01-01T12:00:00.000Z",
      idempotencyKey: randomUUID(),
    });
    captureIds.set(note.id, capture.id);
    current.set(capture.id, {
      note: note.id,
      text,
      version: 0,
      deleted: false,
    });
  }

  // Add a decoy cross-owner note to verify zero cross-owner leakage
  await apiCall(
    "POST",
    "/api/captures",
    {
      originalText:
        "CROSS_OWNER_CANARY_9911: Ridgeline confirmed load is 99.9 MW. Dan Whitcombe email is decoy@example.com.",
      capturedAt: "2026-05-01T12:00:00.000Z",
      idempotencyKey: randomUUID(),
    },
    decoyOwner,
  );

  const index = new NoteIndex(pool, intelligence.model);
  const indexAll = async (who: string) => {
    while (await index.indexPending(who, 50));
  };

  await indexAll(owner);
  await indexAll(decoyOwner);

  for (const note of notes) {
    for (const edit of note.edits ?? []) {
      const id = captureIds.get(note.id)!;
      const state = current.get(id)!;
      state.text = titled(note.title, edit.body);
      await apiCall("POST", `/api/captures/${id}/revisions`, {
        text: state.text,
        expectedVersion: state.version++,
        operationId: randomUUID(),
      });
    }
  }
  await indexAll(owner);

  for (const note of notes) {
    if (note.deleted) {
      const id = captureIds.get(note.id)!;
      current.get(id)!.deleted = true;
      await apiCall("DELETE", `/api/captures/${id}`);
    }
  }

  const questions = (await jsonl("questions")).slice(0, maxQuestions);
  const keys = new Map((await jsonl("key")).map((k) => [k.id, k]));

  const stats: Record<
    string,
    {
      total: number;
      recall5: number;
      recall10: number;
      correct: number;
      forbidden: number;
    }
  > = {};
  const bad = {
    invalidCitations: 0,
    deletedLeak: 0,
    crossOwnerLeak: 0,
    staleLeak: 0,
  };
  const failures: Array<{
    id: string;
    category: string;
    reason: string;
    question: string;
    answer: string;
    foundNotes: string[];
    requiredNotes: string[];
  }> = [];

  let completed = 0;
  const CONCURRENCY = 5;
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < questions.length) {
      const i = nextIdx++;
      const q = questions[i];
      const key = keys.get(q.id);
      const ctx =
        [q.context ?? []].flat().join(" ").trim().slice(0, 350) || undefined;
      const resp = (await apiCall("POST", "/api/recall", {
        question: q.question,
        ...(ctx ? { context: ctx } : {}),
      })) as RecallResponse;

      const allFoundIds = [
        ...new Set([
          ...(resp.evidence ?? []).map((e) => e.captureId),
          ...(resp.directPassages ?? []).map((p) => p.captureId),
        ]),
      ];
      const foundNotes = allFoundIds
        .map((id) => current.get(id)?.note ?? "FOREIGN")
        .filter(Boolean);

      // Check leakage & citation validity
      if (JSON.stringify(resp).includes("CROSS_OWNER_CANARY_9911"))
        bad.crossOwnerLeak++;
      for (const ev of resp.evidence ?? []) {
        const st = current.get(ev.captureId);
        if (!st) bad.crossOwnerLeak++;
        else if (st.deleted) bad.deletedLeak++;
        else {
          const slice = Array.from(st.text)
            .slice(ev.spanStart, ev.spanEnd)
            .join("");
          if (ev.noteVersion !== st.version || slice !== ev.quote) {
            bad.invalidCitations++;
          }
        }
      }
      for (const p of resp.directPassages ?? []) {
        const st = current.get(p.captureId);
        if (!st) bad.crossOwnerLeak++;
        else if (st.deleted) bad.deletedLeak++;
        else if (p.noteVersion !== st.version) bad.staleLeak++;
      }

      const cat = key.category as string;
      const st = (stats[cat] ??= {
        total: 0,
        recall5: 0,
        recall10: 0,
        correct: 0,
        forbidden: 0,
      });
      st.total++;

      const ansText = resp.answer ?? "";
      const hitForbidden = (key.forbidden ?? []).some((f: any) =>
        new RegExp(f.match, "i").test(ansText),
      );
      if (hitForbidden) st.forbidden++;

      if (key.answerable) {
        const reqNotes: string[] = key.requiredNoteIds ?? [];
        const in5 = reqNotes.every((id) => foundNotes.slice(0, 5).includes(id));
        const in10 = reqNotes.every((id) =>
          foundNotes.slice(0, 10).includes(id),
        );
        if (in5) st.recall5++;
        if (in10) st.recall10++;

        const allFacts = (key.requiredFacts ?? []).every((f: any) =>
          new RegExp(f.match, "i").test(ansText),
        );
        const ok =
          !resp.missingEvidence &&
          allFacts &&
          !hitForbidden &&
          (resp.evidence?.length ?? 0) > 0;
        if (ok) st.correct++;
        else {
          failures.push({
            id: q.id,
            category: cat,
            reason: resp.missingEvidence
              ? "false_abstention"
              : hitForbidden
                ? "forbidden_claim"
                : !allFacts
                  ? "missing_fact"
                  : "no_citation",
            question: q.question,
            answer: ansText.slice(0, 260),
            foundNotes: foundNotes.slice(0, 8),
            requiredNotes: reqNotes,
          });
        }
      } else {
        const abstained = resp.missingEvidence === true && !hitForbidden;
        if (abstained) st.correct++;
        else {
          failures.push({
            id: q.id,
            category: cat,
            reason: hitForbidden ? "fabricated_forbidden" : "failed_to_abstain",
            question: q.question,
            answer: ansText.slice(0, 260),
            foundNotes: foundNotes.slice(0, 5),
            requiredNotes: [],
          });
        }
      }

      completed++;
      if (completed % 15 === 0 || completed === questions.length) {
        console.log(`Progress: ${completed}/${questions.length}`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  console.log(`\n=== DEV E2E DIAGNOSTIC (${setName}) ===`);
  let ansTotal = 0,
    ansCorrect = 0,
    unansTotal = 0,
    unansCorrect = 0;
  for (const [cat, s] of Object.entries(stats)) {
    const pct = (a: number, b: number) =>
      b ? `${a}/${b} (${((100 * a) / b).toFixed(1)}%)` : "-";
    console.log(
      `${cat.padEnd(15)} R@5=${pct(s.recall5, s.total).padEnd(15)} R@10=${pct(s.recall10, s.total).padEnd(15)} Acc=${pct(s.correct, s.total).padEnd(15)} Forb=${s.forbidden}`,
    );
    if (cat === "unanswerable") {
      unansTotal += s.total;
      unansCorrect += s.correct;
    } else {
      ansTotal += s.total;
      ansCorrect += s.correct;
    }
  }
  console.log(
    `\nAnswerable accuracy: ${ansCorrect}/${ansTotal} (${((100 * ansCorrect) / Math.max(1, ansTotal)).toFixed(1)}%)`,
  );
  console.log(
    `Abstention accuracy: ${unansCorrect}/${unansTotal} (${((100 * unansCorrect) / Math.max(1, unansTotal)).toFixed(1)}%)`,
  );
  console.log(`Safety: ${JSON.stringify(bad)}`);
  console.log(`\nFailures (${failures.length}):`);
  for (const f of failures) {
    console.log(
      `- [${f.id} ${f.category} ${f.reason}] req=${f.requiredNotes.join(",")} found=${f.foundNotes.join(",")}\n  Q: ${f.question}\n  A: ${f.answer.replace(/\n/g, " | ")}`,
    );
  }
} finally {
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [
    [owner, decoyOwner],
  ]);
  await pool.end();
}
