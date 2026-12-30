import { expect, test, type Page } from "@playwright/test";
import type { GraphResponse } from "@monolith/contracts";

test.use({ timezoneId: "America/Chicago" });
const origin = "http://localhost:5173";
async function goTo(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
}

test("Remember uses local dates and the entire result opens the note", async ({
  page,
}) => {
  const title = "Synthetic visual note " + crypto.randomUUID();
  const excerpt = "A useful source passage to reopen by tapping anywhere.";
  const response = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText: title + "\n" + excerpt,
      capturedAt: "2026-12-28T00:10:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const { capture } = await response.json();
  try {
    await page.goto("/");
    await goTo(page, "Remember");
    await page.getByLabel("Your memory question").fill(title);
    await goTo(page, "Search text");
    const row = page
      .getByRole("region", { name: "Search results" })
      .locator("li")
      .filter({ hasText: title });
    await expect(row.locator("time")).toHaveText("Dec 27, 2026");
    await expect(row.locator("time")).toHaveAttribute(
      "datetime",
      capture.capturedAt,
    );
    const snippet = row.getByText(excerpt, { exact: true });
    await expect(snippet).toBeVisible();
    const box = (await snippet.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Note text" })).toHaveValue(
      title + "\n" + excerpt,
    );
    await page.setViewportSize({ width: 390, height: 568 });
    const dialog = page.getByRole("dialog");
    await dialog.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect
      .poll(() => dialog.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(
      dialog.getByRole("button", { name: "Close", exact: true }),
    ).toBeInViewport();
    await goTo(page, "Close");
    await expect(page.getByLabel("Your memory question")).toHaveValue(title);
    await expect(row).toBeVisible();
  } finally {
    await page.request.delete("/api/captures/" + capture.id, {
      headers: { Origin: origin },
    });
  }
});

test("Explore shows sparse note titles only on hover and provides an explicit no-match state", async ({
  page,
}) => {
  const originalText = "Synthetic sparse title";
  const result = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(result.status()).toBe(201);
  const { capture } = await result.json();
  try {
    await page.route("**/api/graph?*", async (route) => {
      const response = await route.fetch();
      const graph: GraphResponse = await response.json();
      graph.captures = graph.captures.filter((item) => item.id === capture.id);
      graph.nodes = [];
      graph.edges = [];
      graph.clusters = graph.clusters.filter((item) => item.id === "captures");
      await route.fulfill({ response, json: graph });
    });
    await page.goto("/");
    await goTo(page, "Explore");
    await expect(page.locator(".explore-projection")).toContainText("1 note");
    const canvas = page.locator(".explore-page canvas[data-note-spheres='1']");
    await expect(canvas).toBeVisible({ timeout: 20000 });
    const note = page.locator(".explore-label");
    await expect(note).toHaveCount(0);
    await canvas.hover();
    await expect(note).toContainText(originalText);
    await expect(note).toBeVisible();
    await page.mouse.move(1, 1);
    await expect(note).toHaveCount(0);
    await page
      .getByLabel("Search this projection")
      .fill("unmatched " + crypto.randomUUID());
    await expect(page.locator(".explore-projection")).toContainText(
      "0 matches",
    );
    await goTo(page, "List view");
    await expect(
      page.getByText("No matching notes in this view."),
    ).toBeVisible();
    await goTo(page, "Clear projection search");
    await expect(page.locator(".explore-access-list button")).toHaveCount(1);
  } finally {
    await page.request.delete("/api/captures/" + capture.id, {
      headers: { Origin: origin },
    });
  }
});
