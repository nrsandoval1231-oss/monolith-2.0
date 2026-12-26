import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { standard } from "./ports";
import type { CreateCapture } from "@monolith/contracts";

const editor = (page: Page) => page.getByRole("textbox", { name: "Note text" });
const status = (page: Page) =>
  page.getByRole("region", { name: "Note editor" }).getByRole("status");
const recover = (page: Page, title: string) =>
  page
    .getByRole("region", { name: "Recover drafts" })
    .getByRole("button", { name: title, exact: true });
const disableLocks = () =>
  Object.defineProperty(navigator, "locks", { value: undefined });

async function openEditor(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto("/");
  await expect(editor(page)).toBeVisible();
  return page;
}

async function writesDuringOutage(context: BrowserContext) {
  let offline = true;
  const creates: CreateCapture[] = [];
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "POST" || !path.startsWith("/api/captures"))
      return route.fallback();
    if (path === "/api/captures") creates.push(request.postDataJSON());
    if (offline) return route.abort("internetdisconnected");
    return route.continue();
  });
  return {
    creates,
    reconnect: () => {
      offline = false;
    },
  };
}

test("without Web Locks concurrent recovery preserves three offline edits and creates one note", async ({
  context,
}) => {
  await context.addInitScript(disableLocks);
  const network = await writesDuringOutage(context);
  const [a, b, c] = await Promise.all(
    Array.from({ length: 3 }, () => openEditor(context)),
  );
  const token = "Shared recovery " + crypto.randomUUID();
  const branches = ["A", "B", "C"].map((label) => `${token} ${label}`);
  await editor(a).fill(token);
  await expect(status(a)).toContainText("Save needs retry");
  const pending = network.creates[0];

  await Promise.all([
    recover(b, token).first().click(),
    recover(c, token).first().click(),
  ]);
  await Promise.all([
    expect(editor(b)).toHaveValue(token),
    expect(editor(c)).toHaveValue(token),
  ]);
  for (const [index, tab] of [a, b, c].entries()) {
    await editor(tab).fill(branches[index]);
    await expect(status(tab)).toContainText("Save needs retry");
  }
  expect(network.creates.length).toBeGreaterThanOrEqual(3);
  expect(
    network.creates.every(
      (operation) => JSON.stringify(operation) === JSON.stringify(pending),
    ),
  ).toBe(true);

  await Promise.all([a.close(), b.close(), c.close()]);
  const returned = await openEditor(context);
  await returned.reload();
  for (const branch of branches)
    await expect(recover(returned, branch)).toBeVisible();

  network.reconnect();
  await recover(returned, branches[0]).click();
  await expect(status(returned)).toHaveText("Saved");
  const result = await (
    await returned.request.get("/api/captures?q=" + encodeURIComponent(token))
  ).json();
  expect(result.captures).toHaveLength(1);
  const [note] = result.captures as {
    id: string;
    originalText: string;
    currentText: string;
  }[];
  expect(note).toMatchObject({ originalText: token, currentText: branches[0] });

  await recover(returned, branches[1]).click();
  await expect(status(returned)).toContainText("changed elsewhere");
  await expect(editor(returned)).toHaveValue(branches[1]);
  await returned
    .getByRole("button", { name: "Review saved version", exact: true })
    .click();
  await expect(returned.locator(".note-conflict pre")).toHaveText(branches[0]);
  await returned
    .getByRole("button", {
      name: "Save my text as a new revision",
      exact: true,
    })
    .click();
  await expect(status(returned)).toHaveText("Saved");
  const revised = await (
    await returned.request.get("/api/captures?q=" + encodeURIComponent(token))
  ).json();
  expect(revised.captures).toMatchObject([
    { id: note.id, currentText: branches[1] },
  ]);
  expect(
    network.creates.every(
      (operation) => JSON.stringify(operation) === JSON.stringify(pending),
    ),
  ).toBe(true);

  const unsaved = await openEditor(context);
  const waitForCreate = unsaved.waitForRequest(
    (request) =>
      request.method() === "POST" && request.url().endsWith("/api/captures"),
  );
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  await unsaved.route("**/api/captures", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await blocked;
    await route.continue();
  });
  await recover(unsaved, branches[2]).click();
  await waitForCreate;
  // Delete while the third recovery branch still only knows the submission key.
  await returned.goto("/#capture/" + note.id);
  await returned
    .getByRole("button", { name: "Delete thought", exact: true })
    .click();
  await returned
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  release();
  await expect(editor(unsaved)).toHaveValue("");
  await expect(
    unsaved.getByRole("region", { name: "Recover drafts" }),
  ).toHaveCount(0);
  const replay = await unsaved.request.post("/api/captures", {
    headers: { Origin: standard.origin },
    data: pending,
  });
  expect(replay.status()).toBe(410);
});

test("with Web Locks only one tab can recover a released draft", async ({
  context,
}) => {
  const network = await writesDuringOutage(context);
  const [a, b, c] = await Promise.all(
    Array.from({ length: 3 }, () => openEditor(context)),
  );
  expect(await a.evaluate(() => !!navigator.locks)).toBe(true);
  const original = "Exclusive recovery " + crypto.randomUUID();
  await editor(a).fill(original);
  await expect(status(a)).toContainText("Save needs retry");
  await Promise.all([
    recover(b, original).click(),
    recover(c, original).click(),
  ]);
  await Promise.all(
    [b, c].map((page) =>
      expect(status(page)).toHaveText("This draft is open in another tab."),
    ),
  );
  const held = () =>
    b.evaluate(async () =>
      ((await navigator.locks.query()).held ?? []).map((lock) => lock.name),
    );
  const before = (await held()).length;
  await a.close();
  // The browser releases a closed tab's lock a moment later; until then the draft is still in use.
  await expect.poll(async () => (await held()).length).toBeLessThan(before);
  await Promise.all([
    recover(b, original).click(),
    recover(c, original).click(),
  ]);
  await expect
    .poll(async () =>
      (
        await Promise.all([b, c].map((page) => editor(page).inputValue()))
      ).sort(),
    )
    .toEqual(["", original]);

  const winner = (await editor(b).inputValue()) === original ? b : c;
  const updated = original + " after transfer";
  await editor(winner).fill(updated);
  await expect(status(winner)).toContainText("Save needs retry");
  await Promise.all([b.close(), c.close()]);
  network.reconnect();
  const returned = await openEditor(context);
  await returned.reload();
  await expect
    .poll(() =>
      returned.evaluate(
        async (count) =>
          ((await navigator.locks.query()).held ?? []).length <= count,
        1,
      ),
    )
    .toBe(true);
  await recover(returned, updated).click();
  await expect(status(returned)).toHaveText("Saved");
  const result = await (
    await returned.request.get(
      "/api/captures?q=" + encodeURIComponent(original),
    )
  ).json();
  expect(result.captures).toMatchObject([
    { originalText: original, currentText: updated },
  ]);
  expect(
    network.creates.every(
      (operation) =>
        JSON.stringify(operation) === JSON.stringify(network.creates[0]),
    ),
  ).toBe(true);
});

test("a lock-enabled tab copies an unsent lockless draft without duplicating its creation", async ({
  context,
}) => {
  const a = await context.newPage();
  await a.addInitScript(disableLocks);
  const b = await openEditor(context);
  await a.goto("/");
  await expect(editor(a)).toBeVisible();
  expect(await b.evaluate(() => !!navigator.locks)).toBe(true);
  for (const tab of [a, b]) {
    await tab.clock.install();
    await tab.clock.pauseAt(new Date(Date.now() + 1_000));
  }

  const network = await writesDuringOutage(context);
  let releaseSecond!: () => void;
  const secondWrite = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  await b.route("**/api/captures", async (route) => {
    if (route.request().method() === "POST") await secondWrite;
    await route.fallback();
  });
  const original = "Unsent shared recovery " + crypto.randomUUID();
  await editor(a).fill(original);
  await recover(b, original).click();
  await expect(editor(b)).toHaveValue(original);
  const first = original + " from A";
  const second = original + " from B";
  await editor(a).fill(first);
  await editor(b).fill(second);
  expect(network.creates).toHaveLength(0);

  // Both edits must already exist locally before either creation is attempted.
  const stored = await a.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith("monolith:v2:draft:"))
      .map(([, value]) => JSON.parse(value).text as string),
  );
  expect(stored).toContain(first);
  expect(stored).toContain(second);

  network.reconnect();
  await a.clock.resume();
  await expect(status(a)).toHaveText("Saved");
  releaseSecond();
  await b.clock.resume();
  await expect(status(b)).toContainText("changed elsewhere");
  await expect(editor(b)).toHaveValue(second);
  expect(network.creates).toHaveLength(2);
  expect(network.creates.map((request) => request.originalText)).toEqual([
    first,
    second,
  ]);
  expect(network.creates[1].idempotencyKey).toBe(
    network.creates[0].idempotencyKey,
  );
  const result = await (
    await b.request.get("/api/captures?q=" + encodeURIComponent(original))
  ).json();
  expect(result.captures).toMatchObject([
    { originalText: first, currentText: first },
  ]);
});
