import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { recallRequest } from "../apps/web/src/recall-request";
import { openCitations, sameRun } from "./recall-benchmark/run-checks.mts";
import { testPool } from "./db";

const pool = testPool();
const owner = "note-run-owner";
beforeAll(async () => {
  await migrate(pool);
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());

test("the runner opens each citation itself, and counts nearest notes apart", async () => {
  const captures = new CaptureRepository(pool);
  const { capture } = await captures.create(owner, {
    originalText: "The pump is red.",
    capturedAt: "2026-03-05T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  const passage = {
    captureId: capture.id,
    noteVersion: 0,
    spanStart: 0,
    spanEnd: 16,
    quote: "The pump is red.",
  };
  const reply = {
    parts: [{ kind: "claim", passages: [1] }],
    directPassages: [passage, passage],
  };
  expect(await openCitations(pool, owner, reply)).toEqual({
    citations: { valid: 1, total: 1 },
    nearest: { valid: 0, total: 0 },
  });
  expect(
    await openCitations(pool, owner, {
      parts: [{ kind: "unknown" }],
      directPassages: [passage],
    }),
  ).toEqual({
    citations: { valid: 0, total: 0 },
    nearest: { valid: 1, total: 1 },
  });
  await captures.revise(owner, capture.id, {
    text: "The pump is blue.",
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect((await openCitations(pool, owner, reply)).citations).toEqual({
    valid: 0,
    total: 1,
  });
});

test("a run is resumed only at the same commit and time zone", () => {
  const run = {
    sha256: { notes: "a" },
    models: { mode: "local" },
    gitSha: "1",
    dirty: false,
    timeZone: "UTC",
  };
  expect(sameRun({ ...run, resumed: 3 }, run)).toBe(true);
  for (const other of [
    { gitSha: "2" },
    { dirty: true },
    { timeZone: "America/Chicago" },
  ])
    expect(sameRun(run, { ...run, ...other })).toBe(false);
});

test("the score counts fallbacks and those that alone declined", () => {
  const folder = mkdtempSync(join(tmpdir(), "score-"));
  const key = (id: string, answerable: boolean) =>
    JSON.stringify({
      id,
      category: "c",
      answerable,
      requiredFacts: [],
      forbidden: [],
      requiredNoteIds: [],
    });
  const result = (id: string, fallback: string | null) => ({
    id,
    question: id,
    parts: [],
    disposition: fallback ? null : "unknown",
    fallback,
    latencyMs: 1,
    citations: { valid: 0, total: 0 },
    nearest: { valid: 2, total: 2 },
  });
  writeFileSync(
    join(folder, "key.jsonl"),
    [key("a", false), key("b", false), key("d", true)].join("\n"),
  );
  writeFileSync(
    join(folder, "run.json"),
    JSON.stringify({
      results: [
        result("a", "unavailable"),
        result("b", null),
        result("d", "unavailable"),
      ],
    }),
  );
  try {
    const printed = execFileSync(
      process.execPath,
      [
        "tests/recall-benchmark/score-answers.mjs",
        join(folder, "run.json"),
        join(folder, "key.jsonl"),
      ],
      { encoding: "utf8" },
    );
    expect(printed).toContain("NOT IN YOUR NOTES: 2/2");
    expect(printed).toContain("nearest notes that open: 6/6");
    expect(printed).toContain(
      "written answer unavailable: 2, of which not in your notes and declined only by that: 1",
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("with note answers off the question is sent and waited for as without them", () => {
  expect(recallRequest("Where?", undefined, false)).toEqual({
    body: '{"question":"Where?"}',
    timeoutMs: 30_000,
  });
  expect(recallRequest("Where?", "Before", false).body).toBe(
    '{"question":"Where?","context":"Before"}',
  );
  const on = recallRequest("Where?", undefined, true);
  expect(on.timeoutMs).toBe(90_000);
  expect(JSON.parse(on.body).timeZone).toEqual(expect.any(String));
});
