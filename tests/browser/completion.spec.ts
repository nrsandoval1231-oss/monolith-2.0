import { expect, test, type Page } from "@playwright/test";
import { standard } from "./ports";

const headers = { Origin: standard.origin };
const created: string[] = [];

async function save(page: Page, originalText: string) {
  const response = await page.request.post("/api/captures", {
    headers,
    data: {
      originalText,
      capturedAt: "2026-03-03T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  const { capture } = await response.json();
  created.push(capture.id);
  return capture.id as string;
}
test.afterEach(async ({ page }) => {
  for (const id of created.splice(0))
    await page.request.delete(`/api/captures/${id}`, { headers });
});

test("a correction made for an earlier version is shown as unused and can be used again", async ({
  page,
}) => {
  const id = await save(page, "Synthetic inspection is Monday.");
  await page.request.post(`/api/captures/${id}/corrections`, {
    headers,
    data: {
      text: "It moved to Friday.",
      expectedVersion: 0,
      idempotencyKey: crypto.randomUUID(),
    },
  });
  await page.goto("/#capture/" + id);
  const panel = page.getByRole("region", { name: "Your memory, your control" });
  const unused = panel.getByText(
    "Made for an earlier version, not used in answers.",
  );
  await expect(panel.getByLabel("Your interpretation")).toHaveValue(
    "It moved to Friday.",
  );
  await expect(unused).toHaveCount(0);
  // An edit in the same open note is noticed without reopening it.
  await page
    .getByRole("dialog")
    .getByLabel("Note text")
    .fill("Synthetic inspection is Monday. Bring the ladder.");
  await expect(unused).toBeVisible();
  const use = panel.getByRole("button", { name: "Use for this version" });
  expect((await use.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await use.click();
  await expect(unused).toHaveCount(0);
  await expect(use).toHaveCount(0);
  const history = await (
    await page.request.get(`/api/captures/${id}/corrections`)
  ).json();
  expect(
    history.corrections.map((c: { noteVersion: number }) => c.noteVersion),
  ).toEqual([1, 0]);
});

test("a keyword result opens at the matching passage and returns to its place", async ({
  page,
}) => {
  const token = "zq" + crypto.randomUUID().slice(0, 8);
  await save(
    page,
    `Synthetic heading ${token}\n` +
      "Filler line.\n".repeat(60) +
      `The ${token} utility was badly delayed today.`,
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: /^(Main|Mobile) navigation$/ })
    .getByRole("button", { name: "Remember", exact: true })
    .click();
  await page
    .getByLabel("Your memory question")
    .fill(`delayed utility ${token}`);
  await page.getByRole("button", { name: "Search text" }).click();
  const result = page
    .getByRole("region", { name: "Search results" })
    .getByRole("button", { name: new RegExp(token) });
  await result.click();
  const cited = page.getByRole("region", { name: "Cited passage" });
  await expect(cited.locator("mark")).toHaveText(
    `${token} utility was badly delayed`,
  );
  await expect(cited).toBeFocused();
  await expect(cited.locator("mark")).toBeInViewport();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(result).toBeFocused();
});

test("citations show the revision's save date and corrections are labelled", async ({
  page,
}) => {
  await page.route("**/api/intelligence/status", (route) =>
    route.fulfill({
      json: {
        mode: "remote",
        processingEnabled: true,
        semanticRecall: true,
        queue: null,
        processingVersion: "synthetic",
      },
    }),
  );
  const passage = {
    captureId: crypto.randomUUID(),
    noteVersion: 1,
    capturedAt: "2026-03-03T12:00:00.000Z",
    savedAt: "2026-04-09T12:00:00.000Z",
    quote: "Synthetic passage.",
    spanStart: 0,
    spanEnd: 18,
  };
  await page.route("**/api/recall", (route) =>
    route.fulfill({
      json: {
        mode: "remote",
        answerSource: "notes",
        disposition: "answered",
        answer: "A claim.",
        parts: [{ kind: "claim", text: "A claim.", passages: [1] }],
        evidence: [],
        directPassages: [{ ...passage, hasOwnerCorrection: true }],
        relationships: [],
        uncertainties: [],
        missingEvidence: false,
      },
    }),
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: /^(Main|Mobile) navigation$/ })
    .getByRole("button", { name: "Remember", exact: true })
    .click();
  await page.getByLabel("Your memory question").fill("Anything?");
  await page.getByRole("button", { name: "Submit memory question" }).click();
  await expect(
    page.getByRole("button", {
      name: "Open cited passage 1, note saved Apr 9, 2026, captured Mar 3, 2026",
    }),
  ).toBeVisible();
  const sources = page.locator(".remember-context-panel");
  if (!(await sources.getAttribute("open").then((v) => v !== null)))
    await sources.locator("summary").first().click();
  await expect(
    page.getByRole("list", { name: "Cited note passages" }),
  ).toContainText("You corrected this note");
});

test("a draft of a note deleted elsewhere hides its text and offers removal", async ({
  page,
}) => {
  const id = await save(page, "Synthetic note to delete elsewhere.");
  const owner = (await (await page.request.get("/api/session")).json()).id;
  const slot = crypto.randomUUID();
  await page.goto("/");
  await page.request.delete(`/api/captures/${id}`, { headers });
  const unsaved = "Unsaved synthetic words " + slot;
  await page.evaluate(
    ({ owner, slot, id, unsaved }) =>
      localStorage.setItem(
        `monolith:v2:draft:${encodeURIComponent(owner)}:${slot}`,
        JSON.stringify({
          slot,
          text: unsaved,
          saved: "Synthetic note to delete elsewhere.",
          capturedAt: "",
          noteId: id,
          version: 0,
          requiresCopy: false,
        }),
      ),
    { owner, slot, id, unsaved },
  );
  await page.reload();
  const region = page.getByRole("region", { name: "Recover drafts" });
  const item = region.getByRole("listitem").filter({
    hasText: "This draft belongs to a deleted note.",
  });
  await expect(item).toBeVisible();
  await expect(region).not.toContainText(unsaved);
  await item.getByRole("button", { name: "Show draft text" }).click();
  await expect(item).toContainText(unsaved);
  await item.getByRole("button", { name: "Remove draft" }).click();
  await item.getByRole("button", { name: "Discard permanently" }).click();
  await expect(region).toHaveCount(0);
});
