import { expect, test } from "vitest";
import { AcceptanceFailure, runAcceptance } from "./acceptance-run";

test("failed journey retains the original failure, attempts every cleanup and preserves the previous receipt", async () => {
  const original = new Error("private assertion values must not be printed");
  const closeError = new Error("private close details");
  const deleteError = new Error("private database details");
  const events: string[] = [];
  let receipt = "previous passing receipt";
  let failure: unknown;
  try {
    await runAcceptance(
      async () => {
        throw original;
      },
      [
        {
          name: "runtime_close",
          run: async () => {
            events.push("close");
            throw closeError;
          },
        },
        {
          name: "synthetic_user_delete",
          run: async () => {
            events.push("delete");
            throw deleteError;
          },
        },
        {
          name: "pool_end",
          run: async () => {
            events.push("end");
          },
        },
      ],
      async () => {
        receipt = "new receipt";
      },
    );
  } catch (error) {
    failure = error;
  }
  expect(events).toEqual(["close", "delete", "end"]);
  expect(receipt).toBe("previous passing receipt");
  expect(failure).toBeInstanceOf(AcceptanceFailure);
  const captured = failure as AcceptanceFailure;
  expect(captured.runFailed).toBe(true);
  expect(captured.errors).toEqual([original, closeError, deleteError]);
  expect(captured.errors[0]).toBe(original);
  expect(captured.cleanupFailures).toEqual([
    "runtime_close",
    "synthetic_user_delete",
  ]);
  expect(captured.message).not.toContain("private");
});

test("cleanup failure prevents a passing receipt even after a successful journey", async () => {
  const failure = new Error("cleanup failed");
  let published = false;
  await expect(
    runAcceptance(
      async () => {},
      [
        {
          name: "pool_end",
          run: async () => {
            throw failure;
          },
        },
      ],
      async () => {
        published = true;
      },
    ),
  ).rejects.toMatchObject({
    runFailed: false,
    errors: [failure],
    cleanupFailures: ["pool_end"],
  });
  expect(published).toBe(false);
});

test("publishes once after all cleanup succeeds and propagates publication failure", async () => {
  const events: string[] = [];
  const publicationError = new Error("write failed");
  await expect(
    runAcceptance(
      async () => {
        events.push("run");
      },
      [
        {
          name: "cleanup",
          run: async () => {
            events.push("cleanup");
          },
        },
      ],
      async () => {
        events.push("publish");
        throw publicationError;
      },
    ),
  ).rejects.toBe(publicationError);
  expect(events).toEqual(["run", "cleanup", "publish"]);
});
