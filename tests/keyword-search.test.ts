import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { CaptureList } from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { parseConfig } from "@monolith/config";
import { createApp } from "../apps/api/src/app";
import { testPool } from "./db";

const pool = testPool();
const owner = "keyword-search";
const captures = new CaptureRepository(pool);
const app = createApp(
  captures,
  parseConfig({
    NODE_ENV: "development",
    AUTH_MODE: "development",
    DEV_USER_ID: owner,
    APP_ORIGIN: "http://localhost:5173",
    DATABASE_URL: "postgresql://unused/db",
  }),
);
beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

async function note(text: string, who = owner) {
  return (
    await captures.create(who, {
      originalText: text,
      capturedAt: "2026-03-03T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    })
  ).capture.id;
}
const search = async (q: string, cursor?: string) =>
  (await (
    await app.request(
      "/api/captures?" + new URLSearchParams({ q, ...(cursor && { cursor }) }),
    )
  ).json()) as CaptureList;
const ids = async (q: string) => (await search(q)).captures.map((c) => c.id);

test("all words match in any order, with exact phrases first", async () => {
  const phrase = await note("The utility delayed the start.");
  const scattered = await note("A delayed reply.\nThe utility called.");
  const one = await note("The utility called.");
  expect(await ids("utility delayed")).toEqual([phrase, scattered]);
  expect(await ids("delayed, utility!")).toEqual([scattered, phrase]);
  expect(await ids("utility")).toContain(one);
});

test("the effective title and tags are searched with the current text", async () => {
  const id = await note("Call at noon.");
  await pool.query(
    `INSERT INTO note_organization_overrides(owner_id,capture_id,version,title,tags,excluded_collections)
     VALUES ($1,$2,1,'Riverside substation','{Temporary power}','{}')`,
    [owner, id],
  );
  expect(await ids("riverside")).toEqual([id]);
  expect(await ids("temporary power")).toEqual([id]);
  expect(await ids("noon substation")).toEqual([id]);
  await note("Call at noon.", "someone-else");
  expect(await ids("noon")).toEqual([id]);
  await captures.revise(owner, id, {
    text: "Visit at dusk.",
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect(await ids("noon")).toEqual([]);
});

test("LIKE wildcards are literal", async () => {
  const literal = await note("Load is 100% on feed_a \\ north.");
  await note("Load is 100 on feedXa north.");
  expect(await ids("100%")).toEqual([literal]);
  expect(await ids("feed_a")).toEqual([literal]);
  expect(await ids("\\")).toEqual([literal]);
  expect(await ids("%")).toEqual([literal]);
});

test("pages keep exact matches first without repeating or skipping", async () => {
  const exact: string[] = [];
  const loose: string[] = [];
  for (let i = 0; i < 20; i++) {
    exact.push(await note(`red pump ${i}`));
    loose.push(await note(`pump ${i} is red`));
  }
  const first = await search("red pump");
  const second = await search("red pump", first.nextCursor!);
  const all = [...first.captures, ...second.captures].map((c) => c.id);
  expect(second.nextCursor).toBeNull();
  expect(new Set(all.slice(0, 20))).toEqual(new Set(exact));
  expect(new Set(all.slice(20))).toEqual(new Set(loose));
  expect(all).toHaveLength(40);
});
