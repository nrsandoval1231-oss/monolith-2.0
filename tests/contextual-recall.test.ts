import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  Capture,
  ContextualRecall,
  OwnerModel,
} from "@monolith/contracts";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel, riversideSources } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { testPool } from "./db";

const pool = testPool();
const owner = "synthetic-contextual-owner";
const origin = "http://localhost:5173";
const headers = { Origin: origin, "Content-Type": "application/json" };
const fixture = fixtureModel();
const emoji = "📌 ";
const gardenContinuation = " Jo needs five garden volunteers on Saturday.";
const mixed = emoji + riversideSources.revisedUpdate + gardenContinuation;
const model: OwnerModel = {
  ...fixture,
  async extract(subject, source) {
    if (source.originalText === mixed) {
      const extracted = await fixture.extract(subject, {
        ...source,
        originalText: riversideSources.revisedUpdate,
      });
      return {
        ...extracted,
        candidates: extracted.candidates.map((candidate) => ({
          ...candidate,
          start: candidate.start + Array.from(emoji).length,
          end: candidate.end + Array.from(emoji).length,
        })),
      };
    }
    if (
      source.originalText.startsWith("Riverside utility service inspection")
    ) {
      return {
        candidates: [
          {
            kind: "project",
            source: "capture",
            start: 0,
            end: Array.from(source.originalText).length,
            subject: "Riverside",
            predicate: "utility service",
            value: "",
            entities: ["Riverside"],
            attribution: "owner",
            temporal: "uncertain",
            confidence: 0.85,
            durable: true,
          },
        ],
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          embeddingTokens: 0,
          costMicrousd: 0,
        },
        organization: {
          collections: [
            { kind: "project", label: "Riverside" },
            { kind: "topic", label: "Utility service" },
          ],
        },
      };
    }
    return fixture.extract(subject, source);
  },
};
const jobs = new ProcessingRepository(pool, model);

function app(enabled = true, subject = owner) {
  return createApp(
    new CaptureRepository(
      pool,
      enabled ? { processingVersion: model.version } : {},
    ),
    parseConfig({
      NODE_ENV: "development",
      AUTH_MODE: "development",
      DEV_USER_ID: subject,
      APP_ORIGIN: origin,
      DATABASE_URL: "postgresql://unused/db",
    }),
    undefined,
    createIntelligence(pool, {
      NODE_ENV: "development",
      MEMORY_MODE: enabled ? "fixture" : "disabled",
    }),
  );
}

type App = ReturnType<typeof app>;
const enabled = app();
const disabled = app(false);
const foreign = app(true, "synthetic-contextual-outsider");
const path = (id: string) => `/api/captures/${id}`;
const request = (app: App, path: string, method: string, body?: unknown) =>
  app.request(path, { method, headers, body: JSON.stringify(body) });
const offsetAt = (text: string, word: string) =>
  Array.from(text.slice(0, text.indexOf(word) + word.length)).length;
async function read<T>(response: Response, expected = 200): Promise<T> {
  expect(response.status, await response.clone().text()).toBe(expected);
  return response.json() as Promise<T>;
}
async function create(originalText: string, day: string, api = enabled) {
  const { capture } = await read<{ capture: Capture }>(
    await request(api, "/api/captures", "POST", {
      originalText,
      capturedAt: `${day}T12:00:00.000Z`,
      idempotencyKey: crypto.randomUUID(),
    }),
    201,
  );
  return capture;
}
const contextualPath = (id: string, offset: number, version = 0) =>
  `${path(id)}/contextual-recall?version=${version}&offset=${offset}`;
async function context(id: string, offset: number, version = 0, api = enabled) {
  const response = await api.request(contextualPath(id, offset, version));
  return read<ContextualRecall>(response);
}
async function drain() {
  let count = 0;
  while (true) {
    const processed = await jobs.runBatch(owner);
    if (!processed) return count;
    count += processed;
  }
}

beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

test("context uses exact current evidence and owner titles, while unrelated writing stays silent", async () => {
  const related = await create(riversideSources.call, "2026-03-03");
  const writing = await create(mixed, "2026-03-18");
  await create(riversideSources.garden, "2026-04-02");
  const caret = offsetAt(mixed, "September");
  expect(await context(writing.id, caret)).toMatchObject({
    noteVersion: 0,
    state: "pending",
    suggestions: [],
  });
  expect(await drain()).toBe(3);
  await read(
    await request(enabled, `${path(related.id)}/organization`, "PATCH", {
      noteVersion: 0,
      operationVersion: 0,
      title: "Earlier utility update",
    }),
  );

  const ready = await context(writing.id, caret);
  expect(ready).toMatchObject({
    noteVersion: 0,
    state: "ready",
    contextKey: expect.stringMatching(/^[0-9a-f]{64}$/),
    suggestions: [
      {
        relatedTitle: "Earlier utility update",
        relationship: {
          from: { captureId: writing.id, noteVersion: 0, spanStart: 2 },
          to: {
            captureId: related.id,
            noteVersion: 0,
            capturedAt: "2026-03-03T12:00:00.000Z",
          },
        },
      },
    ],
  });
  const [suggestion] = ready.suggestions;
  const sourceById = {
    [writing.id]: mixed,
    [related.id]: related.originalText,
  };
  for (const passage of [
    suggestion.relationship.from,
    suggestion.relationship.to,
  ]) {
    expect(passage.quote).toEqual(
      Array.from(sourceById[passage.captureId])
        .slice(passage.spanStart, passage.spanEnd)
        .join(""),
    );
  }
  expect(await context(writing.id, offsetAt(mixed, "expected"))).toEqual(ready);
  expect(
    await context(writing.id, offsetAt(mixed, "volunteers")),
  ).toMatchObject({
    state: "silent",
    suggestions: [],
  });
  expect(
    (await context(writing.id, offsetAt(mixed, "volunteers"))).contextKey,
  ).not.toBe(ready.contextKey);
  expect(await context(writing.id, offsetAt(mixed, "Riverside"))).toMatchObject(
    {
      state: "silent",
      contextKey: null,
      suggestions: [],
    },
  );
  expect(await context(writing.id, caret, 0, disabled)).toEqual({
    noteVersion: 0,
    state: "silent",
    contextKey: null,
    suggestions: [],
  });
  expect(await context(writing.id, 10000)).toMatchObject({
    state: "silent",
    suggestions: [],
  });
  expect((await enabled.request(contextualPath(writing.id, -1))).status).toBe(
    400,
  );
  expect(
    (await foreign.request(contextualPath(writing.id, caret))).status,
  ).toBe(404);
});

test("rejection and deletion remove cards, while Undo only restores eligible saved revisions", async () => {
  const related = await create(riversideSources.call, "2026-03-03");
  const writing = await create(riversideSources.update, "2026-03-18");
  const caret = offsetAt(writing.originalText, "August");
  expect(await drain()).toBe(2);
  const initial = await context(writing.id, caret);
  const link = initial.suggestions[0].relationship;
  const review = async (decision: "reject" | "undo", version: number) =>
    read(
      await request(
        enabled,
        `${path(writing.id)}/relationships/${link.id}`,
        "PATCH",
        {
          decision,
          noteVersion: 0,
          version,
          basis: link.basis,
          operationId: crypto.randomUUID(),
        },
      ),
    );
  await review("reject", link.version);
  expect(await context(writing.id, caret)).toMatchObject({
    state: "silent",
    suggestions: [],
  });
  await review("undo", link.version + 1);
  expect(await context(writing.id, caret)).toMatchObject({
    state: "ready",
    suggestions: [{ relationship: { id: link.id } }],
  });
  await read(
    await request(enabled, `${path(writing.id)}/revisions`, "POST", {
      text: riversideSources.revisedUpdate,
      expectedVersion: 0,
      operationId: crypto.randomUUID(),
    }),
  );
  expect(await context(writing.id, caret)).toEqual({
    noteVersion: 1,
    state: "silent",
    contextKey: null,
    suggestions: [],
  });
  const updatedCaret = offsetAt(riversideSources.revisedUpdate, "September");
  expect(await context(writing.id, updatedCaret, 1)).toMatchObject({
    state: "pending",
    suggestions: [],
  });
  expect(await drain()).toBe(1);
  expect(await context(writing.id, updatedCaret, 1)).toMatchObject({
    state: "ready",
    suggestions: [{ relationship: { from: { noteVersion: 1 } } }],
  });
  await read(await request(enabled, path(related.id), "DELETE"));
  expect(await context(writing.id, updatedCaret, 1)).toMatchObject({
    state: "silent",
    suggestions: [],
  });
});

test("at most three distinct source excerpts remain when several notes share the same context", async () => {
  const duplicate =
    "Riverside utility service inspection mapped an older feeder.";
  await create(duplicate, "2026-03-04");
  await create(duplicate, "2026-03-05");
  await create(
    "Riverside utility service inspection logged transformer cooling.",
    "2026-03-06",
  );
  await create(
    "Riverside utility service inspection checked easement markers.",
    "2026-03-07",
  );
  const writing = await create(riversideSources.update, "2026-03-18");
  expect(await drain()).toBe(5);
  const result = await context(
    writing.id,
    offsetAt(writing.originalText, "August"),
  );
  expect(result.state).toBe("ready");
  expect(result.suggestions).toHaveLength(3);
  const excerpts = result.suggestions.map(
    ({ relationship }) => relationship.to.quote,
  );
  expect(new Set(excerpts).size).toBe(3);
  expect(excerpts).toContain(duplicate);
});

test.each([5, 15, 30])(
  "a current job delayed by %i seconds stays pending and can later publish",
  async (seconds) => {
    const related = await create(riversideSources.call, "2026-03-03");
    expect(await drain()).toBe(1);
    const writing = await create(riversideSources.update, "2026-03-18");
    const caret = offsetAt(writing.originalText, "August");
    await pool.query(
      `UPDATE processing_jobs SET available_at=now()+make_interval(secs=>$3::int)
       WHERE owner_id=$1 AND capture_id=$2`,
      [owner, writing.id, seconds],
    );

    const pending = await context(writing.id, caret);
    expect(pending).toMatchObject({ state: "pending", suggestions: [] });
    const hint = pending.retryAfterMs;
    expect(hint).toEqual(expect.any(Number));
    expect(hint).toBeGreaterThan(seconds * 1000 - 2000);
    expect(hint).toBeLessThanOrEqual(seconds * 1000);
    expect(await drain()).toBe(0);

    await pool.query(
      "UPDATE processing_jobs SET available_at=now() WHERE owner_id=$1 AND capture_id=$2",
      [owner, writing.id],
    );
    expect(await drain()).toBe(1);
    const ready = await context(writing.id, caret);
    expect(ready).toMatchObject({
      state: "ready",
      suggestions: [{ relationship: { to: { captureId: related.id } } }],
    });
    expect(ready).not.toHaveProperty("retryAfterMs");
  },
);

test("delayed retries are pending only for the current compatible nonterminal job", async () => {
  const writing = await create(riversideSources.update, "2026-03-18");
  const caret = offsetAt(writing.originalText, "August");
  const assign = (fields: string) =>
    pool.query(
      `UPDATE processing_jobs SET ${fields} WHERE owner_id=$1 AND capture_id=$2 AND source_revision=0`,
      [owner, writing.id],
    );
  await assign(
    "status='failed', attempts=1, available_at=now()+interval '30 seconds'",
  );
  expect(await context(writing.id, caret)).toMatchObject({
    state: "pending",
    retryAfterMs: expect.any(Number),
    suggestions: [],
  });
  await assign("attempts=3, finished_at=now()");
  const terminal = await context(writing.id, caret);
  expect(terminal).toMatchObject({ state: "silent", suggestions: [] });
  expect(terminal).not.toHaveProperty("retryAfterMs");

  await assign("attempts=1, finished_at=NULL");
  await read(
    await request(enabled, `${path(writing.id)}/corrections`, "POST", {
      text: "The updated utility service estimate is tentative.",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    }),
    201,
  );
  await pool.query(
    `UPDATE processing_jobs SET status='failed', attempts=3, finished_at=now()
     WHERE owner_id=$1 AND capture_id=$2 AND source_revision=1`,
    [owner, writing.id],
  );
  expect(await context(writing.id, caret)).toMatchObject({
    state: "silent",
    suggestions: [],
  });
  await pool.query(
    `UPDATE processing_jobs SET status='pending', attempts=0, finished_at=NULL,
         available_at=now()+interval '30 seconds', processor_version='incompatible-fixture'
     WHERE owner_id=$1 AND capture_id=$2 AND source_revision=1`,
    [owner, writing.id],
  );
  expect(await context(writing.id, caret)).toMatchObject({
    state: "silent",
    suggestions: [],
  });

  await read(await request(enabled, path(writing.id), "DELETE"));
  expect(
    (await enabled.request(contextualPath(writing.id, caret))).status,
  ).toBe(404);
});

test("reprocessing a rejected pair while queued and after deletion does not resurface it", async () => {
  const related = await create(riversideSources.call, "2026-03-03");
  const writing = await create(riversideSources.update, "2026-03-18");
  const caret = offsetAt(writing.originalText, "August");
  expect(await drain()).toBe(2);
  const initial = await context(writing.id, caret);
  const [{ relationship }] = initial.suggestions;
  await read(
    await request(
      enabled,
      `${path(writing.id)}/relationships/${relationship.id}`,
      "PATCH",
      {
        decision: "reject",
        noteVersion: 0,
        version: relationship.version,
        basis: relationship.basis,
        operationId: crypto.randomUUID(),
      },
    ),
  );
  const next = await jobs.enqueue(owner, writing.id, crypto.randomUUID());
  await pool.query(
    "UPDATE processing_jobs SET available_at=now()+interval '30 seconds' WHERE owner_id=$1 AND id=$2",
    [owner, next?.id],
  );
  expect(await context(writing.id, caret)).toMatchObject({
    state: "pending",
    suggestions: [],
  });
  await pool.query(
    "UPDATE processing_jobs SET available_at=now() WHERE owner_id=$1 AND id=$2",
    [owner, next?.id],
  );
  expect(await drain()).toBe(1);
  expect(await context(writing.id, caret)).toMatchObject({
    state: "silent",
    suggestions: [],
  });
  await read(await request(enabled, path(related.id), "DELETE"));
  expect(await context(writing.id, caret)).toMatchObject({
    state: "silent",
    suggestions: [],
  });
});
