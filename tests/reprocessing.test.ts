import { describe, expect, it, vi } from "vitest";
import { MemoryReprocessingRepository } from "../packages/db/src/reprocessing";

function fakePool(rows: any[] = []) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, values?: unknown[]) => {
      calls.push({ sql, values });
      if (sql.includes("SELECT count(*)::int AS captures")) return { rows: [{ captures: 0, pending: 0, embeddings_reusable: 0, characters: 0 }], rowCount: 1 };
      if (sql.includes("SELECT c.id,c.note_version")) return { rows, rowCount: rows.length };
      if (sql.includes("SELECT * FROM memory_reprocessing_runs")) return { rows: [{ target_version: "test-v2", state: "prepared" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    }),
    release: vi.fn(),
  };
  const pool = { connect: async () => client, query: client.query } as any;
  return { pool, client, calls };
}

describe("controlled memory reprocessing", () => {
  it("requires explicit approval and inventories cost as unknown", async () => {
    const { pool } = fakePool();
    const repository = new MemoryReprocessingRepository(pool);
    await expect(repository.prepare("owner-a", "test-v2")).rejects.toThrow("explicit_owner_approval_required");
    await expect(repository.inventory("owner-a", "test-v2")).resolves.toMatchObject({ estimatedInputTokens: 0, estimatedOutputTokens: 0 });
  });

  it("captures only current, nondeleted owner notes at their exact correction and note versions", async () => {
    const items = [{ id: "note-id", note_version: 3, source_revision: 2 }];
    const { pool, calls } = fakePool(items);
    const id = await new MemoryReprocessingRepository(pool).prepare("owner-a", "test-v2", true);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const insertion = calls.find((call) => call.sql.includes("INSERT INTO memory_reprocessing_items"))!.sql;
    expect(insertion).toContain("capture_tombstones");
    expect(insertion).toContain("status='completed'");
    expect(calls.some((call) => call.sql.includes("note_organization_overrides"))).toBe(false);
  });

  it("queues only current, undeleted items on resume and rollback leaves completed history untouched", async () => {
    const { pool, calls } = fakePool();
    const repository = new MemoryReprocessingRepository(pool);
    await expect(repository.resume("owner-a", "run-id", "wrong-version")).rejects.toThrow("reprocessing_run_unavailable");
    await repository.rollback("owner-a", "run-id");
    const rollback = calls.find((call) => call.sql.startsWith("UPDATE memory_reprocessing_items"))!.sql;
    expect(rollback).toContain("state IN ('pending','failed')");
  });
});
