import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { OwnerModel } from "@monolith/contracts";
import { CaptureRepository } from "@monolith/db";
import { migrate } from "@monolith/db/migrate";
import { ProcessingRepository } from "@monolith/db/processing";
import { fixtureModel } from "@monolith/memory";
import { validateAdjudicatedConnection } from "../packages/db/src/note-relationships";
import { isRelationshipPassageEligible } from "@monolith/memory";
import { testPool } from "./db";

const pool = testPool();
const objective = "North Basin Review";
const previous =
  "Meadow catalogs damaged gauges for the North Basin Review and indexes photographs.";
const incoming =
  "Harbor logs inspection dates for the North Basin Review and files the survey observations.";
const usage = {
  inputTokens: 0,
  outputTokens: 0,
  embeddingTokens: 0,
  costMicrousd: 0,
};

beforeAll(() => migrate(pool));
afterAll(() => pool.end());

test("only inferred classifications with exact evidence are eligible", () => {
  const input = { objective, left: previous, right: incoming };
  const assessment = {
    classification: "inferred",
    type: "complementary_responsibilities",
    objective,
    direction: "undirected",
    leftEvidence: previous,
    rightEvidence: incoming,
  };
  expect(validateAdjudicatedConnection(input, assessment)).toMatchObject({
    provenance: "inferred",
  });
  expect(
    validateAdjudicatedConnection(input, {
      ...assessment,
      classification: "speculative",
    }),
  ).toBeNull();
  expect(
    validateAdjudicatedConnection(input, {
      ...assessment,
      rightEvidence: previous,
    }),
  ).toBeNull();
  expect(
    validateAdjudicatedConnection(input, {
      ...assessment,
      objective: "Plausible invented scope",
    }),
  ).toBeNull();
});

test.each([
  [
    "publishes an inferred suggestion with exact current evidence",
    false,
    false,
  ],
  ["does not adjudicate after cancellation during embedding", true, false],
  ["skips a qualified partner before adjudication", false, true],
])("the worker %s", async (_description, cancelWhileEmbedding, qualified) => {
  const owner = crypto.randomUUID();
  const fixture = fixtureModel();
  const judge: NonNullable<OwnerModel["adjudicateConnection"]> = vi.fn(
    async (_owner, input) => ({
      assessment: {
        classification: "inferred",
        type: "complementary_responsibilities",
        objective: input.objective,
        direction: "undirected",
        leftEvidence: input.left,
        rightEvidence: input.right,
      },
      usage,
    }),
  );
  const model: OwnerModel = {
    ...fixture,
    mode: "remote",
    adjudicateConnection: judge,
    async embed(_owner, quotes) {
      if (cancelWhileEmbedding && quotes.includes(incoming)) {
        expect(
          (
            await pool.query(
              `UPDATE processing_jobs SET status='failed', error_code='operator_cancelled',
             lease_token=NULL, lease_expires_at=NULL, finished_at=now()
             WHERE owner_id=$1 AND status='running'`,
              [owner],
            )
          ).rowCount,
        ).toBe(1);
      }
      return {
        vectors: quotes.map(() =>
          Array.from({ length: fixture.dimensions }, (_, i) =>
            i === 0 ? 1 : 0,
          ),
        ),
        usage,
      };
    },
    async extract(_owner, source) {
      const text = source.originalText;
      const start = 0;
      const end = [...text].length;
      return {
        usage,
        organization: { collections: [{ kind: "project", label: objective }] },
        candidates: [
          {
            kind: "project",
            source: "capture",
            start: 0,
            end,
            subject: source.originalText.split(" ")[0]!,
            predicate: "responsibility",
            value: text,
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
  try {
    const partner = qualified
      ? previous.replace(/\.$/u, ", possibly.")
      : previous;
    for (const originalText of [partner, incoming]) {
      await captures.create(owner, {
        originalText,
        capturedAt: "2026-09-01T12:00:00Z",
        idempotencyKey: crypto.randomUUID(),
      });
      expect(await processing.runBatch(owner, 1)).toBe(1);
    }
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM memories WHERE owner_id=$1 AND is_current",
          [owner],
        )
      ).rows[0].count,
    ).toBe(cancelWhileEmbedding ? 1 : 2);
    expect(judge).toHaveBeenCalledTimes(
      cancelWhileEmbedding || qualified ? 0 : 1,
    );
    // A timed-out paid call has to be able to stop.
    for (const call of vi.mocked(judge).mock.calls)
      expect((call as unknown[])[2]).toMatchObject({
        signal: expect.any(AbortSignal),
      });
    const { rows } = await pool.query(
      `SELECT r.type,r.provenance,r.status,a.text AS left_text,b.text AS right_text
       FROM current_note_relationships r
       JOIN memories a ON (r.owner_id,r.from_memory_id)=(a.owner_id,a.id)
       JOIN memories b ON (r.owner_id,r.to_memory_id)=(b.owner_id,b.id) WHERE r.owner_id=$1`,
      [owner],
    );
    if (cancelWhileEmbedding || qualified) {
      expect(rows).toHaveLength(0);
      return;
    }
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "complementary_responsibilities",
      provenance: "inferred",
      status: "suggested",
    });
    expect([rows[0].left_text, rows[0].right_text]).toEqual(
      expect.arrayContaining([previous, incoming]),
    );
  } finally {
    await pool.query("DELETE FROM users WHERE id=$1", [owner]);
  }
});
