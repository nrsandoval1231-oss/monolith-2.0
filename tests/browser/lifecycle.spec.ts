import { test, expect } from "@playwright/test";
import { standard } from "./ports";
import { readFile } from "node:fs/promises";

test("capture, correct, inspect history, export and intentionally delete", async ({
  page,
}, info) => {
  await page.goto("/");
  const original = `Synthetic lifecycle ${info.project.name} ${Date.now()}.\n  Original stays unchanged.`;
  await page.getByLabel("Note text").fill(original);
  const savedResponse = page.waitForResponse(
    (r) => r.url().endsWith("/api/captures") && r.request().method() === "POST",
  );
  const { capture } = await (await savedResponse).json();
  await page.goto("/#capture/" + capture.id);
  await expect(page.getByTestId("original-text")).toHaveText(original);
  await page
    .getByLabel("Your interpretation")
    .fill("First user interpretation.");
  await page
    .getByRole("button", { name: "Save interpretation", exact: true })
    .click();
  await expect(page.getByText("Interpretation saved.")).toBeVisible();
  await page
    .getByLabel("Your interpretation")
    .fill("A corrected interpretation.");
  await page
    .getByRole("button", { name: "Save interpretation", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Correction history", exact: true })
    .click();
  await expect(
    page.getByText("First user interpretation.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("original-text")).toHaveText(original);
  await page
    .getByText("First user interpretation.", { exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `tests/evidence/canonical-ui/regression-prior-lifecycle-${info.project.name}-history.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "All notes", exact: true }).click();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export my memories", exact: true })
    .click();
  const file = await download;
  const content = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(content.complete).toBe(true);
  expect(
    content.captures.find((x: { id: string }) => x.id === capture.id)
      .original_text,
  ).toBe(original);
  expect(
    content.corrections.filter(
      (x: { capture_id: string }) => x.capture_id === capture.id,
    ),
  ).toHaveLength(2);
  await page
    .getByRole("button", {
      name: new RegExp(`Synthetic lifecycle ${info.project.name}`),
    })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Delete thought", exact: true })
    .click();
  await expect(
    page.getByText(
      "This removes the note, its revisions and interpretation history from active storage.",
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `tests/evidence/canonical-ui/regression-prior-lifecycle-${info.project.name}-delete-confirmation.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "Keep thought", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("textbox", { name: "Note text" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Delete thought", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Thought deleted from active storage" }),
  ).toBeVisible();
  await page.goto("/#capture/" + capture.id);
  await expect(page.getByRole("alert")).toContainText("Capture not found");
  expect((await page.request.get("/api/captures/" + capture.id)).status()).toBe(
    404,
  );
  expect(
    (
      await page.request.get("/api/captures/" + capture.id + "/corrections")
    ).status(),
  ).toBe(404);
});

test("deletion retry clears matching browser drafts and old keys cannot resurrect content", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByLabel("Note text").fill("Synthetic pending draft to forget.");
  const sent = page.waitForRequest(
    (r) => r.url().endsWith("/api/captures") && r.method() === "POST",
  );
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/captures") && r.request().method() === "POST",
  );
  const input = (await sent).postDataJSON();
  const { id: owner } = await (await page.request.get("/api/session")).json();
  const { capture } = await (await saved).json();
  await page.reload(); // Release the first editor's draft slot before recovery.
  // An uncertain previous submission may still be kept in another tab.
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(
    ({ input, owner }) => {
      const d = { ...input, pending: true };
      sessionStorage.setItem(`monolith:v1:draft:${owner}`, JSON.stringify(d));
      localStorage.setItem(`monolith:v1:draft:${owner}`, JSON.stringify(d));
    },
    { input, owner },
  );
  await other.route("**/api/captures", (route) =>
    route.request().method() === "POST"
      ? route.abort("failed")
      : route.continue(),
  );
  await other.reload();
  await other
    .getByRole("region", { name: "Recover drafts" })
    .getByRole("button", { name: input.originalText })
    .click();
  await expect(other.getByLabel("Note text")).toHaveValue(input.originalText);
  await page.goto("/#capture/" + capture.id);
  await page
    .getByRole("button", { name: "Delete thought", exact: true })
    .click();
  let first = true;
  await page.route("**/api/captures/" + capture.id, async (route) => {
    if (route.request().method() === "DELETE" && first) {
      first = false;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Thought deleted from active storage" }),
  ).toBeVisible();
  await expect(other.getByLabel("Note text")).toHaveValue("");
  expect(
    (
      await page.request.post("/api/captures", {
        headers: { Origin: standard.origin },
        data: input,
      })
    ).status(),
  ).toBe(410);
  // A closed/offline tab recovers an old browser copy: sign-in must reconcile it.
  await other.evaluate(
    ({ input, owner }) => {
      const d = { ...input, pending: true };
      sessionStorage.setItem(`monolith:v1:draft:${owner}`, JSON.stringify(d));
      localStorage.setItem(`monolith:v1:draft:${owner}`, JSON.stringify(d));
    },
    { input, owner },
  );
  await other.reload();
  const recovery = other.getByRole("region", { name: "Recover drafts" });
  await expect(recovery).toContainText("This draft belongs to a deleted note.");
  await expect(recovery).not.toContainText(input.originalText);
  await recovery.getByRole("button", { name: "Remove draft" }).click();
  await recovery.getByRole("button", { name: "Discard permanently" }).click();
  await expect(other.getByLabel("Note text")).toHaveValue("");
  await expect(recovery).toHaveCount(0);
  await other.close();
});

test("failed export never starts a download", async ({ page }) => {
  const downloads: string[] = [];
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  await page.goto("/");
  await page.getByRole("button", { name: "All notes", exact: true }).click();
  await page.route("**/api/export", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "storage_unavailable",
          message: "Export could not be prepared. Please retry.",
        },
      }),
    }),
  );
  await page
    .getByRole("button", { name: "Export my memories", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Export could not be prepared",
  );
  expect(downloads).toEqual([]);
});

test("correction failures retain text and retries do not duplicate history", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByLabel("Note text")
    .fill("Synthetic correction retry original.");
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/captures") && r.request().method() === "POST",
  );
  const { capture } = await (await saved).json();
  await page.goto("/#capture/" + capture.id);
  await page
    .getByLabel("Your interpretation")
    .fill("A personal note worth keeping.");
  let first = true;
  await page.route(
    "**/api/captures/" + capture.id + "/corrections",
    async (route) => {
      if (route.request().method() === "POST" && first) {
        first = false;
        await route.fetch();
        await route.abort("failed");
      } else await route.continue();
    },
  );
  await page
    .getByRole("button", { name: "Save interpretation", exact: true })
    .click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel("Your interpretation")).toHaveValue(
    "A personal note worth keeping.",
  );
  await page
    .getByRole("button", { name: "Save interpretation", exact: true })
    .click();
  await expect(page.getByText("Interpretation saved.")).toBeVisible();
  const history = await (
    await page.request.get("/api/captures/" + capture.id + "/corrections")
  ).json();
  expect(history.corrections).toHaveLength(1);
});

for (const view of ["list", "detail"] as const)
  test(`deletion invalidates a delayed ${view} read`, async ({
    page,
    context,
  }) => {
    const text = `Synthetic delayed ${view} ${Date.now()}`;
    await page.goto("/");
    const response = await page.request.post("/api/captures", {
      headers: { Origin: standard.origin },
      data: {
        originalText: text,
        capturedAt: new Date().toISOString(),
        idempotencyKey: crypto.randomUUID(),
      },
    });
    const { capture } = await response.json();
    const other = await context.newPage();
    await other.goto("/#capture/" + capture.id);
    await expect(other.getByTestId("original-text")).toHaveText(text);
    let release!: () => void, held!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fetched = new Promise<void>((r) => (held = r));
    let first = true;
    const pattern =
      view === "list" ? "**/api/captures?*" : "**/api/captures/" + capture.id;
    await page.route(pattern, async (route) => {
      if (first && route.request().method() === "GET") {
        first = false;
        const result = await route.fetch();
        held();
        await gate;
        await route.fulfill({ response: result });
      } else await route.continue();
    });
    if (view === "list")
      await page
        .getByRole("button", { name: "All notes", exact: true })
        .click();
    else await page.goto("/#capture/" + capture.id);
    await fetched;
    await other
      .getByRole("button", { name: "Delete thought", exact: true })
      .click();
    await other
      .getByRole("button", { name: "Delete permanently", exact: true })
      .click();
    await expect(
      page.getByText("Thought deleted from active storage.", { exact: true }),
    ).toHaveText("Thought deleted from active storage.");
    const delivered = page.waitForResponse((r) =>
      view === "list"
        ? r.url().includes("/api/captures?")
        : r.url().endsWith("/api/captures/" + capture.id),
    );
    release();
    await (await delivered).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(page.getByText(text, { exact: true })).toHaveCount(0);
    await other.close();
  });

test("unsaved interpretations ask before reload and hash navigation", async ({
  page,
}) => {
  await page.goto("/");
  const create = async (text: string) =>
    (
      await (
        await page.request.post("/api/captures", {
          headers: { Origin: standard.origin },
          data: {
            originalText: text,
            capturedAt: new Date().toISOString(),
            idempotencyKey: crypto.randomUUID(),
          },
        })
      ).json()
    ).capture;
  const first = await create("Synthetic protected interpretation source");
  const second = await create("Synthetic alternate source");
  await page.goto("/#capture/" + first.id);
  const note = page.getByLabel("Your interpretation");
  await note.click();
  await note.fill("This unsaved interpretation must not vanish.");
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.reload({ timeout: 1000 }).catch(() => undefined);
  expect(dialogs).toContain("beforeunload");
  await expect(note).toHaveValue(
    "This unsaved interpretation must not vanish.",
  );
  await page.evaluate((id) => {
    location.hash = "capture/" + id;
  }, second.id);
  await expect(page).toHaveURL(new RegExp(first.id + "$"));
  expect(dialogs).toContain("confirm");
  await expect(note).toHaveValue(
    "This unsaved interpretation must not vanish.",
  );
});

test("recovering a failed initial interpretation load shows saved text without dirty state", async ({
  page,
}) => {
  await page.goto("/");
  const { capture } = await (
    await page.request.post("/api/captures", {
      headers: { Origin: standard.origin },
      data: {
        originalText: "Synthetic recovered interpretation source",
        capturedAt: new Date().toISOString(),
        idempotencyKey: crypto.randomUUID(),
      },
    })
  ).json();
  await page.request.post("/api/captures/" + capture.id + "/corrections", {
    headers: { Origin: standard.origin },
    data: {
      text: "A saved interpretation worth showing.",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    },
  });
  // React StrictMode runs the mount effect twice in development, so both
  // attempts must fail before the recovery alert appears. Each attempt's idempotent
  // GET is retried once by the client, so four requests must fail.
  let failures = 0;
  await page.route(
    "**/api/captures/" + capture.id + "/corrections",
    async (route) => {
      if (route.request().method() === "GET" && failures < 4) {
        failures++;
        await route.abort("failed");
      } else await route.continue();
    },
  );
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto("/#capture/" + capture.id);
  await expect(page.getByRole("alert")).toBeVisible();
  await page
    .getByRole("button", { name: "Review latest version", exact: true })
    .click();
  const note = page.getByLabel("Your interpretation");
  await expect(note).toHaveValue("A saved interpretation worth showing.");
  // Recovered server text is not an unsaved edit and must not enable a clearing save.
  await expect(
    page.getByRole("button", { name: "Save interpretation", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect(dialogs).toEqual([]);
});

test("repeated Escape never closes the dialog behind the app's back", async ({
  page,
}) => {
  await page.goto("/");
  const created = await page.request.post("/api/captures", {
    headers: { Origin: standard.origin },
    data: {
      originalText: "Synthetic repeated escape source",
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  const { capture } = (await created.json()) as { capture: { id: string } };
  await page.goto("/#capture/" + capture.id);
  const note = page.getByLabel("Your interpretation");
  await note.fill("This unsaved interpretation must stay open.");
  let accept = false;
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    if (accept) await dialog.accept();
    else await dialog.dismiss();
  });
  const open = page.locator("dialog[open]");
  // Browsers only allow the first Escape to be prevented; later ones close the
  // dialog natively unless the app reopens it.
  for (let press = 1; press <= 3; press++) {
    await page.keyboard.press("Escape");
    await expect.poll(() => dialogs.length).toBe(press);
    await expect(open).toBeVisible();
    await expect(note).toHaveValue(
      "This unsaved interpretation must stay open.",
    );
  }
  // The app still controls the dialog: a button works and a confirmed close ends it.
  await expect(
    page.getByRole("button", { name: "Save interpretation", exact: true }),
  ).toBeEnabled();
  accept = true;
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(open).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("button", { name: "All notes", exact: true }).click();
  await expect(open).toBeVisible();
  await page.request.delete("/api/captures/" + capture.id, {
    headers: { Origin: standard.origin },
  });
});
