import { expect, test } from "@playwright/test";
import { standard } from "./ports";

test("contextual recall stays silent while writing and revisions still save without processing", async ({
  page,
}) => {
  const origin = { Origin: standard.origin };
  const initial = "Riverside synthetic utility writing with processing off.";
  const revision = "Riverside synthetic utility service moved to Thursday.";
  await page.goto("/");
  const notebook = page.getByRole("region", { name: "Note editor" });
  const editor = notebook.getByRole("textbox", { name: "Note text" });
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/captures") &&
      response.request().method() === "POST" &&
      response.status() === 201,
  );
  await editor.fill(initial);
  const id = (await (await created).json()).capture.id as string;
  try {
    const edited = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/captures/${id}/revisions`) &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await editor.fill(revision);
    expect((await (await edited).json()).revision.text).toBe(revision);
    await expect(
      notebook.getByRole("status").filter({ hasText: /^Saved$/ }),
    ).toBeVisible();
    await page.waitForTimeout(1700);
    await expect(
      page.getByRole("region", { name: "Contextual recall" }),
    ).toHaveCount(0);
    await expect(editor).toHaveValue(revision);
    await expect(editor).toBeFocused();
    const current = await page.request.get(`/api/captures/${id}`);
    expect(current.ok()).toBe(true);
    expect((await current.json()).capture.currentText).toBe(revision);
  } finally {
    await page.request.delete(`/api/captures/${id}`, {
      headers: origin,
      timeout: 3000,
    });
  }
});
