import { expect, test } from "@playwright/test";
import { standard } from "./ports";

const headers = { Origin: standard.origin };

test("owner titles and keyword search stay available with automatic organization off", async ({
  page,
}) => {
  const text = "Private synthetic note " + crypto.randomUUID();
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Note text", exact: true });
  const create = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/captures") &&
      response.request().method() === "POST" &&
      response.status() === 201,
  );
  await editor.fill(text);
  const { capture } = await (await create).json();
  try {
    const panel = page.getByRole("region", { name: "Note organization" });
    await expect(
      panel.getByText("Automatic organization is off."),
    ).toBeVisible();
    await expect(
      panel.getByRole("list", { name: "Note collections" }),
    ).toHaveCount(0);
    await panel.getByText("Edit title and tags").click();
    await panel.getByLabel("Note title").fill("My private title");
    await panel
      .getByRole("button", { name: "Save title", exact: true })
      .click();
    await expect(
      panel.getByText("My private title", { exact: true }),
    ).toBeVisible();
    await expect(editor).toHaveValue(text);
    await page.reload();
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Search notes").fill(text);
    await dialog.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      dialog.getByText("My private title", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(text, { exact: true })).toBeVisible();
  } finally {
    await page.request.delete(`/api/captures/${capture.id}`, { headers });
  }
});

test("a delayed organization read cannot replace metadata for the newer revision", async ({
  page,
}) => {
  const text = "Synthetic revision race " + crypto.randomUUID();
  const response = await page.request.post("/api/captures", {
    headers,
    data: {
      originalText: text,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const { capture } = await response.json();
  const path = `/api/captures/${capture.id}/organization`;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let capturedRead!: () => void;
  const initialRead = new Promise<void>((resolve) => {
    capturedRead = resolve;
  });
  let initialRequest: import("@playwright/test").Request | undefined;
  try {
    const older = await page.request.patch(path, {
      headers,
      data: {
        noteVersion: 0,
        operationVersion: 0,
        title: "Earlier owner title",
      },
    });
    expect(older.ok()).toBe(true);
    await page.route("**" + path, async (route) => {
      if (initialRequest) return route.continue();
      initialRequest = route.request();
      const snapshot = await route.fetch();
      capturedRead();
      await gate;
      await route.fulfill({ response: snapshot });
    });
    await page.goto("/#capture/" + capture.id);
    await initialRead;

    const newer = await page.request.patch(path, {
      headers,
      data: {
        noteVersion: 0,
        operationVersion: 1,
        title: "Latest owner title",
      },
    });
    expect(newer.ok()).toBe(true);
    const editor = page.getByRole("textbox", {
      name: "Note text",
      exact: true,
    });
    const updatedText = text + "\nLatest owner text.";
    await editor.fill(updatedText);
    await expect(
      page.getByRole("region", { name: "Note editor" }).getByRole("status"),
    ).toHaveText("Saved");
    const panel = page.getByRole("region", { name: "Note organization" });
    await expect(
      panel.getByText("Latest owner title", { exact: true }),
    ).toBeVisible();

    const delivered = page.waitForResponse(
      (result) => result.request() === initialRequest,
    );
    release();
    expect((await (await delivered).json()).organization).toMatchObject({
      noteVersion: 0,
      title: "Earlier owner title",
    });
    await expect(
      panel.getByText("Earlier owner title", { exact: true }),
    ).toHaveCount(0);
    await expect(
      panel.getByText("Latest owner title", { exact: true }),
    ).toBeVisible();
    await expect(editor).toHaveValue(updatedText);
  } finally {
    release();
    await page.request.delete(`/api/captures/${capture.id}`, {
      headers,
      timeout: 3000,
    });
  }
});

test("the owner renames a collection and adds the note to another", async ({
  page,
}) => {
  const works = {
    id: "topic:works",
    kind: "topic",
    label: "Utility upgrade",
  };
  const garden = { id: "topic:garden", kind: "topic", label: "Garden" };
  let collections: Array<Record<string, unknown>> = [works];
  const sent: unknown[] = [];
  await page.route("**/api/captures/*/organization", async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      sent.push(request.postDataJSON());
      collections = [...collections, garden];
    }
    await route.fulfill({
      json: {
        organization: {
          noteVersion: 0,
          operationVersion: 0,
          title: null,
          tags: [],
          collections,
          overrides: { title: null, tags: null, excludedCollections: [] },
          status: "ready",
        },
      },
    });
  });
  await page.route("**/api/collections**", async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      sent.push(request.postDataJSON());
      collections = [{ ...works, label: "Riverside works", renamed: true }];
      return route.fulfill({ json: { renamed: true } });
    }
    await route.fulfill({
      json: {
        collections: [...collections, garden].map((collection) => ({
          ...collection,
          noteCount: 1,
        })),
        nextCursor: null,
      },
    });
  });
  await page.goto("/");
  const create = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/captures") &&
      response.request().method() === "POST" &&
      response.status() === 201,
  );
  await page
    .getByRole("textbox", { name: "Note text", exact: true })
    .fill("Synthetic collection note " + crypto.randomUUID());
  const { capture } = await (await create).json();
  try {
    const panel = page.getByRole("region", { name: "Note organization" });
    const rename = panel.getByRole("button", {
      name: "Rename Utility upgrade collection",
    });
    expect((await rename.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await rename.click();
    await panel.getByLabel("Collection name").fill("Riverside works");
    await panel.getByRole("button", { name: "Save name" }).click();
    await expect(panel.getByText("Collection name saved.")).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "Hide Riverside works collection" }),
    ).toBeVisible();

    await panel.getByText("Add to a collection").click();
    const select = panel.getByLabel("Collection to add");
    expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await select.selectOption("topic:garden");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await expect(
      panel.getByRole("button", { name: "Hide Garden collection" }),
    ).toBeVisible();
    expect(sent).toEqual([
      { name: "Riverside works" },
      { noteVersion: 0, operationVersion: 0, addCollection: "topic:garden" },
    ]);
  } finally {
    await page.request.delete(`/api/captures/${capture.id}`, { headers });
  }
});
