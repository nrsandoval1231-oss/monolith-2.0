import { expect, test, type Page } from "@playwright/test";
import { standard } from "./ports";

const headers = { Origin: standard.origin };
const editor = (page: Page) => page.getByRole("textbox", { name: "Note text" });
const recovery = (page: Page) =>
  page.getByRole("region", { name: "Recover drafts" });
const goTo = (page: Page, name: "Home" | "Remember" | "Explore") =>
  page
    .getByRole("button", { name, exact: true })
    .filter({ visible: true })
    .click();

async function create(
  page: Page,
  text: string,
  capturedAt = "2001-02-03T12:00:00.000Z",
) {
  const response = await page.request.post("/api/captures", {
    headers,
    data: {
      originalText: text,
      capturedAt,
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).capture as { id: string };
}

async function seedDraft(page: Page, text: string) {
  const { id: owner } = await (await page.request.get("/api/session")).json();
  await page.goto("/");
  await page.evaluate(
    ({ owner, text }) => {
      const slot = crypto.randomUUID();
      localStorage.setItem(
        `monolith:v2:draft:${encodeURIComponent(owner)}:${slot}`,
        JSON.stringify({
          slot,
          text,
          saved: "",
          capturedAt: "2025-03-04T12:00:00.000Z",
          version: 0,
        }),
      );
    },
    { owner, text },
  );
  await page.reload();
}

test("similar drafts can be told apart and discarded only on confirmation", async ({
  page,
}) => {
  const title = "Synthetic draft " + crypto.randomUUID();
  await seedDraft(page, `${title}\nBring the blue ladder.`);
  await seedDraft(page, `${title}\nBring the red ladder.`);
  const items = recovery(page).getByRole("listitem").filter({ hasText: title });
  await expect(items).toHaveCount(2);
  const blue = items.filter({ hasText: "blue ladder" });
  await expect(blue.locator("time")).toContainText("2025");
  const name = blue.getByRole("button", { name: title, exact: true });
  await expect(name).toHaveAccessibleDescription(/blue ladder/);

  await blue.getByRole("button", { name: "Discard", exact: true }).click();
  const keep = blue.getByRole("button", { name: "Keep draft" });
  await expect(keep).toBeFocused();
  await keep.press("Enter");
  await expect(items).toHaveCount(2);
  await expect(
    blue.getByRole("button", { name: "Discard", exact: true }),
  ).toBeFocused();

  await blue.getByRole("button", { name: "Discard", exact: true }).click();
  await blue.getByRole("button", { name: "Discard permanently" }).click();
  await expect(items).toHaveCount(1);
  await expect(editor(page)).toBeFocused();
  await page.reload();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText("red ladder");
});

test("a draft another tab is writing is not discarded", async ({ context }) => {
  const writer = await context.newPage();
  await writer.route("**/api/captures", (route) =>
    route.request().method() === "POST" ? route.abort() : route.fallback(),
  );
  await writer.goto("/");
  const text = "Synthetic held draft " + crypto.randomUUID();
  await editor(writer).fill(text);
  const other = await context.newPage();
  await other.goto("/");
  const item = recovery(other).getByRole("listitem").filter({ hasText: text });
  await item.getByRole("button", { name: "Discard", exact: true }).click();
  await item.getByRole("button", { name: "Discard permanently" }).click();
  await expect(
    other.getByRole("region", { name: "Note editor" }).getByRole("status"),
  ).toHaveText("This draft is open in another tab.");
  await expect(item).toHaveCount(1);
});

test("without Web Locks a draft is kept and not offered for removal", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "locks", {
      get: () => undefined,
    }),
  );
  const title = "Synthetic unlocked draft " + crypto.randomUUID();
  await seedDraft(page, title);
  const item = recovery(page).getByRole("listitem").filter({ hasText: title });
  await expect(item.getByRole("button", { name: title })).toBeVisible();
  await expect(
    item.getByRole("button", { name: "Discard", exact: true }),
  ).toHaveCount(0);
});

test("unfinished cleanup stays on screen until dismissed", async ({ page }) => {
  await page.clock.install();
  const { id } = await create(page, "Synthetic pending " + crypto.randomUUID());
  await page.route(`**/api/captures/${id}`, (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({
          json: {
            captureId: id,
            submissionKey: crypto.randomUUID(),
            activeDataDeleted: true,
            objectCleanup: "pending",
          },
        })
      : route.fallback(),
  );
  await page.goto("/#capture/" + id);
  await page.getByRole("button", { name: "Delete thought" }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  const notice = page.getByText("Object cleanup is still pending.");
  await expect(notice).toBeVisible();
  await page.clock.runFor(60_000);
  await goTo(page, "Remember");
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(notice).toHaveCount(0);
});

test("All notes search shows the matching passage and the last saved date", async ({
  page,
}) => {
  const word = "zephyr" + Date.now();
  await create(
    page,
    `Synthetic long note. ${"filler ".repeat(80)}${word} end.`,
  );
  await page.goto("/");
  await page.getByRole("button", { name: "All notes", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "All notes" });
  await dialog.getByRole("textbox", { name: "Search notes" }).fill(word);
  await dialog.getByRole("button", { name: "Search", exact: true }).click();
  const row = dialog.locator(".capture-list li");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".capture-preview")).toContainText(word);
  await expect(row.locator(".capture-preview")).toContainText(/^…/);
  // Written in 2001 by the client, saved now.
  await expect(row.locator("time")).not.toContainText("2001");

  await dialog.getByRole("button", { name: "Export my memories" }).click();
  await expect(
    dialog.getByText("Export ready. Your download has started."),
  ).toBeVisible();
});

test("Remember announces result counts and the question limit", async ({
  page,
}) => {
  const word = "quartz" + Date.now();
  await create(page, `Synthetic ${word} note.`);
  await page.goto("/");
  await goTo(page, "Remember");
  const question = page.getByRole("textbox", { name: "Your memory question" });
  await question.fill(word);
  await question.press("Enter");
  await expect(page.getByText("1 note found.", { exact: true })).toBeAttached();
  const notice = page.getByText("A question holds up to 500 characters.");
  await expect(notice).toHaveCount(0);
  await question.fill("y".repeat(600));
  await expect(question).toHaveValue("y".repeat(500));
  await expect(notice).toBeVisible();
});

test("changing page updates the title and moves focus to the page", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Monolith");
  await goTo(page, "Remember");
  await expect(page).toHaveTitle("Remember · Monolith");
  await expect(page.getByRole("main", { name: "Remember" })).toBeFocused();
  await goTo(page, "Explore");
  await expect(page).toHaveTitle("Explore · Monolith");
  await expect(page.getByRole("main", { name: "Explore" })).toBeFocused();
  await goTo(page, "Home");
  await expect(page).toHaveTitle("Monolith");
});

test("the Explore list says when nothing matches and cuts whole characters", async ({
  page,
}) => {
  await create(
    page,
    "a".repeat(159) + "🌿 synthetic tail",
    new Date().toISOString(),
  );
  await page.goto("/");
  await goTo(page, "Explore");
  // The toggle reads "3D view" when the scene cannot start and the list shows.
  const toggle = page.getByRole("button", { name: /^(List|3D) view$/ });
  await expect(toggle).toBeVisible();
  if ((await toggle.textContent()) === "List view") await toggle.click();
  const list = page.getByRole("group", { name: "Memories in this projection" });
  await expect(list).toContainText("a".repeat(159) + "🌿…");
  await page
    .getByRole("textbox", { name: "Search this projection" })
    .fill("nothing-" + crypto.randomUUID());
  await expect(
    list.getByText("No memories in this view match your search."),
  ).toBeVisible();
});

test("the deletion notice clears itself", async ({ page }) => {
  await page.clock.install();
  const text = "Synthetic note to delete " + crypto.randomUUID();
  const { id } = await create(page, text);
  await page.goto("/#capture/" + id);
  await page.getByRole("button", { name: "Delete thought" }).click();
  await expect(
    page.getByRole("button", { name: "Keep thought" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  const notice = page.getByText("Thought deleted from active storage.");
  await expect(notice).toBeVisible();
  await page.clock.runFor(11_000);
  await expect(notice).toHaveCount(0);
});
