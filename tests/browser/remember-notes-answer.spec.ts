import { expect, test, type Page } from "@playwright/test";
import { standard } from "./ports";

const headers = { Origin: standard.origin };

type Note = { id: string; originalText: string };

async function create(page: Page, text: string): Promise<Note> {
  const response = await page.request.post("/api/captures", {
    headers,
    data: {
      originalText: text,
      capturedAt: "2025-03-04T12:00:00.000Z",
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).capture as Note;
}

function passage(note: Note, quote: string, capturedAt: string) {
  const start = [
    ...note.originalText.slice(0, note.originalText.indexOf(quote)),
  ].length;
  return {
    captureId: note.id,
    noteVersion: 0,
    capturedAt,
    quote,
    spanStart: start,
    spanEnd: start + [...quote].length,
    savedAt: capturedAt,
  };
}

function notesAnswer(extra: Record<string, unknown>) {
  return {
    mode: "remote",
    answerSource: "notes",
    disposition: "answered",
    answer: "",
    parts: [],
    evidence: [],
    directPassages: [],
    relationships: [],
    uncertainties: [],
    missingEvidence: false,
    ...extra,
  };
}

async function open(page: Page) {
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
  await page.goto("/");
  await page
    .getByRole("button", { name: "Remember", exact: true })
    .filter({ visible: true })
    .click();
}

async function twoNotes(page: Page) {
  const gate = await create(
    page,
    "Synthetic 🌿 orchard log. The north gate code is 4417. Bring the ladder.",
  );
  const feed = await create(
    page,
    "Synthetic barn log. Feed arrives on Fridays.",
  );
  return [
    passage(gate, "The north gate code is 4417.", "2025-03-04T12:00:00.000Z"),
    passage(feed, "Feed arrives on Fridays.", "2025-01-09T12:00:00.000Z"),
  ];
}

const answerOf = (page: Page) => page.getByTestId("recall-answer");
const question = (page: Page) =>
  page.getByRole("textbox", { name: "Your memory question" });
const followUp = (page: Page) =>
  page.getByRole("textbox", { name: "Your follow-up question" });
const context = (page: Page) =>
  page.getByRole("checkbox", { name: /Include the previous question/ });

async function ask(page: Page, text: string) {
  await question(page).fill(text);
  await question(page).press("Enter");
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile")
    await page.setViewportSize({ width: 375, height: 812 });
});

test("claims cite their passages and returning restores the answer", async ({
  page,
}, testInfo) => {
  const passages = await twoNotes(page);
  await page.route("**/api/recall", (route) =>
    route.fulfill({
      json: notesAnswer({
        parts: [
          {
            kind: "claim",
            text: "The north gate code is 4417.",
            citations: [],
            supported: true,
            passages: [1],
          },
          {
            kind: "claim",
            text: "Feed is delivered on Fridays, after the gate is opened.",
            citations: [],
            supported: true,
            passages: [2, 1],
          },
        ],
        directPassages: passages,
        uncertainties: ["The notes do not say whether the code has changed."],
      }),
    }),
  );
  await open(page);
  await ask(page, "What is the gate code?");

  await expect(
    page.getByRole("heading", { name: "Answer", exact: true }),
  ).toBeVisible();
  await expect(answerOf(page).locator("p")).toHaveCount(2);
  await expect(page.getByText("SOURCE-GROUNDED RECALL")).toHaveCount(0);
  await expect(
    page.getByText("The notes do not say whether the code has changed."),
  ).toBeVisible();
  const sources = page.getByRole("list", { name: "Cited note passages" });
  await expect(sources.getByRole("listitem")).toHaveCount(2);
  await expect(sources.getByRole("listitem").nth(1)).toContainText(
    "2 · Jan 9, 2025",
  );
  await expect(page.getByText("Matching passage")).toHaveCount(0);
  await noOverflow(page);
  await page.screenshot({
    path: `test-results/notes-answer/answered-${testInfo.project.name}.png`,
    fullPage: true,
  });

  const citation = answerOf(page).getByRole("button", {
    name: "Open cited passage 2, note saved Jan 9, 2025",
  });
  if (testInfo.project.name === "mobile") {
    // 20px above and below the number still lands on its own button.
    for (const offset of [-20, 20]) {
      const hit = await citation.evaluate((button, dy) => {
        const box = button.getBoundingClientRect();
        return (
          document.elementFromPoint(
            box.x + box.width / 2,
            box.y + box.height / 2 + dy,
          ) === button
        );
      }, offset);
      expect(hit).toBe(true);
    }
  }
  await citation.focus();
  await page.keyboard.press("Enter");
  const cited = page.getByRole("region", { name: "Cited passage" });
  await expect(cited.locator("mark")).toHaveText("Feed arrives on Fridays.");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(answerOf(page)).toContainText("The north gate code is 4417.");
  await expect(question(page)).toHaveValue("What is the gate code?");
  await expect(citation).toBeFocused();

  await page.getByRole("tab", { name: "Sources (2)" }).focus();
  await page.keyboard.press("ArrowRight");
  const timeline = page.getByRole("tabpanel");
  await expect(timeline.getByRole("button").first()).toContainText(
    "Feed arrives on Fridays.",
  );
  await timeline.getByRole("button").nth(1).press("Enter");
  await expect(cited.locator("mark")).toHaveText(
    "The north gate code is 4417.",
  );
});

test("a cited correction is labelled, opened and highlighted", async ({
  page,
}) => {
  const [gate] = await twoNotes(page);
  const text = "Synthetic 🌿 fix. The code is now 9001. Tell the vet.";
  const quote = "The code is now 9001.";
  const response = await page.request.post(
    `/api/captures/${gate!.captureId}/corrections`,
    {
      headers,
      data: { text, expectedVersion: 0, idempotencyKey: crypto.randomUUID() },
    },
  );
  expect(response.ok()).toBe(true);
  const { correction } = await response.json();
  const start = [...text.slice(0, text.indexOf(quote))].length;
  await page.route("**/api/recall", (route) =>
    route.fulfill({
      json: notesAnswer({
        parts: [{ kind: "claim", text: "The code is 9001.", passages: [1] }],
        directPassages: [
          {
            ...gate,
            quote,
            spanStart: start,
            spanEnd: start + [...quote].length,
            correctionId: correction.id,
          },
        ],
      }),
    }),
  );
  await open(page);
  await ask(page, "Gate code?");
  await expect(
    page.getByRole("list", { name: "Cited note passages" }),
  ).toContainText("Your correction");
  await answerOf(page)
    .getByRole("button", { name: /Open cited passage 1/ })
    .click();
  const cited = page.getByRole("region", { name: "Cited passage" });
  await expect(cited.getByRole("heading")).toHaveText("Your correction");
  await expect(cited.locator("mark")).toHaveText(quote);
  await expect(cited).toBeFocused();
});

test("neighbouring citations sit close with separate 44px targets", async ({
  page,
}, testInfo) => {
  const passages = await twoNotes(page);
  await page.route("**/api/recall", (route) =>
    route.fulfill({
      json: notesAnswer({
        parts: [{ kind: "claim", text: "Both notes.", passages: [1, 2] }],
        directPassages: passages,
      }),
    }),
  );
  await open(page);
  await ask(page, "Both?");
  const buttons = answerOf(page).getByRole("button");
  await expect(buttons).toHaveCount(2);
  const [first, second] = [
    (await buttons.nth(0).boundingBox())!,
    (await buttons.nth(1).boundingBox())!,
  ];
  expect(second.x - (first.x + first.width)).toBeLessThanOrEqual(1);
  // Each target is 44px square, reaching away from its neighbour.
  for (const [index, from, to] of [
    [0, first.x + first.width - 43, first.x + first.width - 1],
    [1, second.x + 1, second.x + 43],
  ] as const) {
    const y = (index ? second : first).y + first.height / 2;
    for (const x of [from, to])
      for (const dy of [-20, 20])
        expect(
          await buttons
            .nth(index)
            .evaluate(
              (button, at) =>
                button.contains(document.elementFromPoint(at.x, at.y)),
              { x, y: y + dy },
            ),
        ).toBe(true);
  }
  await noOverflow(page);
  await page.screenshot({
    path: `test-results/notes-answer/neighbours-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

for (const [disposition, heading, text] of [
  ["partial", "Part of the answer", "The gate code is 4417."],
  ["unknown", "Not in your notes", "Your notes do not mention a boat."],
  ["clarify", "Which one did you mean?", "There are two gates in your notes."],
  ["conflict", "Your notes disagree", "One note says 4417, another 1200."],
] as const) {
  test(`${disposition} answers say so in the heading`, async ({
    page,
  }, testInfo) => {
    const passages = await twoNotes(page);
    const unknown = disposition === "unknown";
    await page.route("**/api/recall", (route) =>
      route.fulfill({
        json: notesAnswer({
          disposition,
          parts: [
            unknown
              ? { kind: "unknown", text, citations: [], supported: false }
              : { kind: "claim", text, passages: [1] },
          ],
          directPassages: unknown ? [] : passages,
          missingEvidence: disposition !== "conflict",
          uncertainties:
            disposition === "partial"
              ? ["Nothing says when the code was set."]
              : [],
        }),
      }),
    );
    await open(page);
    await ask(page, "A synthetic question?");
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(answerOf(page)).toContainText(text);
    await expect(answerOf(page).getByRole("button")).toHaveCount(
      unknown ? 0 : 1,
    );
    await noOverflow(page);
    await page.screenshot({
      path: `test-results/notes-answer/${disposition}-${testInfo.project.name}.png`,
      fullPage: true,
    });
  });
}

test("follow-ups keep the subject by default and the owner can turn that off", async ({
  page,
}) => {
  const passages = await twoNotes(page);
  const sent: { question: string; context?: string }[] = [];
  await page.route("**/api/recall", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      json: notesAnswer({
        parts: [{ kind: "claim", text: "Synthetic claim.", passages: [1] }],
        directPassages: passages,
      }),
    });
  });
  await open(page);
  const follow = async (text: string, count: number) => {
    await followUp(page).fill(text);
    await followUp(page).press("Enter");
    await expect.poll(() => sent.length).toBe(count);
    await expect(followUp(page)).toHaveValue("");
  };
  const timeZone = await page.evaluate(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  await ask(page, "What is the orchard gate code?");
  await expect(context(page)).toBeChecked();
  await follow("Who set it?", 2);
  expect(sent[1]).toEqual({
    question: "Who set it?",
    context: "What is the orchard gate code?",
    timeZone,
  });
  await follow("When?", 3);
  expect(sent[2]!.context).toBe("What is the orchard gate code? Who set it?");

  const long = "Why " + "x".repeat(340) + "?";
  await follow(long, 4);
  await follow("And then?", 5);
  expect([...sent[4]!.context!].length).toBeLessThanOrEqual(350);
  expect(sent[4]!.context!.endsWith(long)).toBe(true);

  await context(page).uncheck();
  await follow("Standalone question?", 6);
  expect(sent[5]).toEqual({ question: "Standalone question?", timeZone });
  await expect(context(page)).not.toBeChecked();
});

test("a slow answer says so and can be cancelled with the question kept", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/api/recall", () => new Promise<void>(() => {}));
  await open(page);
  await ask(page, "A slow synthetic question?");
  const progress = page.getByText("Looking for supporting notes…");
  await expect(progress).toBeVisible();
  await page.clock.runFor(8500);
  await expect(page.getByText("Still reading your notes…")).toBeVisible();
  // Well past the old 30 second limit, and still waiting.
  await page.clock.runFor(40_000);
  await expect(page.getByText("Still reading your notes…")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Still reading your notes…")).toHaveCount(0);
  await expect(question(page)).toHaveValue("A slow synthetic question?");
  await expect(question(page)).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a note at the length limit says so", async ({ page }) => {
  await page.goto("/");
  const editor = page.getByRole("textbox", { name: "Note text" });
  const notice = page.getByText("This note has reached 10,000 characters.");
  await editor.fill("Synthetic short note.");
  await expect(notice).toHaveCount(0);
  await editor.fill("x".repeat(10_000));
  await expect(notice).toBeVisible();
});

test("a failed answer offers a text search for the same words", async ({
  page,
}) => {
  const word = "quince" + Date.now();
  await create(page, `Synthetic ${word} jam note.`);
  await page.route("**/api/recall", (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: "internal", message: "Synthetic failure" } },
    }),
  );
  await open(page);
  await ask(page, word);
  await expect(page.getByRole("alert")).toContainText(
    "Could not retrieve your memories.",
  );
  await expect(question(page)).toHaveValue(word);
  await page
    .locator(".remember-failure")
    .getByRole("button", { name: "Search text" })
    .press("Enter");
  await expect(
    page.getByRole("region", { name: "Search results" }),
  ).toContainText(word);
  await noOverflow(page);
});

test("a server without the time zone field is asked again without it", async ({
  page,
}) => {
  const sent: Record<string, unknown>[] = [];
  await page.route("**/api/recall", (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    return "timeZone" in body
      ? route.fulfill({
          status: 400,
          json: { error: { code: "invalid_input", message: "Synthetic" } },
        })
      : route.fulfill({
          json: notesAnswer({
            parts: [{ kind: "claim", text: "Older server answer." }],
          }),
        });
  });
  await open(page);
  await ask(page, "Which day?");
  await expect(answerOf(page)).toContainText("Older server answer.");
  expect(sent).toHaveLength(2);
  expect(sent[0]!.timeZone).toBeTruthy();
  expect(sent[1]).toEqual({ question: "Which day?" });
});

test("a partly checked answer says what could not be checked", async ({
  page,
}, testInfo) => {
  const passages = await twoNotes(page);
  await page.route("**/api/recall", (route) =>
    route.fulfill({
      json: notesAnswer({
        disposition: "partial",
        parts: [
          {
            kind: "claim",
            text: "The north gate code is 4417.",
            passages: [1],
          },
        ],
        directPassages: passages,
        uncertainties: ["Part of the answer could not be checked."],
        missingEvidence: true,
      }),
    }),
  );
  await open(page);
  await ask(page, "Gate code and how long has it been?");
  await expect(
    page.getByRole("heading", { name: "Part of the answer" }),
  ).toBeVisible();
  await expect(
    page.getByText("Part of the answer could not be checked."),
  ).toBeVisible();
  await noOverflow(page);
  await page.screenshot({
    path: `test-results/notes-answer/unchecked-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

for (const found of [true, false]) {
  test(`an unwritten answer reads as ${found ? "matching passages" : "nothing written"}`, async ({
    page,
  }, testInfo) => {
    const passages = await twoNotes(page);
    await page.route("**/api/recall", (route) =>
      route.fulfill({
        json: {
          mode: "remote",
          answer:
            "I could not find supporting memory evidence for that question.",
          evidence: [],
          directPassages: found ? passages : [],
          relationships: [],
          fallback: "unavailable",
          uncertainties: [
            "Written answers are unavailable right now. Showing matching passages instead.",
          ],
          missingEvidence: true,
        },
      }),
    );
    await open(page);
    await ask(page, "Gate code?");
    await expect(
      page.getByRole("heading", {
        name: found ? "Matching passages" : "No written answer",
      }),
    ).toBeVisible();
    await expect(
      page.getByText(
        found
          ? "Showing matching passages instead."
          : "no matching passages were found.",
      ),
    ).toBeVisible();
    for (const jargon of [
      "SOURCE-GROUNDED RECALL",
      "supporting memory evidence",
      "What remains uncertain",
    ])
      await expect(page.getByText(jargon)).toHaveCount(0);
    if (found)
      await expect(
        page.getByRole("button", { name: /Matching passage/ }).first(),
      ).toBeVisible();
    await noOverflow(page);
    await page.screenshot({
      path: `test-results/notes-answer/fallback-${found ? "passages" : "none"}-${testInfo.project.name}.png`,
      fullPage: true,
    });
  });
}

for (const written of [true, false]) {
  test(`a statement marked outdated says so in ${written ? "a written answer" : "matching passages"}`, async ({
    page,
  }, testInfo) => {
    const [gate, feed] = await twoNotes(page);
    const directPassages = [{ ...gate, markedOutdated: true }, feed];
    await page.route("**/api/recall", (route) =>
      route.fulfill({
        json: written
          ? notesAnswer({
              parts: [{ kind: "claim", text: "Synthetic.", passages: [1] }],
              directPassages,
            })
          : {
              mode: "remote",
              answer: "Synthetic.",
              evidence: [],
              directPassages,
              relationships: [],
              uncertainties: [],
              missingEvidence: true,
            },
      }),
    );
    await open(page);
    await ask(page, "Gate code?");
    const panel = page.getByRole("tabpanel");
    const marked = panel
      .getByRole("button")
      .filter({ hasText: "You marked this outdated" });
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText("The north gate code is 4417.");
    await noOverflow(page);
    await page.screenshot({
      path: `test-results/notes-answer/outdated-${written ? "answer" : "passages"}-${testInfo.project.name}.png`,
      fullPage: true,
    });
    await page.getByRole("tab", { name: "Timeline" }).click();
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText("The north gate code is 4417.");
  });
}
