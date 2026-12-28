import { expect, test, type Page } from "@playwright/test";

const passage = {
  captureId: "00000000-0000-4000-8000-000000000001",
  noteVersion: 0,
  capturedAt: "2026-03-05T12:00:00.000Z",
  quote: "The kettle costs $40.",
  spanStart: 0,
  spanEnd: 21,
};
const reply = {
  mode: "fixture",
  answerSource: "notes",
  evidence: [],
  relationships: [],
  uncertainties: [],
  missingEvidence: false,
  directPassages: [passage],
};
const claim = (text: string, more: object) => ({
  text,
  citations: [],
  passages: [1],
  kind: "claim",
  supported: false,
  ...more,
});

/** Ask a question of a server with note answers on, with `response` as its reply. */
async function ask(page: Page, response: object) {
  await page.route("**/api/intelligence/status", async (route) => {
    const real = await route.fetch();
    await route.fulfill({
      response: real,
      json: { ...(await real.json()), mode: "fixture", noteAnswers: true },
    });
  });
  let sent: Record<string, unknown> = {};
  await page.route("**/api/recall", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: response });
  });
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("button", { name: "Remember" })
    .click();
  await page.getByLabel("Your memory question").fill("What does it cost?");
  await page.getByLabel("Your memory question").press("Enter");
  await expect(page.getByTestId("recall-answer")).toBeVisible();
  expect(sent.timeZone).toEqual(expect.any(String));
}

/** The answer is over the source notes, and nothing spills sideways, narrow or wide. */
async function answerAboveSources(page: Page) {
  for (const width of [320, 761, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const answer = (await page.getByTestId("recall-answer").boundingBox())!;
    const sources = (await page
      .locator(".remember-context-panel")
      .boundingBox())!;
    expect(answer.y + answer.height, `${width}`).toBeLessThanOrEqual(sources.y);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      `${width}`,
    ).toBe(true);
  }
}

test("unverified values are marked and warned about, above the sources", async ({
  page,
}) => {
  await ask(page, {
    ...reply,
    disposition: "answered",
    answer: "",
    parts: [
      // Lower-casing this opening changes its length, which must not move the mark.
      claim("İİİ Orrin charges $45.", {
        unverified: ["Orrin", "45"],
        warnings: ["outdated"],
      }),
    ],
  });
  await expect(page.getByRole("heading", { name: "Answer" })).toBeVisible();
  await expect(page.locator("mark.notes-unverified")).toHaveText([
    "Orrin",
    "45",
  ]);
  await expect(
    page.getByText("Not found in the cited note: Orrin, 45"),
  ).toBeVisible();
  await expect(page.getByText("You marked this outdated.")).toBeVisible();
  await answerAboveSources(page);
});

for (const [disposition, heading, said] of [
  ["unknown", "Not in your notes", "Your notes don't record this."],
  [
    "changed",
    "Your notes changed",
    "Your notes changed while this was being answered. Ask again.",
  ],
] as const)
  test(`${disposition}: says so under its own heading, above the nearest notes`, async ({
    page,
  }) => {
    await ask(page, {
      ...reply,
      disposition,
      answer: said,
      missingEvidence: true,
      parts: [{ text: said, citations: [], supported: false, kind: "unknown" }],
    });
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.getByTestId("recall-answer")).toContainText(said);
    await answerAboveSources(page);
  });
