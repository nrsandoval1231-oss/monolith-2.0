import { expect, test, type Page } from "@playwright/test";
import { standard } from "./ports";

const editor = (page: Page) =>
  page.getByRole("textbox", { name: "Note text", exact: true });
const saveStatus = (page: Page) =>
  page.getByRole("region", { name: "Note editor" }).getByRole("status");
const draftList = (page: Page) =>
  page.getByRole("region", { name: "Recover drafts" });
const origin = standard.origin;
const newNote = (page: Page) =>
  page.getByRole("button", { name: "New note", exact: true });
const close = (page: Page) =>
  page.getByRole("button", { name: "Close", exact: true });
const post = (page: Page, route: string) =>
  page.waitForResponse(
    (response) =>
      response.url().endsWith(route) &&
      response.request().method() === "POST" &&
      response.ok(),
  );

test("Riverside notes autosave, reopen, retain history and remain searchable without AI", async ({
  page,
  context,
}, info) => {
  const suffix = " " + info.project.name + "-" + Date.now();
  const march3 = `Riverside call with Jo${suffix}. Utility service slipped. May need 5–10 MW of temporary power by June. No commitment.`;
  const march18 = `Riverside update${suffix}. Jo says utility service is now expected in August. Temporary power is still an option.`;
  const april2 = `Jo at the neighborhood garden${suffix} wants five volunteers for Saturday.`;
  await page.goto("/");
  const captures = [];
  for (const text of [march3, march18, april2]) {
    const response = post(page, "/api/captures");
    await editor(page).fill(text);
    captures.push((await (await response).json()).capture);
    await expect(saveStatus(page)).toHaveText("Saved");
    await newNote(page).click();
  }
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto("/");
  const recents = reopened.getByRole("region", { name: "Recent notes" });
  await expect(
    recents.getByRole("button").filter({ hasText: suffix }),
  ).toHaveCount(3);
  await recents.getByRole("button", { name: /Riverside update/ }).click();
  await expect(editor(reopened)).toHaveValue(march18);
  const latest = march18.replace("August", "September");
  const response = post(reopened, `/api/captures/${captures[1].id}/revisions`);
  await editor(reopened).fill(latest);
  await response;
  await expect(saveStatus(reopened)).toHaveText("Saved");
  await expect(
    reopened.getByRole("dialog").getByRole("region", { name: "Note editor" }),
  ).toHaveCount(1);
  await reopened.getByText("Note history", { exact: true }).click();
  await reopened.getByText(/^First version/).click();
  await expect(reopened.getByTestId("original-text")).toHaveText(march18);
  // Tapping or tabbing to a history entry uses the palette, not the browser's blue.
  const summary = reopened.locator("summary", { hasText: /^First version/ });
  expect(
    await summary.evaluate((element) =>
      getComputedStyle(element).getPropertyValue("-webkit-tap-highlight-color"),
    ),
  ).not.toMatch(/51, 181, 229|0, 0, 0, 0\.18/);
  await summary.press("Shift+Tab");
  await reopened.keyboard.press("Tab");
  await expect(summary).toBeFocused();
  expect(
    await summary.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).toBe("solid");
  await reopened.screenshot({ path: info.outputPath("note-history.png") });
  await close(reopened).click();
  await reopened.getByRole("button", { name: "Remember", exact: true }).click();
  await reopened.getByLabel("Your memory question").fill("Riverside");
  await reopened
    .getByRole("button", { name: "Search text", exact: true })
    .click();
  const library = reopened.getByRole("region", { name: "Search results" });
  await expect(
    library
      .getByRole("button", { name: /Riverside/ })
      .filter({ hasText: suffix }),
  ).toHaveCount(2);
  await expect(library.getByText(latest)).toBeVisible();
  await expect(library.getByText(march18)).toHaveCount(0);
  await expect(library.getByText(april2)).toHaveCount(0);
  await library
    .getByRole("button", { name: new RegExp(`^Riverside update${suffix}`) })
    .click();
  await expect(editor(reopened)).toHaveValue(latest);
  await close(reopened).click();
  await expect(reopened.getByLabel("Your memory question")).toHaveValue(
    "Riverside",
  );
  await expect(library.getByText(latest)).toBeVisible();
  await reopened.request.delete(`/api/captures/${captures[1].id}`, {
    headers: { Origin: origin },
  });
  await reopened.getByLabel("Your memory question").fill("September");
  await reopened
    .getByRole("button", { name: "Search text", exact: true })
    .click();
  await expect(library.getByText(latest)).toHaveCount(0);
});

test("Remember keeps the newest inline keyword request and clears results", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Remember", exact: true }).click();
  const question = page.getByLabel("Your memory question");
  const search = page.getByRole("button", { name: "Search text", exact: true });
  const results = page.getByRole("region", { name: "Search results" });
  let releaseOld!: () => void;
  const deliverOld = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  let finishOld!: () => void;
  const oldSettled = new Promise<void>((resolve) => {
    finishOld = resolve;
  });
  await page.route("**/api/captures?**", async (route) => {
    const searchTerm = new URL(route.request().url()).searchParams.get("q");
    if (searchTerm !== "Delayed fixture" && searchTerm !== "Newest fixture")
      return route.continue();
    try {
      if (searchTerm === "Delayed fixture") await deliverOld;
      await route.fulfill({
        json: {
          captures: [
            {
              id: crypto.randomUUID(),
              capturedAt: "2026-03-18T12:00:00.000Z",
              originalText:
                `${searchTerm}. ` +
                "The note excerpt stays useful when it is longer than its heading. ".repeat(
                  12,
                ),
            },
          ],
          retrieval: "basic-keyword",
          nextCursor: null,
        },
      });
    } catch (error) {
      if (searchTerm !== "Delayed fixture") throw error;
      // The superseding request may abort the original navigation before delivery.
    } finally {
      if (searchTerm === "Delayed fixture") finishOld();
    }
  });
  try {
    await question.fill("Delayed fixture");
    const delayed = page.waitForRequest(
      (request) =>
        new URL(request.url()).searchParams.get("q") === "Delayed fixture",
    );
    await search.click();
    await delayed;
    await question.fill("Newest fixture");
    await search.click();
    const title = results.getByRole("heading", { name: /^Newest fixture/ });
    await expect(title).toBeVisible();
    expect((await title.textContent())?.length).toBeLessThanOrEqual(89);
    await expect(results.locator("li p")).toContainText(
      "The note excerpt stays useful",
    );
    releaseOld();
    await oldSettled;
    await expect(results.getByText(/Delayed fixture/)).toHaveCount(0);
    await expect(title).toBeVisible();
    await page
      .getByRole("button", { name: "Clear search", exact: true })
      .click();
    await expect(question).toBeFocused();
    await expect(question).toHaveValue("");
    await expect(results).toHaveCount(0);
  } finally {
    releaseOld();
  }
});

test("ambiguous first save and a newer draft survive reload with the same operation", async ({
  page,
}, info) => {
  await page.goto("/");
  const initial = "Interrupted synthetic note " + crypto.randomUUID();
  const newer = initial + "\nWritten while the first save was in flight.";
  let deliver!: () => void;
  const blocked = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  const sent = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/captures") && request.method() === "POST",
  );
  await page.route("**/api/captures", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await blocked;
    await route.abort("failed");
  });
  await editor(page).fill(initial);
  const originalRequest = (await sent).postDataJSON();
  await editor(page).fill(newer);
  await expect(saveStatus(page)).not.toHaveText("Saved");
  deliver();
  await expect(saveStatus(page)).toContainText("Save needs retry");
  await page.reload();
  await page.unroute("**/api/captures");
  const replay = post(page, "/api/captures");
  await draftList(page).getByRole("button", { name: initial }).click();
  await expect(editor(page)).toHaveValue(newer);
  const acknowledged = await replay;
  expect(acknowledged.status()).toBe(200);
  expect(acknowledged.request().postDataJSON()).toEqual(originalRequest);
  await expect(saveStatus(page)).toHaveText("Saved");
  const { captures } = await (
    await page.request.get("/api/captures?q=" + encodeURIComponent(initial))
  ).json();
  expect(captures).toHaveLength(1);
  expect(captures[0]).toMatchObject({
    originalText: initial,
    currentText: newer,
    noteVersion: 1,
  });
  await page.screenshot({ path: info.outputPath("home.png") });
});

test("independent drafts survive closing both tabs during an outage", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const second = await context.newPage();
  await second.goto("/");
  const names = ["First offline draft", "Second offline draft"];
  for (const [index, tab] of [page, second].entries()) {
    await tab.route("**/api/captures", (route) => route.abort("failed"));
    await editor(tab).fill(names[index]);
    await expect(saveStatus(tab)).toContainText("Save needs retry");
    await tab.close();
  }
  const recovered = await context.newPage();
  await recovered.goto("/");
  for (const name of names) {
    await draftList(recovered)
      .getByRole("button", { name, exact: true })
      .click();
    await expect(editor(recovered)).toHaveValue(name);
    await expect(saveStatus(recovered)).toHaveText("Saved");
    await newNote(recovered).click();
  }
});

test("two tabs conflict explicitly and a deleted draft cannot resurrect its note", async ({
  page,
  context,
}) => {
  const initial = "Synthetic conflict " + crypto.randomUUID();
  const create = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText: initial,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  const { capture } = await create.json();
  const url = "/#capture/" + capture.id;
  const second = await context.newPage();
  await page.goto(url);
  await second.goto(url);
  await expect(editor(page)).toHaveValue(initial);
  await expect(editor(second)).toHaveValue(initial);
  const firstText = initial + " first tab";
  const secondText = initial + " second tab";
  const revisionRoute = `/api/captures/${capture.id}/revisions`;
  const first = post(page, revisionRoute);
  await editor(page).fill(firstText);
  await first;
  await editor(second).fill(secondText);
  await expect(saveStatus(second)).toContainText("changed elsewhere");
  await second.getByRole("button", { name: "Review saved version" }).click();
  await expect(
    second.getByRole("dialog").getByText(firstText, { exact: true }),
  ).toBeVisible();
  const resolved = post(second, revisionRoute);
  await second
    .getByRole("button", { name: "Save my text as a new revision" })
    .click();
  await resolved;
  await expect(saveStatus(second)).toHaveText("Saved");
  await second.route("**" + revisionRoute, (route) => route.abort("failed"));
  await editor(second).fill(initial + " offline edit");
  await expect(saveStatus(second)).toContainText("Save needs retry");
  await page
    .getByRole("button", { name: "Delete thought", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(second.getByRole("dialog")).not.toBeVisible();
  await expect(draftList(second)).toHaveCount(0);
  expect((await second.request.get(revisionRoute)).status()).toBe(404);
});

test("keyboard writing fits a narrow viewport and timestamps first input", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.setFixedTime(new Date("2026-11-07T08:00:00.000Z"));
  await page.goto("/");
  await expect(editor(page)).toBeInViewport();
  await editor(page).focus();
  await page.clock.setFixedTime(new Date("2026-11-07T14:00:00.000Z"));
  const response = post(page, "/api/captures");
  await page.keyboard.insertText(
    "Synthetic keyboard note " + info.project.name,
  );
  expect((await (await response).json()).capture.capturedAt).toBe(
    "2026-11-07T14:00:00.000Z",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("storage failure is visible and does not block saving", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage denied", "SecurityError");
      },
    }),
  );
  await page.goto("/");
  await editor(page).fill("Synthetic note while storage is blocked.");
  await expect(page.getByRole("alert")).toContainText(
    "Draft recovery is unavailable",
  );
  await expect(saveStatus(page)).toHaveText("Saved");
});

test("session expiry preserves entered text", async ({ page }) => {
  await page.goto("/");
  await expect(editor(page)).toBeVisible();
  await page.route("**/api/captures", (route) => route.abort("failed"));
  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 302,
      headers: { location: "https://team.cloudflareaccess.invalid/login" },
    }),
  );
  const entered = "Synthetic note during session expiry.";
  await editor(page).fill(entered);
  await expect(page.getByText(/Your session has ended/).first()).toBeVisible();
  await expect(editor(page)).toHaveValue(entered);
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toHaveAttribute("href", "/cdn-cgi/access/login");
});

test("an older keyword response cannot republish text superseded by another tab", async ({
  page,
  context,
}) => {
  const token = "obsolete-" + crypto.randomUUID();
  const response = await page.request.post("/api/captures", {
    headers: { Origin: origin },
    data: {
      originalText: token,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  const { capture } = await response.json();
  const writer = await context.newPage();
  await writer.goto("/#capture/" + capture.id);
  await expect(editor(writer)).toHaveValue(token);
  await page.goto("/");
  await page.getByRole("button", { name: "All notes", exact: true }).click();
  const library = page.getByRole("dialog");
  await expect(library.getByText(token, { exact: true })).toBeVisible();
  let unblock!: () => void;
  let start!: () => void;
  const hold = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  let read = 0;
  await page.route("**/api/captures?q=" + token, async (route) => {
    if (++read !== 1) return route.continue();
    const old = await route.fetch();
    start();
    await hold;
    await route.fulfill({ response: old });
  });
  await library.getByLabel("Search notes").fill(token);
  await library.getByRole("button", { name: "Search", exact: true }).click();
  await started;
  try {
    await editor(writer).fill("Replacement " + crypto.randomUUID());
    await expect(saveStatus(writer)).toHaveText("Saved");
    await expect(library.getByText("No matching thoughts.")).toBeVisible();
  } finally {
    unblock();
  }
  await expect(library.getByText(token, { exact: true })).toHaveCount(0);
});
