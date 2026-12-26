/** An owner's decision on an AI-judged link survives reprocessing and unrelated edits. */
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type {
  NoteRelationship,
  NoteRelationshipReviewInput,
  OwnerModel,
} from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { NoteRelationshipRepository } from "@monolith/db/note-relationships";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel } from "@monolith/memory";
import { testPool } from "./db";

const pool = testPool();
const owner = "reviewed-links-owner";
const foreign = "reviewed-links-foreign";
const project = "North Basin Review";
const topic = "gauge survey";
const harbor =
  "Harbor logs inspection dates for the North Basin Review gauge survey and files the observations.";
const meadow =
  "Meadow catalogs damaged gauges for the North Basin Review gauge survey and indexes photographs.";
const aside = " The kettle in the office was replaced.";
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};
const fixture = fixtureModel();

/** `shared` adds a topic, which lets the deterministic classifier find the weaker shared_project match. */
let shared = true;
/** Extraction may bound the same unchanged text differently on another run. */
let wholeNote = false;

const model: OwnerModel = {
  ...fixture,
  mode: "remote",
  async adjudicateConnection(_owner, input) {
    return {
      assessment: {
        classification: "inferred",
        type: "dependency",
        objective: input.objective,
        // Harbor depends on Meadow, whichever passage is offered first.
        direction: input.left.startsWith("Harbor")
          ? "left_to_right"
          : "right_to_left",
        leftEvidence: input.left,
        rightEvidence: input.right,
      },
      usage,
    };
  },
  async embed(_owner, quotes) {
    return {
      vectors: quotes.map(() =>
        Array.from({ length: fixture.dimensions }, (_, i) => +(i === 0)),
      ),
      usage,
    };
  },
  async extract(_owner, source) {
    const text = source.originalText;
    const first = text.slice(0, text.indexOf(".") + 1);
    const quote = wholeNote ? text : first;
    return {
      usage,
      organization: {
        collections: [
          { kind: "project", label: project },
          ...(shared && text.includes(topic)
            ? [{ kind: "topic", label: topic }]
            : []),
        ],
      },
      candidates: [
        {
          kind: "project",
          source: "capture",
          start: 0,
          end: [...quote].length,
          subject: text.split(" ")[0]!,
          predicate: "responsibility",
          value: quote,
          entities: [],
          temporal: "current",
          attribution: "owner",
          confidence: 0.9,
          durable: true,
        },
      ],
    };
  },
};
const captures = new CaptureRepository(pool, {
  processingVersion: model.version,
});
const processing = new ProcessingRepository(pool, model);
const links = new NoteRelationshipRepository(pool);

beforeAll(() => migrate(pool));
beforeEach(async () => {
  shared = true;
  wholeNote = false;
  await pool.query("TRUNCATE users CASCADE");
});
afterAll(() => pool.end());

/** A failed job would leave the old links in place and prove nothing. */
async function run(subject: string, id: string) {
  expect(await processing.runBatch(subject, 1)).toBe(1);
  expect((await processing.status(subject, id))!.at(-1)).toMatchObject({
    status: "completed",
  });
}
async function note(text: string, subject = owner) {
  const { capture } = await captures.create(subject, {
    originalText: text,
    capturedAt: "2026-09-01T12:00:00.000Z",
    idempotencyKey: crypto.randomUUID(),
  });
  await run(subject, capture.id);
  return capture.id;
}
async function reprocess(id: string, subject = owner) {
  await processing.enqueue(subject, id, crypto.randomUUID());
  await run(subject, id);
}
async function edit(id: string, text: string, version: number) {
  await captures.revise(owner, id, {
    text,
    expectedVersion: version,
    operationId: crypto.randomUUID(),
  });
  await run(owner, id);
}
const active = async (id: string, subject = owner) =>
  (await links.get(subject, id))!.relationships;
const rejected = async (id: string) =>
  (await links.getRejected(owner, id))!.relationships;
async function decide(
  id: string,
  link: NoteRelationship,
  decision: NoteRelationshipReviewInput["decision"],
  subject = owner,
) {
  const noteVersion =
    link.from.captureId === id ? link.from.noteVersion : link.to.noteVersion;
  return links.review(subject, id, link.id, {
    decision,
    noteVersion,
    version: link.version,
    basis: link.basis,
    operationId: crypto.randomUUID(),
  });
}
async function pair(order: "harbor-first" | "meadow-first" = "harbor-first") {
  const ids = { harbor: "", meadow: "" };
  for (const name of order === "harbor-first"
    ? (["harbor", "meadow"] as const)
    : (["meadow", "harbor"] as const))
    ids[name] = await note((name === "harbor" ? harbor : meadow) + aside);
  return ids;
}
/** The stored judgement, with the passages and direction the owner saw. */
const judged = (ids: { harbor: string; meadow: string }) => ({
  type: "dependency",
  direction: "from_to",
  provenance: "inferred",
  from: { captureId: ids.harbor, quote: harbor },
  to: { captureId: ids.meadow, quote: meadow },
});

test.each([
  ["a weaker shared project match also exists", true],
  ["no deterministic match exists", false],
])("a confirmation survives reprocessing when %s", async (_name, weaker) => {
  shared = weaker;
  const ids = await pair();
  const [link] = await active(ids.harbor);
  expect(link).toMatchObject({ ...judged(ids), status: "suggested" });
  await decide(ids.harbor, link, "confirm");
  for (const id of [ids.meadow, ids.harbor]) {
    await reprocess(id);
    expect(await active(ids.harbor)).toMatchObject([
      { ...judged(ids), id: link.id, status: "accepted", basis: link.basis },
    ]);
  }
});

test.each([
  ["a weaker shared project match also exists", true],
  ["no deterministic match exists", false],
])(
  "a rejection survives reprocessing and stays undoable when %s",
  async (_name, weaker) => {
    shared = weaker;
    const ids = await pair();
    const [link] = await active(ids.harbor);
    await decide(ids.harbor, link, "reject");
    await reprocess(ids.harbor);
    await reprocess(ids.meadow);
    expect(await active(ids.harbor)).toEqual([]);
    const [hidden] = await rejected(ids.meadow);
    expect(hidden).toMatchObject({
      ...judged(ids),
      id: link.id,
      status: "rejected",
      canUndo: true,
    });
    await decide(ids.meadow, hidden, "undo");
    expect(await active(ids.harbor)).toMatchObject([
      { ...judged(ids), status: "suggested" },
    ]);
  },
);

test("an edit elsewhere in a note keeps the decision and cites the current version", async () => {
  const ids = await pair();
  const [link] = await active(ids.harbor);
  await decide(ids.harbor, link, "confirm");
  await edit(
    ids.harbor,
    "Lunch moved to noon. " + harbor + " The blinds were fixed.",
    0,
  );
  // The extraction now reads only the new opening sentence.
  expect(await active(ids.meadow)).toMatchObject([
    {
      ...judged(ids),
      id: link.id,
      status: "accepted",
      from: {
        quote: harbor,
        noteVersion: 1,
        spanStart: "Lunch moved to noon. ".length,
      },
    },
  ]);
});

test("a differently bounded extraction of unchanged text keeps the confirmed passage", async () => {
  const ids = await pair();
  const [link] = await active(ids.harbor);
  await decide(ids.harbor, link, "confirm");
  wholeNote = true;
  await reprocess(ids.harbor);
  await reprocess(ids.meadow);
  expect(await active(ids.harbor)).toMatchObject([
    { ...judged(ids), id: link.id, status: "accepted" },
  ]);
  // A later run reuses the carried passage instead of copying it again.
  await reprocess(ids.harbor);
  expect(
    (
      await pool.query(
        "SELECT 1 FROM memories WHERE owner_id=$1 AND capture_id=$2 AND is_current AND text=$3",
        [owner, ids.harbor, harbor],
      )
    ).rowCount,
  ).toBe(1);
});

test("removing a quoted passage withdraws the confirmation, and restoring it brings it back", async () => {
  shared = false;
  const ids = await pair();
  const [link] = await active(ids.harbor);
  await decide(ids.harbor, link, "confirm");
  await edit(ids.harbor, "The blinds were fixed.", 0);
  expect(await active(ids.meadow)).toEqual([]);
  await edit(ids.harbor, harbor, 1);
  expect(await active(ids.meadow)).toMatchObject([
    { ...judged(ids), id: link.id, status: "accepted" },
  ]);
});

test("a changed passage is never shown as confirmed", async () => {
  const ids = await pair();
  const [link] = await active(ids.harbor);
  await decide(ids.harbor, link, "confirm");
  await edit(
    ids.harbor,
    harbor.replace("inspection dates", "rainfall totals"),
    0,
  );
  expect(
    (await active(ids.meadow)).filter(({ status }) => status === "accepted"),
  ).toEqual([]);
});

test("a rejection still suppresses the pair after its passage changes", async () => {
  const ids = await pair();
  const [link] = await active(ids.harbor);
  await decide(ids.harbor, link, "reject");
  await edit(
    ids.harbor,
    harbor.replace("inspection dates", "rainfall totals"),
    0,
  );
  expect(await active(ids.meadow)).toEqual([]);
  expect(await rejected(ids.meadow)).toMatchObject([
    { id: link.id, status: "rejected" },
  ]);
});

test.each([
  ["harbor-first", "meadow-first"],
  ["meadow-first", "harbor-first"],
] as const)(
  "direction holds when processed %s and reprocessed %s",
  async (first, again) => {
    const ids = await pair(first);
    const [link] = await active(ids.harbor);
    expect(link).toMatchObject(judged(ids));
    await decide(ids.harbor, link, "confirm");
    for (const id of again === "harbor-first"
      ? [ids.harbor, ids.meadow]
      : [ids.meadow, ids.harbor]) {
      await reprocess(id);
      expect(await active(id)).toMatchObject([
        { ...judged(ids), status: "accepted" },
      ]);
    }
  },
);

test("one owner's decision never reaches another owner's identical notes", async () => {
  const ids = await pair();
  const other = {
    harbor: await note(harbor, foreign),
    meadow: await note(meadow, foreign),
  };
  const [link] = await active(ids.harbor);
  expect(await links.get(foreign, ids.harbor)).toBeNull();
  expect(await decide(ids.harbor, link, "reject", foreign)).toBeNull();
  await decide(ids.harbor, link, "confirm");
  await reprocess(other.harbor, foreign);
  expect(await active(other.harbor, foreign)).not.toMatchObject([
    { status: "accepted" },
  ]);
  await reprocess(ids.harbor);
  expect(await active(ids.harbor)).toMatchObject([{ status: "accepted" }]);
});

test("a late stale worker cannot change a reviewed link", async () => {
  const ids = await pair();
  const [link] = await active(ids.harbor);
  await decide(ids.harbor, link, "confirm");
  let release!: () => void;
  let start!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const started = new Promise<void>((resolve) => (start = resolve));
  const slow = new ProcessingRepository(pool, {
    ...model,
    async extract(subject, source) {
      start();
      await released;
      return { ...(await model.extract(subject, source)), candidates: [] };
    },
  });
  await processing.enqueue(owner, ids.harbor, crypto.randomUUID());
  const running = slow.runBatch(owner, 1);
  await started;
  await pool.query(
    "UPDATE processing_jobs SET lease_expires_at=now()-interval '1 second' WHERE owner_id=$1 AND status='running'",
    [owner],
  );
  expect(await processing.runBatch(owner, 1)).toBe(1);
  release();
  await running;
  expect(await active(ids.meadow)).toMatchObject([
    { ...judged(ids), id: link.id, status: "accepted" },
  ]);
});
