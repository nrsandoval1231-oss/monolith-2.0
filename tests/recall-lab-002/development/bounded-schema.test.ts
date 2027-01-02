import { expect, test } from "vitest";
import { noteAnswerSchema } from "../../../packages/memory/src/note-answer";

test("keeps the hosted and local default schemas unchanged", () => {
  const hosted = noteAnswerSchema({ local: false });
  expect(hosted).toEqual({
    type: "object",
    additionalProperties: false,
    required: ["disposition", "claims", "missing"],
    properties: {
      disposition: {
        type: "string",
        enum: ["answered", "partial", "unknown", "clarify", "conflict"],
      },
      claims: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["text", "cites", "calc"],
          properties: {
            text: { type: "string" },
            cites: { type: "array", items: { type: "integer" } },
            calc: { type: "string" },
          },
        },
      },
      missing: { type: "array", items: { type: "string" } },
    },
  });
  expect(noteAnswerSchema({ local: true, bounded: false })).toEqual(
    noteAnswerSchema({ local: true }),
  );
  expect(noteAnswerSchema({ local: true })).toMatchObject({
    anyOf: [
      {
        type: "object",
        additionalProperties: false,
        required: ["disposition", "claims", "missing"],
        properties: {
          disposition: {
            type: "string",
            enum: ["answered", "partial", "clarify", "conflict"],
          },
          claims: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "cites", "calc"],
              properties: {
                text: { type: "string", minLength: 1 },
                cites: { type: "array", items: { type: "integer" } },
                calc: { type: "string" },
              },
            },
          },
          missing: { type: "array", items: { type: "string" } },
        },
      },
      {
        type: "object",
        additionalProperties: false,
        required: ["disposition", "claims", "missing"],
        properties: {
          disposition: { type: "string", enum: ["unknown"] },
          claims: { type: "array", maxItems: 0, items: { type: "string" } },
          missing: { type: "array", items: { type: "string" } },
        },
      },
    ],
  });
});

test("bounds local claims, citations and strings while retaining disposition branches", () => {
  const schema = noteAnswerSchema({ local: true, bounded: true });
  expect(schema).toMatchObject({
    anyOf: [
      {
        additionalProperties: false,
        required: ["disposition", "claims", "missing"],
        properties: {
          disposition: { enum: ["answered", "partial", "clarify", "conflict"] },
          claims: {
            minItems: 1,
            maxItems: 16,
            items: {
              additionalProperties: false,
              required: ["text", "cites", "calc"],
              properties: {
                text: { type: "string", minLength: 1, maxLength: 1000 },
                cites: {
                  type: "array",
                  minItems: 1,
                  maxItems: 32,
                  items: { type: "integer", minimum: 1 },
                },
                calc: { type: "string", maxLength: 512 },
              },
            },
          },
          missing: {
            type: "array",
            maxItems: 4,
            items: { type: "string", maxLength: 200 },
          },
        },
      },
      {
        properties: {
          disposition: { enum: ["unknown"] },
          claims: { maxItems: 0 },
          missing: { maxItems: 4, items: { maxLength: 200 } },
        },
      },
    ],
  });
});

test("rejects bounded schema for hosted models", () => {
  expect(() => noteAnswerSchema({ local: false, bounded: true })).toThrow(
    "bounded_schema_requires_local",
  );
});
