import { expect, test, type Page } from "@playwright/test";
import { standard } from "./ports";

const editor = (page: Page) => page.getByRole("textbox", { name: "Note text" });
const status = (page: Page) =>
  page.getByRole("region", { name: "Note editor" }).getByRole("status");
const recover = (page: Page, title: string) =>
  page
    .getByRole("region", { name: "Recover drafts" })
    .getByRole("button", { name: title, exact: true });
const origin = { Origin: standard.origin };
const error = (code: string) => ({ error: { code, message: code } });

async function create(page: Page, text: string) {
  const response = await page.request.post("/api/captures", {
    headers: origin,
    data: {
      originalText: text,
      capturedAt: new Date().toISOString(),
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).capture as {
    id: string;
    originalText: string;
  };
}

async function seedDrafts(
  page: Page,
  notes: Awaited<ReturnType<typeof create>>[],
) {
  const { id: owner } = await (await page.request.get("/api/session")).json();
  await page.addInitScript(
    ({ owner, notes }) => {
      for (const note of notes) {
        const slot = crypto.randomUUID();
        localStorage.setItem(
          `monolith:v2:draft:${encodeURIComponent(owner)}:${slot}`,
          JSON.stringify({
            slot,
            text: "Draft " + note.originalText,
            saved: note.originalText,
            capturedAt: "",
            noteId: note.id,
            version: 0,
          }),
        );
      }
    },
    { owner, notes },
  );
}

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

for (const httpStatus of [404, 410]) {
  test(`unconfirmed HTTP ${httpStatus} preserves a frozen save and newer typing`, async ({
    page,
  }) => {
    const pending = gate();
    const release = gate();
    const requests: unknown[] = [];
    await page.route("**/api/captures", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      requests.push(route.request().postDataJSON());
      if (requests.length > 1) return route.continue();
      pending.open();
      await release.wait;
      await route.fulfill({
        status: httpStatus,
        contentType: "text/html",
        body: "<p>Route unavailable</p>",
      });
    });
    await page.goto("/");
    const text = "Synthetic uncertain response " + crypto.randomUUID();
    await editor(page).fill(text);
    await pending.wait;
    await editor(page).fill(text + "\nNewer typing");
    release.open();
    await expect(status(page)).toContainText("Save needs retry");
    await expect(editor(page)).toHaveValue(text + "\nNewer typing");
    await page.getByRole("button", { name: "Retry save", exact: true }).click();
    await expect(status(page)).toHaveText("Saved");
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
  });
}

test("a detached save with a generic 404 leaves its draft recoverable", async ({
  page,
}) => {
  const pending = gate();
  const release = gate();
  await page.route("**/api/captures", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    pending.open();
    await release.wait;
    await route.fulfill({ status: 404, json: error("not_found") });
  });
  await page.goto("/");
  const text = "Synthetic detached save " + crypto.randomUUID();
  await editor(page).fill(text);
  await pending.wait;
  await editor(page).fill(text + "\nDetached newer text");
  await page.getByRole("button", { name: "New note", exact: true }).click();
  release.open();
  await expect(recover(page, text)).toBeVisible();
  await page.unroute("**/api/captures");
  await recover(page, text).click();
  await expect(editor(page)).toHaveValue(text + "\nDetached newer text");
  await expect(status(page)).toHaveText("Saved");
});

test("a server tombstone clears an edit even when the browser missed the deletion event", async ({
  page,
}) => {
  const note = await create(
    page,
    "Synthetic deleted note " + crypto.randomUUID(),
  );
  await page.goto("/#capture/" + note.id);
  await expect(editor(page)).toHaveValue(note.originalText);
  expect(
    (
      await page.request.delete("/api/captures/" + note.id, { headers: origin })
    ).ok(),
  ).toBe(true);
  const deletion = page.waitForResponse(
    (response) =>
      response.url().endsWith("/revisions") && response.status() === 410,
  );
  await editor(page).fill("Unsaved edit for the deleted note");
  expect(await (await deletion).json()).toEqual(
    expect.objectContaining({
      error: expect.objectContaining({ code: "capture_deleted" }),
    }),
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Recover drafts" }),
  ).toHaveCount(0);
});

test("a delayed conflict review cannot resolve a different active note", async ({
  page,
}) => {
  const first = await create(page, "Synthetic conflict A");
  const second = await create(page, "Synthetic conflict B");
  await seedDrafts(page, [first, second]);
  await page.route("**/revisions", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: error("note_conflict") })
      : route.fallback(),
  );
  await page.goto("/");
  await recover(page, "Draft " + first.originalText).click();
  await expect(status(page)).toContainText("changed elsewhere");
  const started = gate();
  const release = gate();
  const delivered = page.waitForResponse("**/api/captures/" + first.id);
  await page.route("**/api/captures/" + first.id, async (route) => {
    started.open();
    await release.wait;
    await route.fulfill({
      json: {
        capture: {
          ...first,
          noteVersion: 19,
          currentText: "Stale conflict preview for A",
        },
      },
    });
  });
  const review = page.getByRole("button", {
    name: "Review saved version",
    exact: true,
  });
  await review.click();
  await started.wait;
  await page.getByRole("button", { name: "New note", exact: true }).click();
  await recover(page, "Draft " + second.originalText).click();
  await expect(status(page)).toContainText("changed elsewhere");
  release.open();
  await (await delivered).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  // A second review settles after the delayed response. Its actions must use B's version.
  await expect(
    page.getByText("Stale conflict preview for A", { exact: true }),
  ).not.toBeVisible();
  await review.click();
  await expect(
    page
      .locator(".note-conflict")
      .getByText(second.originalText, { exact: true }),
  ).toBeVisible();
  const write = page.waitForRequest(
    (request) =>
      request.url().endsWith(second.id + "/revisions") &&
      request.method() === "POST",
  );
  await page
    .getByRole("button", { name: "Save my text as a new revision" })
    .click();
  expect((await write).postDataJSON()).toMatchObject({
    expectedVersion: 0,
    text: "Draft " + second.originalText,
  });
});

test("delayed recovery preserves newer typing if storage stops accepting writes", async ({
  page,
}) => {
  const note = await create(page, "Synthetic recovery target");
  await seedDrafts(page, [note]);
  const started = gate();
  const release = gate();
  await page.route("**/api/captures/" + note.id, async (route) => {
    started.open();
    await release.wait;
    await route.continue();
  });
  await page.route("**/api/captures", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 503, json: error("storage_unavailable") })
      : route.fallback(),
  );
  await page.goto("/");
  await recover(page, "Draft " + note.originalText).click();
  await started.wait;
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("monolith:v2:draft:"))
        throw new DOMException("Full", "QuotaExceededError");
      set.call(this, key, value);
    };
  });
  await editor(page).fill("Newer, unprotected typing");
  await expect(page.getByRole("alert")).toContainText(
    "Draft recovery is unavailable",
  );
  release.open();
  await expect(status(page)).toContainText("Save needs retry");
  await expect(editor(page)).toHaveValue("Newer, unprotected typing");
  await expect(recover(page, "Draft " + note.originalText)).toBeVisible();
});

test("an unconfirmed 404 during recovery leaves a note edit available", async ({
  page,
}) => {
  const note = await create(page, "Synthetic missing recovery route");
  await seedDrafts(page, [note]);
  await page.route("**/api/captures/" + note.id, (route) =>
    route.fulfill({ status: 404, json: error("not_found") }),
  );
  await page.goto("/");
  await recover(page, "Draft " + note.originalText).click();
  await expect(editor(page)).toHaveValue("Draft " + note.originalText);
  await expect(status(page)).toHaveText("Saved");
});

test("exhausting automatic save retries keeps the same operation available for manual retry", async ({
  page,
}) => {
  await page.clock.install();
  const requests: unknown[] = [];
  await page.route("**/api/captures", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    requests.push(route.request().postDataJSON());
    return requests.length <= 4
      ? route.fulfill({ status: 503, json: error("storage_unavailable") })
      : route.continue();
  });
  await page.goto("/");
  const text = "Synthetic exhausted save " + crypto.randomUUID();
  await editor(page).fill(text);
  for (const [index, delay] of [750, 5000, 10000, 20000].entries()) {
    await page.clock.runFor(delay + 100);
    await expect.poll(() => requests.length).toBe(index + 1);
    await expect(status(page)).toContainText("Save needs retry");
  }
  await page.clock.runFor(60000);
  expect(requests).toHaveLength(4);
  await expect(editor(page)).toHaveValue(text);
  await page.getByRole("button", { name: "Retry save", exact: true }).click();
  await expect(status(page)).toHaveText("Saved");
  expect(requests).toHaveLength(5);
  expect(
    requests.every(
      (request) => JSON.stringify(request) === JSON.stringify(requests[0]),
    ),
  ).toBe(true);
});

// Typing can beat the new slot's Web Lock. Granting it late, or never before the
// reload, must not leave a saved draft on offer.
for (const [name, delay] of [
  ["is granted late", 300],
  ["is not granted before the reload", 60_000],
] as const) {
  test(`a draft typed before its lock ${name} is offered once and not after saving`, async ({
    page,
  }) => {
    await page.route("**/api/captures", (route) =>
      route.request().method() === "POST"
        ? route.abort("internetdisconnected")
        : route.fallback(),
    );
    await page.goto("/");
    await editor(page).fill("Earlier note " + crypto.randomUUID());
    await page.evaluate((delay) => {
      const request = navigator.locks.request.bind(navigator.locks);
      navigator.locks.request = ((...args: Parameters<typeof request>) =>
        new Promise((done) => setTimeout(done, delay)).then(() =>
          request(...args),
        )) as typeof request;
    }, delay);
    await page.getByRole("button", { name: /^New note/ }).click();
    const text = "Typed at once " + crypto.randomUUID();
    await editor(page).fill(text);
    if (delay < 1_000)
      await expect
        .poll(() =>
          page.evaluate(
            (text) =>
              Object.values(localStorage)
                .map((value) => JSON.parse(value))
                .find((draft) => draft.text === text)?.requiresCopy,
            text,
          ),
        )
        .toBe(false);
    await page.unroute("**/api/captures");
    await page.route("**/api/captures", (route) =>
      route.request().method() === "POST"
        ? route.abort("internetdisconnected")
        : route.fallback(),
    );
    await page.reload();
    await recover(page, text).click();
    await expect(editor(page)).toHaveValue(text);
    await page.unroute("**/api/captures");
    await editor(page).fill(text + " and finished");
    await expect(status(page)).toHaveText("Saved");
    await expect(recover(page, text)).toHaveCount(0);
    await page.reload();
    await expect(editor(page)).toBeVisible();
    await expect(recover(page, text)).toHaveCount(0);
  });
}

/** A draft left by a closed page, as another tab would find it. */
async function leftBehind(page: Page) {
  const block = (route: Parameters<Parameters<Page["route"]>[1]>[0]) =>
    route.request().method() === "POST"
      ? route.abort("internetdisconnected")
      : route.fallback();
  await page.route("**/api/captures", block);
  await page.goto("/");
  await editor(page).fill("Earlier note " + crypto.randomUUID());
  // Stored as unowned, so recovering it copies it.
  await page.evaluate(() => {
    navigator.locks.request = (() => new Promise(() => {})) as never;
  });
  await page.getByRole("button", { name: /^New note/ }).click();
  const text = "Left behind " + crypto.randomUUID();
  await editor(page).fill(text);
  await page.reload();
  return { text, block };
}
const stored = (page: Page, text: string) =>
  page.evaluate(
    (text) =>
      Object.values(localStorage).filter((value) => {
        try {
          return JSON.parse(value).text === text;
        } catch {
          return false;
        }
      }).length,
    text,
  );

test("a recovered draft replaced by other words is not thrown away", async ({
  page,
}) => {
  const { text, block } = await leftBehind(page);
  await recover(page, text).click();
  await expect(editor(page)).toHaveValue(text);
  await editor(page).fill("x");
  await page.unroute("**/api/captures", block);
  await editor(page).fill("y " + crypto.randomUUID());
  await expect(status(page)).toHaveText("Saved");
  await expect(recover(page, text)).toHaveCount(1);
  expect(await stored(page, text)).toBe(1);
});

test("a recovered draft is kept while newer words cannot be written locally", async ({
  page,
}) => {
  const { text, block } = await leftBehind(page);
  const sent = gate();
  const release = gate();
  await page.unroute("**/api/captures", block);
  await page.route("**/api/captures", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent.open();
    await release.wait;
    await route.continue();
  });
  await page.route("**/api/captures/*/revisions", (route) =>
    route.abort("internetdisconnected"),
  );
  // The entry it was copied from, not the copy.
  const original = await page.evaluate(
    (text) =>
      Object.keys(localStorage).find((key) =>
        localStorage.getItem(key)!.includes(text),
      )!,
    text,
  );
  await recover(page, text).click();
  await sent.wait;
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("full");
    };
  });
  await editor(page).fill(text + " and newer");
  release.open();
  await expect(status(page)).toHaveText(
    "Save needs retry. Your changes are still here.",
  );
  // Retiring would run after the save that just returned.
  await page.waitForTimeout(500);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), original),
  ).toContain(text);
});
