import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ acquired: true, clients: [] as any[] }));
vi.mock("pg", () => ({
  default: {
    Client: class {
      handlers = new Map<string, Function[]>();
      ended = false;
      on(name: string, fn: Function) { this.handlers.set(name, [...(this.handlers.get(name) ?? []), fn]); return this; }
      emit(name: string, value?: unknown) { for (const fn of this.handlers.get(name) ?? []) fn(value); }
      async connect() { state.clients.push(this); }
      async query(sql: string) {
        if (sql.includes("try_advisory")) return { rows: [{ acquired: state.acquired }] };
        return { rows: [] };
      }
      async end() { this.ended = true; }
    },
  },
}));

describe("personal backup advisory lock", () => {
  afterEach(() => { state.acquired = true; state.clients.length = 0; });

  it("skips a concurrent run without releasing the active owner's lock", async () => {
    const { acquireBackupLock } = await import("../infra/personal/backup-lock.mjs");
    const lock = await acquireBackupLock("postgres://test");
    expect(lock).not.toBeNull();
    state.acquired = false;
    const competing = await acquireBackupLock("postgres://test");
    expect(competing).toBeNull();
    expect(state.clients[0].ended).toBe(false);
    await lock!.release();
    expect(state.clients[0].ended).toBe(true);
  });

  it("aborts active work after the owning database session dies", async () => {
    const { acquireBackupLock } = await import("../infra/personal/backup-lock.mjs");
    const lock = await acquireBackupLock("postgres://test");
    state.clients[0].emit("error", new Error("simulated process/session death"));
    expect(lock!.signal.aborted).toBe(true);
    await lock!.release();
  });
});
