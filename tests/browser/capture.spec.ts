import { expect, test, type Page } from "@playwright/test";
test("captures, survives failure/reload, and retrieves original in a fresh browser session", async ({
  page,
  browser,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Write", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  await expect(
    page.getByText("Image capture is not available yet."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Write", exact: true }).click();
  const text = `A synthetic ${info.project.name} thought ${Date.now()}.\n  Preserve this spacing.  `;
  await page.getByLabel("Your thought").fill(text);
  await page.route("**/api/captures", async (route) => {
    if (route.request().method() === "POST")
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "storage_unavailable",
            message: "Could not save. Please retry.",
          },
        }),
      });
    else await route.continue();
  });
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Could not save");
  await expect(page.getByLabel("Your thought")).toHaveValue(text);
  await page.reload();
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await expect(page.getByLabel("Your thought")).toHaveValue(text);
  await page.unroute("**/api/captures");
  // Simulate a lost response after commit: retry must reuse the same key.
  let first = true;
  await page.route("**/api/captures", async (route) => {
    if (route.request().method() === "POST" && first) {
      first = false;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Your text is still here",
  );
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Thought saved");
  await page
    .getByRole("button", { name: "Saved thoughts", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: new RegExp(`A synthetic ${info.project.name} thought`),
    })
    .first()
    .click();
  await expect(page.getByTestId("original-text")).toHaveText(text);
  const detailUrl = page.url();
  await page.screenshot({
    path: `tests/evidence/canonical-ui/regression-prior-phase1-${info.project.name}-detail.png`,
    fullPage: true,
  });
  const fresh = await browser.newContext(info.project.use);
  const returned = await fresh.newPage();
  await returned.goto(detailUrl);
  await expect(returned.getByTestId("original-text")).toHaveText(text);
  await returned.getByRole("button", { name: "Close", exact: true }).click();
  await returned.getByLabel("Ask Monolith").fill(text.split("\n")[0]);
  await returned.getByRole("button", { name: "Search your captures" }).click();
  await expect(returned.getByText("Basic text search")).toBeVisible();
  await expect(
    returned.getByRole("button", {
      name: new RegExp(`A synthetic ${info.project.name} thought`),
    }),
  ).toHaveCount(1);
  await returned.getByRole("button", { name: "Close", exact: true }).click();
  await returned.getByLabel("Ask Monolith").fill("");
  await returned.screenshot({
    path: `tests/evidence/canonical-ui/regression-prior-phase1-${info.project.name}-home.png`,
    fullPage: true,
  });
  expect(
    await returned.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  await fresh.close();
});

test("keyboard capture keeps an unsaved draft and works at a narrow viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const write = page.getByRole("button", { name: "Write", exact: true });
  await write.focus();
  await page.keyboard.press("Enter");
  const thought = page.getByLabel("Your thought");
  await expect(thought).toBeFocused();
  await thought.fill("An unsaved synthetic thought.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await write.click();
  await expect(thought).toHaveValue("An unsaved synthetic thought.");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "tests/evidence/canonical-ui/regression-prior-phase1-narrow-composer.png",
    fullPage: true,
  });
});

test("timestamps the first writing action rather than an idle page", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-07T08:00:00.000Z"));
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page.clock.setFixedTime(new Date("2026-11-07T14:00:00.000Z"));
  await page
    .getByLabel("Your thought")
    .fill("A synthetic thought written after an idle morning.");
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/captures") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  const saved = await (await response).json();
  expect(saved.capture.capturedAt).toBe("2026-11-07T14:00:00.000Z");
});

test("saving one tab preserves another tab draft and both can save independently", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page.getByLabel("Your thought").fill("Synthetic thought A.");
  const second = await context.newPage();
  await second.goto("/");
  await second.getByRole("button", { name: "Write", exact: true }).click();
  await second.getByLabel("Your thought").fill("Synthetic thought B.");
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Thought saved");
  await second.reload();
  await second.getByRole("button", { name: "Write", exact: true }).click();
  await expect(second.getByLabel("Your thought")).toHaveValue(
    "Synthetic thought B.",
  );
  await second
    .getByRole("button", { name: "Save thought", exact: true })
    .click();
  await expect(second.getByRole("status")).toContainText("Thought saved");
  await second.close();
});

test("can save when browser draft storage is denied", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage denied", "SecurityError");
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page
    .getByLabel("Your thought")
    .fill("A synthetic thought without browser storage.");
  await expect(page.getByRole("alert")).toContainText(
    "Browser draft storage is unavailable",
  );
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Thought saved");
});

test("allows explicit recovery from a conflicting submission without losing text", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page.getByLabel("Your thought").fill("A synthetic thought to recover.");
  await page.route("**/api/captures", async (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "idempotency_conflict",
          message: "A different thought was already saved from this draft.",
        },
      }),
    }),
  );
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("A different thought");
  await page
    .getByRole("button", { name: "Keep as a new thought", exact: true })
    .click();
  await expect(page.getByLabel("Your thought")).toHaveValue(
    "A synthetic thought to recover.",
  );
  await expect(page.getByLabel("Your thought")).toBeEditable();
  await page.unroute("**/api/captures");
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Thought saved");
});

test("recovers failed text when session storage alone is denied", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("Storage denied", "SecurityError");
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page
    .getByLabel("Your thought")
    .fill("Synthetic local recovery without tab storage.");
  await page.route("**/api/captures", (route) => route.abort("failed"));
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Your text is still here" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await expect(page.getByLabel("Your thought")).toHaveValue(
    "Synthetic local recovery without tab storage.",
  );
});

test("a failed read does not claim a save could not be confirmed", async ({
  page,
}) => {
  await page.route("**/api/session", (route) => route.abort("failed"));
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveText(
    "Could not reach the server. Please try again.",
  );
});

test("an expired Access session shows a sign-in message and keeps the draft", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  const text = "A synthetic draft that must survive session expiry.";
  await page.getByLabel("Your thought").fill(text);
  // The Access redirect is cross-origin and blocked by connect-src, so a followed request fails;
  // an unfollowed same-origin probe sees the redirect.
  await page.route("**/api/captures", (route) =>
    route.request().method() === "POST"
      ? route.abort("failed")
      : route.continue(),
  );
  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 302,
      headers: { location: "https://team.cloudflareaccess.invalid/login" },
    }),
  );
  await page.getByRole("button", { name: "Save thought", exact: true }).click();
  await expect(page.getByText(/Your session has ended/).first()).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toHaveAttribute("href", "/cdn-cgi/access/login");
  await expect(page.getByLabel("Your thought")).toHaveValue(text);
});

/** Close the way a user does; page.close returns before a prompt is answered, so wait for the close. */
async function closeWithPrompts(tab: Page) {
  const closed = tab.waitForEvent("close");
  await tab.close({ runBeforeUnload: true });
  await closed;
}
test("closing a tab whose draft was replaced in the shared recovery copy asks first", async ({
  context,
}) => {
  const open = async () => {
    const tab = await context.newPage();
    await tab.goto("/");
    await tab.getByRole("button", { name: "Write", exact: true }).click();
    return tab;
  };
  const tabA = await open();
  const tabB = await open();
  await tabA.getByLabel("Your thought").fill("Synthetic draft A.");
  await tabB.getByLabel("Your thought").fill("Synthetic draft B.");
  const dialogsA: string[] = [];
  tabA.on("dialog", async (dialog) => {
    dialogsA.push(dialog.type());
    await dialog.accept();
  });
  const dialogsB: string[] = [];
  tabB.on("dialog", async (dialog) => {
    dialogsB.push(dialog.type());
    await dialog.accept();
  });
  // Tab B overwrote the shared copy, so closing A would silently lose its text.
  await closeWithPrompts(tabA);
  expect(dialogsA).toEqual(["beforeunload"]);
  // Tab B's draft is the stored one, so it can close without a prompt.
  await closeWithPrompts(tabB);
  expect(dialogsB).toEqual([]);
});

test("closing a single tab whose draft is the stored one does not prompt", async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page.getByLabel("Your thought").fill("Synthetic single-tab draft.");
  await closeWithPrompts(page);
  expect(dialogs).toEqual([]);
});
