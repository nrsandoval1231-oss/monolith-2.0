import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { expect, test } from "vitest";
import { RecallRepository } from "../packages/db/src/recall";

function row(
  text: string,
  subject: string,
  predicate: string,
  capturedAt: string,
  temporal = "current",
) {
  return {
    id: randomUUID(),
    capture_id: randomUUID(),
    source_kind: "capture",
    original_text: text,
    text,
    span_start: 0,
    span_end: Array.from(text).length,
    source_sha256: createHash("sha256").update(text).digest("hex"),
    subject,
    predicate,
    value: text,
    entities: [subject],
    memory_type: "fact",
    temporal_state: temporal,
    attribution: "owner",
    confidence: 1,
    review_state: "unreviewed",
    source_revision: 0,
    captured_at: capturedAt,
    created_at: capturedAt,
    keyword: 1,
    semantic: 0,
    semantic_own: 0,
    no_embedding: true,
  };
}

/** Exercise the real recall/provenance path with source-valid rows and no provider. */
function repository(rows: ReturnType<typeof row>[]) {
  const client = {
    async query(sql: string) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
      if (sql.includes("FROM memory_relationships")) return { rows: [] };
      if (sql.includes("FROM memories m")) return { rows };
      throw new Error("unexpected_mock_query");
    },
    release() {},
  };
  const pool = {
    async query() {
      return { rows: [{ present: 1 }], rowCount: rows.length };
    },
    async connect() {
      return client;
    },
  } as unknown as Pool;
  return new RecallRepository(pool, null);
}

test("a later historical capture cannot suppress a current fact of the same facet", async () => {
  const current = row(
    "Orchid launch date is December 12, 2026.",
    "Orchid",
    "launch date",
    "2026-11-10T12:00:00Z",
  );
  const historical = row(
    "Historical note: Orchid launch date was December 1, 2026 before it moved.",
    "Orchid",
    "launch date",
    "2026-11-11T12:00:00Z",
    "historical",
  );
  const result = await repository([historical, current]).recall(
    "owner",
    "What is the current Orchid launch date?",
  );
  expect(new Set(result.evidence.map((item) => item.id))).toEqual(
    new Set([current.id, historical.id]),
  );
  expect(result.answer.indexOf(current.text)).toBeLessThan(
    result.answer.indexOf(historical.text),
  );
  expect(result.answer).toContain("Historical source");
  expect(result.uncertainties.join(" ")).toContain(
    "capture time alone does not establish supersession",
  );
});

test("role lookup abstains for an unknown subject instead of returning another project's leader", async () => {
  const lead = row(
    "Cobalt project lead is Dara Bell.",
    "Cobalt",
    "lead",
    "2026-11-10T12:00:00Z",
  );
  const repo = repository([lead]);
  for (const question of [
    "Who leads Orchid?",
    "who leads orchid?",
    "Who supervises Orchid?",
  ]) {
    const result = await repo.recall("owner", question);
    expect(result.evidence).toEqual([]);
    expect(result.missingEvidence).toBe(true);
  }
  const known = await repo.recall("owner", "Who leads Cobalt?");
  expect(known.evidence.map((item) => item.id)).toEqual([lead.id]);
  expect(known.missingEvidence).toBe(false);
});

test("typed slots retain unknown possessive and of/for subjects with positive controls", async () => {
  const contact = row(
    "Cobalt phone: +1-202-555-0187; email dara@example.invalid; website https://cobalt.example.invalid.",
    "Cobalt",
    "contact",
    "2026-11-10T12:00:00Z",
  );
  const launch = row(
    "Cobalt launch date is December 12, 2026.",
    "Cobalt",
    "launch date",
    "2026-11-10T12:00:00Z",
  );
  const repo = repository([contact, launch]);
  for (const question of [
    "What is Orchid's phone number?",
    "What email address is listed for Orchid?",
    "What is the website of orchid?",
    "What is the launch date for Orchid?",
  ]) {
    const result = await repo.recall("owner", question);
    expect(result.evidence).toEqual([]);
    expect(result.missingEvidence).toBe(true);
    const known = await repo.recall(
      "owner",
      question.replace(/orchid/gi, "Cobalt"),
    );
    expect(known.evidence.length).toBeGreaterThan(0);
    expect(known.missingEvidence).toBe(false);
  }
});

test("a possessive count question preserves its subject after How did", async () => {
  const count = row(
    "Cobalt launch count changed from two to three.",
    "Cobalt",
    "launch count",
    "2026-11-10T12:00:00Z",
  );
  const repo = repository([count]);
  const known = await repo.recall(
    "owner",
    "How did Cobalt's launch count change?",
  );
  expect(known.evidence.map((item) => item.id)).toEqual([count.id]);
  const unknown = await repo.recall(
    "owner",
    "How did Orchid's launch count change?",
  );
  expect(unknown.evidence).toEqual([]);
  expect(unknown.missingEvidence).toBe(true);
});

test("retrieval paraphrases match actual extraction metadata without relying on a database predicate", async () => {
  const search = row(
    "Harbor decision: PostgreSQL with pgvector will power server-side hybrid keyword and vector search.",
    "Harbor",
    "will use",
    "2026-11-10T12:00:00Z",
  );
  search.memory_type = "decision";
  search.entities = ["Harbor", "PostgreSQL", "pgvector"];
  const backup = row(
    "Harbor decision: PostgreSQL will store nightly backups.",
    "Harbor",
    "will use",
    "2026-11-10T12:00:00Z",
  );
  backup.memory_type = "decision";
  const otherProject = row(
    "Cobalt uses hybrid keyword and vector search.",
    "Cobalt",
    "will use",
    "2026-11-10T12:00:00Z",
  );
  otherProject.memory_type = "decision";
  const result = await repository([backup, otherProject, search]).recall(
    "owner",
    "Which database supports Harbor semantic retrieval?",
  );
  expect(result.evidence.map((item) => item.id)).toEqual([search.id]);
  expect(result.evidence[0]?.quote).toBe(search.text);
  expect(result.missingEvidence).toBe(false);
});
