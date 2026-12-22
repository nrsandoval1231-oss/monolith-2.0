import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  CandidateInput,
  Capture,
  CaptureList,
  NoteRelationship,
  NoteRelationshipList,
  NoteRelationshipReviewInput,
  OwnerModel,
} from "@monolith/contracts";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel, riversideSources } from "@monolith/memory";
import { createApp } from "../apps/api/src/app";
import { createIntelligence } from "../apps/api/src/intelligence";
import { runOwnerBatch } from "../apps/worker/src/runner";
import { testPool } from "./db";

const pool = testPool();
const owner = "riverside-relationships-owner";
const foreignOwner = "riverside-foreign-owner";
const origin = "http://localhost:5173";
const headers = { Origin: origin, "Content-Type": "application/json" };
const fixture = fixtureModel();
const originMarker = "📌 ";
const originalDeadline = "Riverside utility service was expected in July.";
const updatedDeadline =
  "Riverside follow-up with Jo. Utility service is now expected in September instead of July.";
const decoy =
  "Riverside readings with Jo. Poetry recital rehearsals begin next week.";
const extendedNotes = {
  original: originMarker + originalDeadline,
  changed: originMarker + updatedDeadline,
  decoy: originMarker + decoy,
};
const contactNotes = {
  council: "Jo <trial-jo@example.invalid> sent the council agenda.",
  utility: "Jo (trial-jo@EXAMPLE.INVALID) sent the utility drawings.",
  separate:
    "Jo (garden-jo@example.invalid) requested more gardening volunteers.",
};
const denseNotes = Array.from(
  { length: 34 },
  (_, index) =>
    `Riverside utility service inspection ${index + 1} recorded a meter reading.`,
);
const extendedFixtures = new Map<
  string,
  {
    kind: CandidateInput["kind"];
    subject: string;
    predicate: string;
    topic: string;
    value: string;
    offset?: number;
  }
>([
  [
    extendedNotes.original,
    {
      kind: "project",
      subject: "Riverside",
      predicate: "utility service",
      topic: "Utility service",
      value: "July",
      offset: Array.from(originMarker).length,
    },
  ],
  [
    extendedNotes.changed,
    {
      kind: "project",
      subject: "Riverside",
      predicate: "utility service",
      topic: "Utility service",
      value: "September",
      offset: Array.from(originMarker).length,
    },
  ],
  [
    extendedNotes.decoy,
    {
      kind: "project",
      subject: "Riverside",
      predicate: "rehearsals",
      topic: "Poetry recital",
      value: "next week",
      offset: Array.from(originMarker).length,
    },
  ],
  [
    riversideSources.garden,
    {
      kind: "person",
      subject: "Jo",
      predicate: "volunteers",
      topic: "Neighborhood garden",
      value: "five",
    },
  ],
  ...denseNotes.map(
    (text) =>
      [
        text,
        {
          kind: "project" as const,
          subject: "Riverside",
          predicate: "utility service",
          topic: "Utility service",
          value: "meter reading",
        },
      ] as const,
  ),
  ...Object.entries(contactNotes).map(
    ([context, text]) =>
      [
        text,
        {
          kind: "person" as const,
          subject: "Jo",
          predicate: "contact",
          topic: context,
          value: "",
        },
      ] as const,
  ),
]);

const model: OwnerModel = {
  ...fixture,
  async extract(subject, source) {
    const text = source.correction?.text || source.originalText;
    const metadata = extendedFixtures.get(text);
    if (!metadata) return fixture.extract(subject, source);
    const candidate = {
      kind: metadata.kind,
      source: source.correction?.text ? "correction" : "capture",
      start: metadata.offset ?? 0,
      end: Array.from(text).length,
      subject: metadata.subject,
      entities: [
        metadata.subject,
        ...(text.includes("Jo") && metadata.subject !== "Jo" ? ["Jo"] : []),
      ],
      predicate: metadata.predicate,
      value: metadata.value,
      attribution: "uncertain",
      temporal: "uncertain",
      confidence: 0.85,
      durable: true,
    } satisfies CandidateInput;
    return {
      candidates: [candidate],
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        embeddingTokens: 0,
        costMicrousd: 0,
      },
      ...(source.organizeNote && !source.correction
        ? {
            organization: {
              collections: [
                ...(metadata.kind === "project"
                  ? [{ kind: "project", label: metadata.subject }]
                  : []),
                { kind: "topic", label: metadata.topic },
                ...(text.includes("Jo")
                  ? [{ kind: "person", label: "Jo" }]
                  : []),
              ],
            },
          }
        : {}),
    };
  },
};
const jobs = new ProcessingRepository(pool, model);

function api(processing = true, subject = owner) {
  return createApp(
    new CaptureRepository(
      pool,
      processing ? { processingVersion: model.version } : {},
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
      MEMORY_MODE: processing ? "fixture" : "disabled",
    }),
  );
}
const enabled = api();
const disabled = api(false);
const foreign = api(true, foreignOwner);
type Api = ReturnType<typeof api>;
const notePath = (id: string) => `/api/captures/${id}`;
const request = (app: Api, path: string, method: string, body?: unknown) =>
  app.request(path, { method, headers, body: JSON.stringify(body) });

async function json<T>(response: Response, status = 200): Promise<T> {
  expect(response.status, await response.clone().text()).toBe(status);
  return response.json() as Promise<T>;
}

async function create(app: Api, originalText: string, day = "2026-03-03") {
  const { capture } = await json<{ capture: Capture }>(
    await request(app, "/api/captures", "POST", {
      originalText,
      capturedAt: `${day}T12:00:00.000Z`,
      idempotencyKey: crypto.randomUUID(),
    }),
    201,
  );
  return capture;
}

async function revise(
  id: string,
  text: string,
  expectedVersion = 0,
  app = enabled,
) {
  return json<{ revision: { text: string } }>(
    await request(app, `${notePath(id)}/revisions`, "POST", {
      text,
      expectedVersion,
      operationId: crypto.randomUUID(),
    }),
  );
}

function pausedExtraction(extract: OwnerModel["extract"] = model.extract) {
  let release!: () => void;
  let signalStart!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    signalStart = resolve;
  });
  const worker = new ProcessingRepository(pool, {
    ...model,
    async extract(subject, source) {
      signalStart();
      await released;
      return extract(subject, source);
    },
  });
  const running = worker.runBatch(owner, 1);
  return {
    started: Promise.race([
      started,
      running.then(() => {
        throw new Error("Expected the worker to begin extraction");
      }),
    ]),
    release,
    running,
  };
}

beforeAll(() => migrate(pool));
beforeEach(() => pool.query("TRUNCATE users CASCADE"));
afterAll(() => pool.end());

const relationshipsPath = (id: string) => `${notePath(id)}/relationships`;
const getRelationships = async (noteId: string, app = enabled) =>
  json<NoteRelationshipList>(await app.request(relationshipsPath(noteId)));
const rejectedPath = (id: string, cursor?: string) =>
  `${relationshipsPath(id)}/rejected${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`;
const getRejected = async (noteId: string, cursor?: string, app = enabled) =>
  json<NoteRelationshipList & { nextCursor: string | null }>(
    await app.request(rejectedPath(noteId, cursor)),
  );
const reviewInput = (
  projection: { noteVersion: number },
  relationship: NoteRelationship,
  decision: NoteRelationshipReviewInput["decision"],
): NoteRelationshipReviewInput => ({
  decision,
  noteVersion: projection.noteVersion,
  version: relationship.version,
  basis: relationship.basis,
  operationId: crypto.randomUUID(),
});
const review = (
  noteId: string,
  relationship: NoteRelationship,
  input: NoteRelationshipReviewInput,
  app = enabled,
) =>
  request(
    app,
    `${relationshipsPath(noteId)}/${relationship.id}`,
    "PATCH",
    input,
  );

async function earlierAndLater() {
  // Process the later note first to verify direction comes from the sources.
  const later = await create(enabled, extendedNotes.changed, "2026-03-18");
  expect(await jobs.runBatch(owner, 1)).toBe(1);
  expect((await getRelationships(later.id)).relationships).toEqual([]);
  const earlier = await create(enabled, extendedNotes.original);
  expect(await jobs.runBatch(owner, 1)).toBe(1);
  return { earlier, later };
}

async function expectExactPassages(relationship: NoteRelationship) {
  for (const endpoint of [relationship.from, relationship.to]) {
    const { revision } = await json<{ revision: { text: string } }>(
      await enabled.request(
        `${notePath(endpoint.captureId)}/revisions/${endpoint.noteVersion}`,
      ),
    );
    expect(endpoint.quote).toBe(
      Array.from(revision.text)
        .slice(endpoint.spanStart, endpoint.spanEnd)
        .join(""),
    );
    expect(endpoint.quote.length).toBeGreaterThan(0);
  }
}

test("Riverside stays searchable with processing off and links only eligible source revisions after catch-up", async () => {
  const earlier = await create(disabled, riversideSources.call);
  const later = await create(disabled, riversideSources.update, "2026-03-18");
  const garden = await create(disabled, riversideSources.garden, "2026-04-02");
  await revise(later.id, riversideSources.revisedUpdate, 0, disabled);
  const env = {
    NODE_ENV: "development",
    DEV_USER_ID: owner,
    MEMORY_MODE: "disabled",
  };
  expect(await runOwnerBatch(pool, env)).toBe(0);
  expect(await getRelationships(later.id, disabled)).toEqual({
    noteVersion: 1,
    relationships: [],
  });
  const keyword = await json<CaptureList>(
    await disabled.request("/api/captures?q=September"),
  );
  expect(keyword.captures).toMatchObject([
    {
      id: later.id,
      originalText: riversideSources.update,
      currentText: riversideSources.revisedUpdate,
    },
  ]);
  const fixtureEnv = { ...env, MEMORY_MODE: "fixture" };
  expect(await runOwnerBatch(pool, fixtureEnv)).toBe(2);
  expect(await runOwnerBatch(pool, fixtureEnv)).toBe(1);
  const { relationships } = await getRelationships(later.id);
  expect(relationships).toHaveLength(1);
  const [edge] = relationships;
  expect(new Set([edge.from.captureId, edge.to.captureId])).toEqual(
    new Set([earlier.id, later.id]),
  );
  expect(
    [edge.from, edge.to].find(({ captureId }) => captureId === later.id),
  ).toMatchObject({
    noteVersion: 1,
    quote: expect.stringContaining("September"),
  });
  expect(`${edge.from.quote} ${edge.to.quote}`).not.toContain("August");
  expect((await getRelationships(garden.id)).relationships).toEqual([]);
  await expectExactPassages(edge);
});

test("already organized notes backfill relationships without enqueueing another model job", async () => {
  const { earlier, later } = await earlierAndLater();
  expect((await getRelationships(earlier.id)).relationships).toHaveLength(1);
  const earlierJobs = await jobs.status(owner, earlier.id);
  const laterJobs = await jobs.status(owner, later.id);
  // Recreate the persisted state immediately before the relationship migration.
  await pool.query("DELETE FROM note_relationships WHERE owner_id=$1", [owner]);
  await pool.query(
    "UPDATE note_organization SET related_job_id=NULL WHERE owner_id=$1",
    [owner],
  );
  expect((await getRelationships(earlier.id)).relationships).toEqual([]);

  const env = {
    NODE_ENV: "development",
    DEV_USER_ID: owner,
    MEMORY_MODE: "fixture",
  };
  expect(await runOwnerBatch(pool, env)).toBe(0);
  expect(await runOwnerBatch(pool, env)).toBe(0);
  expect(await jobs.status(owner, earlier.id)).toEqual(earlierJobs);
  expect(await jobs.status(owner, later.id)).toEqual(laterJobs);
  expect((await getRelationships(earlier.id)).relationships).toMatchObject([
    { from: { captureId: later.id }, to: { captureId: earlier.id } },
  ]);
});

test("explicit changed information links exact Riverside passages in chronological direction even with decoys", async () => {
  const { earlier, later } = await earlierAndLater();
  const nameDecoy = await create(
    enabled,
    riversideSources.garden,
    "2026-04-02",
  );
  const projectDecoy = await create(enabled, extendedNotes.decoy, "2026-04-03");
  expect(await jobs.runBatch(owner)).toBe(2);
  expect(await jobs.status(owner, nameDecoy.id)).toMatchObject([
    { status: "completed" },
  ]);
  expect(await jobs.status(owner, projectDecoy.id)).toMatchObject([
    { status: "completed" },
  ]);

  const laterProjection = await getRelationships(later.id);
  expect(laterProjection.relationships).toHaveLength(1);
  const [edge] = laterProjection.relationships;
  expect(edge).toMatchObject({
    status: "suggested",
    type: "temporal_follow_up",
    from: {
      captureId: later.id,
      noteVersion: 0,
      quote: updatedDeadline,
      spanStart: 2,
    },
    to: {
      captureId: earlier.id,
      noteVersion: 0,
      quote: originalDeadline,
      spanStart: 2,
    },
  });
  expect(edge.rationale.trim()).not.toBe("");
  expect(edge.confidence).toBeGreaterThan(0);
  expect(edge.confidence).toBeLessThanOrEqual(1);
  expect((await getRelationships(earlier.id)).relationships).toEqual([edge]);
  expect((await getRelationships(projectDecoy.id)).relationships).toEqual([]);
  expect((await getRelationships(nameDecoy.id)).relationships).toEqual([]);
  await expectExactPassages(edge);

  const outsider = await create(foreign, extendedNotes.changed, "2026-03-19");
  expect(await jobs.runBatch(foreignOwner)).toBe(1);
  expect((await getRelationships(outsider.id, foreign)).relationships).toEqual(
    [],
  );
  expect((await foreign.request(relationshipsPath(later.id))).status).toBe(404);
  expect(
    (
      await review(
        later.id,
        edge,
        reviewInput(laterProjection, edge, "reject"),
        foreign,
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await review(
        projectDecoy.id,
        edge,
        reviewInput(laterProjection, edge, "reject"),
      )
    ).status,
  ).toBe(404);
});

test("a corroborated email resolves the entity while another Jo with a different address stays separate", async () => {
  const council = await create(enabled, contactNotes.council);
  const utility = await create(enabled, contactNotes.utility, "2026-03-04");
  const garden = await create(enabled, contactNotes.separate, "2026-03-05");
  expect(await jobs.runBatch(owner)).toBe(2);
  expect(await jobs.runBatch(owner)).toBe(1);
  expect(await jobs.status(owner, garden.id)).toMatchObject([
    { status: "completed" },
  ]);
  const { relationships } = await getRelationships(council.id);
  expect(relationships).toHaveLength(1);
  const [edge] = relationships;
  expect(edge.type).toBe("shared_entity");
  expect(new Set([edge.from.captureId, edge.to.captureId])).toEqual(
    new Set([council.id, utility.id]),
  );
  expect((await getRelationships(garden.id)).relationships).toEqual([]);
  await expectExactPassages(edge);
});

test("review retries and reprocessing preserve the owner decision until undo or its exact basis changes", async () => {
  const { later } = await earlierAndLater();
  const initial = await getRelationships(later.id);
  const [first] = initial.relationships;
  const confirm = reviewInput(initial, first, "confirm");
  const confirmation = await json(await review(later.id, first, confirm));
  expect(confirmation).toMatchObject({
    review: { id: first.id, status: "accepted", canUndo: true },
  });
  expect(await json(await review(later.id, first, confirm))).toEqual(
    confirmation,
  );
  expect(
    (await review(later.id, first, reviewInput(initial, first, "reject")))
      .status,
  ).toBe(409);

  const requestKey = crypto.randomUUID();
  const job = await jobs.enqueue(owner, later.id, requestKey);
  expect(await jobs.enqueue(owner, later.id, requestKey)).toEqual(job);
  expect(await jobs.runBatch(owner, 1)).toBe(1);
  expect(await jobs.runBatch(owner, 1)).toBe(0);
  const afterReprocess = await getRelationships(later.id);
  expect(afterReprocess.relationships).toMatchObject([
    { id: first.id, status: "accepted" },
  ]);
  const [accepted] = afterReprocess.relationships;
  expect(accepted.basis).toBe(first.basis);
  expect(
    await json(
      await review(
        later.id,
        accepted,
        reviewInput(afterReprocess, accepted, "reject"),
      ),
    ),
  ).toMatchObject({
    review: { status: "rejected", canUndo: true },
  });
  expect((await getRelationships(later.id)).relationships).toEqual([]);
  const rejected = await getRejected(later.id);
  const [rejectedEdge] = rejected.relationships;
  expect(rejectedEdge.status).toBe("rejected");
  expect(
    await json(
      await review(
        later.id,
        rejectedEdge,
        reviewInput(rejected, rejectedEdge, "undo"),
      ),
    ),
  ).toMatchObject({
    review: { status: "accepted" },
  });
  const restored = await getRelationships(later.id);
  const [restoredEdge] = restored.relationships;
  await json(
    await review(
      later.id,
      restoredEdge,
      reviewInput(restored, restoredEdge, "reject"),
    ),
  );

  await revise(later.id, riversideSources.revisedUpdate);
  expect(await getRelationships(later.id)).toEqual({
    noteVersion: 1,
    relationships: [],
  });
  expect(
    (
      await review(
        later.id,
        restoredEdge,
        reviewInput(restored, restoredEdge, "confirm"),
      )
    ).status,
  ).toBe(409);
  expect(await jobs.runBatch(owner, 1)).toBe(1);
  expect((await getRelationships(later.id)).relationships).toEqual([]);
  const revised = await getRejected(later.id);
  expect(revised.relationships).toMatchObject([
    { id: first.id, status: "rejected" },
  ]);
  const [stillRejected] = revised.relationships;
  expect(stillRejected.basis).not.toBe(first.basis);
  expect(
    await json(
      await review(
        later.id,
        stillRejected,
        reviewInput(revised, stillRejected, "undo"),
      ),
    ),
  ).toMatchObject({
    review: { status: "suggested" },
  });
  await expectExactPassages(stillRejected);
});

test("rejected pairs remain reachable for undo from either endpoint of a dense graph", async () => {
  const notes: Capture[] = [];
  for (const text of denseNotes) notes.push(await create(enabled, text));
  for (let index = 0; index < notes.length; index += 2)
    expect(await jobs.runBatch(owner)).toBe(2);
  expect(await jobs.runBatch(owner)).toBe(0);

  const anchor = notes[0].id;
  const initial = await getRelationships(anchor);
  expect(initial.relationships).toHaveLength(30);
  const [target] = initial.relationships;
  const otherEndpoint = (edge: NoteRelationship) =>
    edge.from.captureId === anchor ? edge.to.captureId : edge.from.captureId;
  const opposite = otherEndpoint(target);
  await json(
    await review(anchor, target, reviewInput(initial, target, "confirm")),
  );
  const confirmed = await getRelationships(anchor);
  const [accepted] = confirmed.relationships;
  expect(accepted).toMatchObject({ id: target.id, status: "accepted" });
  expect(
    await json(
      await review(
        anchor,
        accepted,
        reviewInput(confirmed, accepted, "reject"),
      ),
    ),
  ).toMatchObject({
    review: { id: target.id, status: "rejected", canUndo: true },
  });

  for (const endpoint of [anchor, opposite]) {
    const active = await getRelationships(endpoint);
    expect(active.relationships).toHaveLength(30);
    expect(
      active.relationships.every(
        ({ id, status }) => id !== target.id && status !== "rejected",
      ),
    ).toBe(true);
    expect((await getRejected(endpoint)).relationships).toMatchObject([
      { id: target.id, status: "rejected", canUndo: true },
    ]);
  }
  const remaining = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM current_note_relationships
     WHERE owner_id=$1 AND status<>'rejected' AND $2 IN (capture_low_id,capture_high_id)`,
    [owner, opposite],
  );
  expect(remaining.rows[0].count).toBe(32);

  const reloaded = api();
  await jobs.enqueue(owner, anchor, crypto.randomUUID());
  expect(await jobs.runBatch(owner, 1)).toBe(1);
  for (const endpoint of [anchor, opposite]) {
    const rejected = await getRejected(endpoint, undefined, reloaded);
    expect(rejected.relationships).toMatchObject([
      { id: target.id, basis: target.basis, status: "rejected" },
    ]);
  }

  // Reject the remaining 32 pairs, exercising the active cap twice.
  const rejectedIds = [target.id];
  for (const length of [30, 2]) {
    const active = await getRelationships(anchor);
    expect(active.relationships).toHaveLength(length);
    for (const edge of active.relationships) {
      await json(
        await review(anchor, edge, reviewInput(active, edge, "reject")),
      );
      rejectedIds.push(edge.id);
    }
  }
  expect((await getRelationships(anchor)).relationships).toEqual([]);
  const firstPage = await getRejected(anchor);
  expect(firstPage.relationships).toHaveLength(30);
  expect(firstPage.nextCursor).toBe(firstPage.relationships.at(-1)!.id);
  const secondPage = await getRejected(anchor, firstPage.nextCursor!);
  expect(secondPage.relationships).toHaveLength(3);
  expect(secondPage.nextCursor).toBeNull();
  const allRejected = [...firstPage.relationships, ...secondPage.relationships];
  expect(allRejected.map(({ id }) => id)).toEqual(rejectedIds.sort());
  expect(
    allRejected.every(
      ({ status, canUndo }) => status === "rejected" && canUndo,
    ),
  ).toBe(true);
  expect(
    (await foreign.request(rejectedPath(anchor, firstPage.nextCursor!))).status,
  ).toBe(404);
  expect((await enabled.request(rejectedPath(anchor, "invalid"))).status).toBe(
    400,
  );

  const fromOpposite = await getRejected(opposite);
  const [rejectedTarget] = fromOpposite.relationships;
  expect(
    await json(
      await review(
        opposite,
        rejectedTarget,
        reviewInput(fromOpposite, rejectedTarget, "undo"),
      ),
    ),
  ).toMatchObject({
    review: { id: target.id, status: "accepted" },
  });
  expect((await getRejected(opposite)).relationships).toEqual([]);
  expect((await getRelationships(anchor)).relationships).toMatchObject([
    { id: target.id, status: "accepted" },
  ]);
  expect((await getRelationships(opposite)).relationships[0]).toMatchObject({
    id: target.id,
    status: "accepted",
  });

  const stale = allRejected.find(({ id }) => id !== target.id)!;
  await expect(
    pool.query(
      "UPDATE note_relationship_reviews SET version=version WHERE owner_id=$1 AND relationship_id=$2",
      [owner, stale.id],
    ),
  ).rejects.toThrow(/immutable/);
  const staleEndpoint = otherEndpoint(stale);
  await revise(staleEndpoint, riversideSources.garden);
  expect((await getRejected(staleEndpoint)).relationships).toEqual([]);
  expect(
    (await review(anchor, stale, reviewInput(firstPage, stale, "undo"))).status,
  ).toBe(409);
  await json(await request(enabled, notePath(staleEndpoint), "DELETE"));
  expect((await enabled.request(rejectedPath(staleEndpoint))).status).toBe(404);
  expect(
    (await review(anchor, stale, reviewInput(firstPage, stale, "undo"))).status,
  ).toBe(404);
  const purged = await pool.query(
    `SELECT id FROM note_relationships WHERE owner_id=$1 AND id=$2
     UNION ALL SELECT relationship_id FROM note_relationship_reviews WHERE owner_id=$1 AND relationship_id=$2`,
    [owner, stale.id],
  );
  expect(purged.rowCount).toBe(0);
}, 30_000);

test("a correction or deletion hides both endpoints immediately and fences late publication", async () => {
  const { earlier, later } = await earlierAndLater();
  const edge = (await getRelationships(later.id)).relationships[0];
  expect(edge).toBeDefined();
  await jobs.enqueue(owner, later.id, crypto.randomUUID());
  const interrupted = pausedExtraction();
  await interrupted.started;
  try {
    await json(
      await request(enabled, `${notePath(later.id)}/corrections`, "POST", {
        text: riversideSources.garden,
        expectedVersion: 0,
        idempotencyKey: crypto.randomUUID(),
      }),
      201,
    );
    expect((await getRelationships(later.id)).relationships).toEqual([]);
    expect((await getRelationships(earlier.id)).relationships).toEqual([]);
  } finally {
    interrupted.release();
    await interrupted.running;
  }
  expect((await getRelationships(earlier.id)).relationships).toEqual([]);
  expect(await jobs.status(owner, later.id)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        status: "failed",
        errorCode: "source_revision_changed",
      }),
    ]),
  );
  expect(
    (
      await json<{ capture: Capture }>(
        await enabled.request(notePath(later.id)),
      )
    ).capture,
  ).toMatchObject({
    currentText: extendedNotes.changed,
    originalText: extendedNotes.changed,
  });

  const replay = pausedExtraction();
  await replay.started;
  try {
    await json(await request(enabled, notePath(later.id), "DELETE"));
    expect((await enabled.request(relationshipsPath(later.id))).status).toBe(
      404,
    );
  } finally {
    replay.release();
    await replay.running;
  }
  expect((await getRelationships(earlier.id)).relationships).toEqual([]);
  expect(await jobs.status(owner, later.id)).toBeNull();
  const search = await json<CaptureList>(
    await disabled.request("/api/captures?q=September"),
  );
  expect(search.captures).toEqual([]);
});

test("a reclaimed lease publishes one relationship and the expired worker cannot replace it", async () => {
  const earlier = await create(enabled, extendedNotes.original);
  expect(await jobs.runBatch(owner, 1)).toBe(1);
  const later = await create(enabled, extendedNotes.changed, "2026-03-18");
  const expired = pausedExtraction(async (subject, source) => ({
    ...(await model.extract(subject, source)),
    candidates: [],
  }));
  await expired.started;
  try {
    expect((await getRelationships(earlier.id)).relationships).toEqual([]);
    await pool.query(
      "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id=$1 AND capture_id=$2",
      [owner, later.id],
    );
    expect(await jobs.runBatch(owner, 1)).toBe(1);
    expect((await getRelationships(earlier.id)).relationships).toHaveLength(1);
  } finally {
    expired.release();
    await expired.running;
  }
  const final = await getRelationships(earlier.id);
  expect(final.relationships).toMatchObject([
    { from: { captureId: later.id }, to: { captureId: earlier.id } },
  ]);
  expect(await jobs.status(owner, later.id)).toMatchObject([
    { status: "completed", attempts: 2 },
  ]);
  expect(await jobs.runBatch(owner, 1)).toBe(0);
});

test("publishes exact directional relationships across separate project identities", async () => {
  const projectNotes = [
    {
      project: "Aster",
      quote: "Aster delegates authorized engineering missions to Beryl.",
      labels: ["Aster", "Beryl"],
    },
    {
      project: "Beryl",
      quote:
        "Beryl executes authorized engineering missions delegated by Aster. Beryl's work is independently verified by Cobalt.",
      labels: ["Aster", "Beryl", "Cobalt"],
    },
    {
      project: "Cobalt",
      quote: "Cobalt independently verifies work delivered by Beryl.",
      labels: ["Cobalt", "Beryl"],
    },
    {
      project: "Dahlia",
      quote:
        "Dahlia reviews the work of Quartz. Cobalt attends Quartz meetings.",
      labels: ["Dahlia", "Quartz", "Cobalt"],
    },
  ];
  const sourceByText = new Map(projectNotes.map((row) => [row.quote, row]));
  const projectModel: OwnerModel = {
    ...fixture,
    version: "synthetic-project-connections-v1",
    async extract(_owner, source) {
      const row = sourceByText.get(source.originalText)!;
      return {
        candidates: [
          {
            kind: "project",
            source: "capture",
            quote: row.quote,
            start: 0,
            end: [...row.quote].length,
            subject: row.project,
            predicate: "responsibility",
            value: row.quote,
            entities: row.labels,
            attribution: "owner",
            temporal: "current",
            confidence: 0.9,
            durable: true,
          },
        ],
        organization: {
          collections: row.labels.map((label) => ({ kind: "project", label })),
        },
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          embeddingTokens: 0,
          costMicrousd: 0,
        },
      };
    },
  };
  const notes = new CaptureRepository(pool, {
    processingVersion: projectModel.version,
  });
  const worker = new ProcessingRepository(pool, projectModel);
  const ids: Record<string, string> = {};
  for (const row of projectNotes) {
    const { capture } = await notes.create(owner, {
      originalText: row.quote,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    });
    ids[row.project] = capture.id;
  }
  expect(await worker.runBatch(owner, 2)).toBe(2);
  expect(await worker.runBatch(owner, 2)).toBe(2);
  const links = async () =>
    (
      await pool.query(
        `SELECT type,direction,provenance,from_capture_id,to_capture_id
     FROM current_note_relationships WHERE owner_id=$1 ORDER BY type`,
        [owner],
      )
    ).rows;
  expect(await links()).toEqual([
    {
      type: "delegation",
      direction: "from_to",
      provenance: "explicit",
      from_capture_id: ids.Aster,
      to_capture_id: ids.Beryl,
    },
    {
      type: "independent_verification",
      direction: "from_to",
      provenance: "explicit",
      from_capture_id: ids.Cobalt,
      to_capture_id: ids.Beryl,
    },
  ]);
  await notes.revise(owner, ids.Beryl!, {
    text: "Beryl archived a new unrelated status note.",
    expectedVersion: 0,
    operationId: crypto.randomUUID(),
  });
  expect(await links()).toEqual([]);
});
