import { expect, test } from "@playwright/test";
import { standard } from "./ports";
import type { NoteRelationshipList } from "@monolith/contracts";

const headers = { Origin: standard.origin };

test("a delayed relationship read cannot republish passages for an older edit", async ({
  page,
}) => {
  const text = "Synthetic relationship race " + crypto.randomUUID();
  const capturedAt = "2026-03-18T12:00:00.000Z";
  const response = await page.request.post("/api/captures", {
    headers,
    data: {
      originalText: text,
      capturedAt,
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const { capture } = await response.json();
  const path = `/api/captures/${capture.id}/relationships`;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reading!: () => void;
  const initialRead = new Promise<void>((resolve) => {
    reading = resolve;
  });
  let first = true;
  const earlier: NoteRelationshipList = {
    noteVersion: 0,
    relationships: [
      {
        id: crypto.randomUUID(),
        status: "suggested",
        type: "shared_project",
        confidence: 0.7,
        rationale: "Earlier evidence must stay hidden.",
        version: 0,
        canUndo: false,
        basis: "a".repeat(64),
        from: {
          captureId: capture.id,
          noteVersion: 0,
          capturedAt,
          quote: text,
          spanStart: 0,
          spanEnd: text.length,
        },
        to: {
          captureId: crypto.randomUUID(),
          noteVersion: 0,
          capturedAt,
          quote: "Earlier related passage.",
          spanStart: 0,
          spanEnd: 24,
        },
      },
    ],
  };
  try {
    await page.route(`**${path}`, async (route) => {
      if (!first)
        return route.fulfill({ json: { noteVersion: 1, relationships: [] } });
      first = false;
      reading();
      await held;
      await route.fulfill({ json: earlier });
    });
    await page.goto(`/#capture/${capture.id}`);
    const panel = page.getByRole("region", {
      name: "Related notes",
      exact: true,
    });
    const show = panel.getByText("Related notes", { exact: true });
    await show.click();
    await initialRead;
    const editor = page.getByRole("textbox", {
      name: "Note text",
      exact: true,
    });
    const revised = text + "\nLatest owner text.";
    await editor.fill(revised);
    await expect(
      page.getByRole("region", { name: "Note editor" }).getByRole("status"),
    ).toHaveText("Saved");
    await show.click();
    await expect(
      panel.getByText("No active relationships for this revision."),
    ).toBeVisible();
    await editor.focus();
    const delivered = page.waitForResponse(
      async (item) =>
        item.url().endsWith(path) && (await item.json()).noteVersion === 0,
    );
    release();
    await delivered;
    await expect(
      panel.getByText(earlier.relationships[0].rationale, { exact: true }),
    ).toHaveCount(0);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue(revised);
  } finally {
    release();
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers,
      timeout: 3000,
    });
  }
});
