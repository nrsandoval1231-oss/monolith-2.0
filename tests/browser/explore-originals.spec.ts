import { expect, test } from "@playwright/test";
test("unprocessed originals remain searchable and selectable in Explore", async ({
  page,
}) => {
  test.setTimeout(45000);
  await page.goto("/");
  const originalText = "Synthetic original exploration " + crypto.randomUUID();
  const response = await page.request.post("/api/captures", {
    headers: { Origin: "http://localhost:5173" },
    data: {
      originalText,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const { capture } = await response.json();
  try {
    const desktop = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    await (
      (await desktop.isVisible())
        ? desktop
        : page.getByRole("navigation", {
            name: "Mobile navigation",
            exact: true,
          })
    )
      .getByRole("button", { name: "Explore", exact: true })
      .click();
    await expect(
      page.locator(".explore-context nav button").first(),
    ).toBeVisible();
    const projection = await (await page.request.get("/api/graph")).json();
    expect(projection.mode).toBe("disabled");
    expect(projection.nodes).toEqual([]);
    expect(projection.edges).toEqual([]);
    expect(
      projection.captures.map((item: { id: string }) => item.id),
    ).toContain(capture.id);
    await page
      .getByLabel("Search this projection", { exact: true })
      .fill(originalText);
    await expect(page.locator(".explore-intro")).toContainText("1 match");
    await page.getByRole("button", { name: /List view/ }).click();
    await expect(page.locator(".explore-access-list button")).toHaveCount(1);
    await page.locator(".explore-access-list button").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".explore-context blockquote")).toHaveText(
      originalText,
    );
    await page.getByRole("button", { name: /Open source memory/ }).click();
    await expect(page.getByTestId("original-text")).toHaveText(originalText);
  } finally {
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers: { Origin: "http://localhost:5173" },
    });
  }
});
