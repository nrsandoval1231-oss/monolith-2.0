import { test, expect, type Page } from "@playwright/test";
const origin = "http://localhost:5173";
async function open(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Connections", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Gemini" })).toBeVisible();
  return dialog;
}
test("review only selected text and hand off without putting notes in URLs", async ({
  page,
  context,
}) => {
  const id = crypto.randomUUID();
  const capture = {
    id,
    title: "Studio",
    createdAt: "2026-12-20T12:00:00.000Z",
    originalText: "Private old text",
    currentText: "Review the proof",
  };
  await page.route("**/api/captures?*", (route) =>
    route.fulfill({
      json: {
        captures: [
          capture,
          {
            ...capture,
            id: "unselected",
            title: "Private note",
            currentText: "Private note",
          },
        ],
      },
    }),
  );
  await page.route("**/api/captures/" + id, (route) =>
    route.fulfill({ json: { capture } }),
  );
  await context.route("https://claude.ai/**", (route) =>
    route.fulfill({ body: "Synthetic chat" }),
  );
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
      },
    }),
  );
  const dialog = await open(page);
  await dialog.getByRole("button", { name: "Claude", exact: true }).click();
  await dialog.getByLabel("Question").fill("Which task?");
  await dialog.getByText("＋ Choose notes").click();
  await dialog.getByLabel("Studio").check();
  await dialog.getByText("Review message").click();
  const expected = "Which task?\n\nNote 1\nReview the proof";
  await expect(dialog.getByLabel("Message to share")).toHaveValue(expected);
  const popup = context.waitForEvent("page");
  await dialog.getByRole("link", { name: /Copy & open Claude/ }).click();
  const chat = await popup;
  await expect(chat).toHaveURL("https://claude.ai/new");
  await chat.close();
  await expect(page.locator("body")).toHaveAttribute("data-copied", expected);
  await dialog.getByText("Gemini", { exact: true }).click();
  await expect(dialog.getByLabel("Question")).toHaveValue("");
  await dialog.getByLabel("Question").fill("A new question");
  await dialog.getByText("Review message").click();
  await expect(
    dialog.getByRole("link", { name: /Copy & open Gemini/ }),
  ).toHaveAttribute("href", "https://gemini.google.com/app");
  await dialog.getByText("Sources · GitHub").click();
  await expect(
    page.getByRole("heading", { name: "Sources", exact: true }),
  ).toBeVisible();
});
test("import one selected chat through the real capture API after editing", async ({
  page,
}) => {
  const dialog = await open(page);
  await dialog.getByText("Claude", { exact: true }).click();
  await dialog.getByText("Import a chat").click();
  const data = ["First chat", "Second chat"].map((name) => ({
    name,
    chat_messages: [{ sender: "human", text: "Hello" }],
  }));
  await dialog.getByLabel("Choose export").setInputFiles({
    name: "conversations.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await dialog
    .getByLabel("Conversation", { exact: true })
    .selectOption({ label: "Second chat" });
  const edit = dialog.getByLabel("Conversation to save");
  await expect(edit).toHaveValue("Claude · Second chat\n\nYou: Hello");
  await edit.fill("A".repeat(10001));
  await expect(dialog.getByText("Save as note")).toBeDisabled();
  const text = "Synthetic Claude transcript " + crypto.randomUUID();
  await edit.fill(text);
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url() === origin + "/api/captures",
  );
  await dialog.getByText("Save as note").click();
  const { capture } = await (await response).json();
  try {
    expect(capture.originalText).toBe(text);
    await expect(dialog.getByText("Saved to your notebook.")).toBeVisible();
    await expect(edit).toHaveValue("");
  } finally {
    await page.request.delete("/api/captures/" + capture.id, {
      headers: { Origin: origin },
    });
  }
});
test("personal ChatGPT plan sign-in, model choice, explicit send and disconnect use a fake provider", async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route("**/api/connections/chatgpt", (route) => {
    const body = route.request().postDataJSON() ?? {};
    if (body.action) calls.push(body.action);
    const sharing = body.action === "connect";
    return route.fulfill({
      json:
        body.action === "models"
          ? { models: [{ slug: "demo", displayName: "Demo" }] }
          : body.action === "ask"
            ? {
                text:
                  body.prompt === "What time?"
                    ? "Synthetic response"
                    : "Second response",
              }
            : { available: true, sharing, connected: sharing },
    });
  });
  const dialog = await open(page);
  await dialog.getByText("Sign in with ChatGPT").click();
  await expect(dialog.getByText("Manage usage")).toBeVisible();
  await dialog.getByLabel("Question").fill("What time?");
  await dialog.getByText("Review message").click();
  await dialog.getByText("Choose a model to ask here").click();
  await expect(dialog.getByLabel("ChatGPT model")).toHaveValue("demo");
  expect(calls).toEqual(["connect", "models"]);
  await dialog.getByText("Send to ChatGPT").click();
  await expect(dialog.getByText("Synthetic response")).toBeVisible();
  await dialog.getByText("Review as a note").click();
  await expect(dialog.getByLabel("Conversation to save")).toHaveValue(
    /Synthetic response/,
  );
  await dialog.getByText("Ask with notes").click();
  await dialog.getByText("Edit", { exact: true }).click();
  await dialog.getByLabel("Question").fill("Where?");
  await dialog.getByText("Review message").click();
  await dialog.getByText("Send to ChatGPT").click();
  await dialog.getByText("Review as a note").click();
  await expect(dialog.getByLabel("Conversation to save")).toHaveValue(
    /Second response/,
  );
  await dialog.getByText("Ask with notes").click();
  await dialog.getByText("Disconnect").click();
  await expect(dialog.getByText("Sign in with ChatGPT")).toBeVisible();
  expect(calls).toEqual(["connect", "models", "ask", "ask", "disconnect"]);
});
test("clipboard denial keeps the reviewed text available without opening an empty chat", async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await context.route("https://chatgpt.com/**", (route) => route.abort());
  const dialog = await open(page);
  await dialog.getByLabel("Question").fill("Test message");
  await dialog.getByText("Review message").click();
  await dialog.getByRole("link", { name: /Copy & open ChatGPT/ }).click();
  await expect(dialog.getByText(/Clipboard unavailable/)).toBeVisible();
  await expect(dialog.getByLabel("Message to share")).toHaveValue(
    "Test message",
  );
  await expect(
    dialog.getByRole("link", { name: /^Open ChatGPT/ }),
  ).toHaveAttribute("href", "https://chatgpt.com/");
  expect(context.pages()).toHaveLength(1);
});
test("changed notes cannot leave the notebook after message review", async ({
  page,
  context,
}) => {
  const id = crypto.randomUUID();
  const capture = {
    id,
    title: "Recheck",
    createdAt: "2026-12-20T12:00:00.000Z",
    originalText: "Old plan",
    noteVersion: 1,
  };
  let changed = false;
  await page.route("**/api/captures?*", (route) =>
    route.fulfill({ json: { captures: [capture] } }),
  );
  await page.route("**/api/captures/" + id, (route) =>
    route.fulfill({
      json: {
        capture: changed
          ? { ...capture, currentText: "New plan", noteVersion: 2 }
          : capture,
      },
    }),
  );
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          document.body.dataset.copied = "yes";
        },
      },
    }),
  );
  await context.route("https://chatgpt.com/**", (route) => route.abort());
  const dialog = await open(page);
  await dialog.getByText("＋ Choose notes").click();
  await dialog.getByLabel("Recheck").check();
  await dialog.getByText("Review message").click();
  await expect(dialog.getByLabel("Message to share")).toHaveValue(/Old plan/);
  changed = true;
  await dialog.getByRole("link", { name: /Copy & open/ }).click();
  await expect(dialog.getByText(/A note changed/)).toBeVisible();
  await expect(dialog.getByLabel("Message to share")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute("data-copied", "yes");
  expect(context.pages()).toHaveLength(1);
});
test("import edits survive canceling a provider switch or closing, and save retries retain their identity", async ({
  page,
}) => {
  const dialog = await open(page);
  await dialog.getByText("Import a chat").click();
  const text = dialog.getByLabel("Conversation to save");
  await text.fill("Synthetic conversation");
  for (const name of ["Claude", "Close"]) {
    page.once("dialog", (d) => void d.dismiss());
    await dialog.getByRole("button", { name, exact: true }).click();
    await expect(text).toHaveValue("Synthetic conversation");
  }
  page.once("dialog", (d) => void d.dismiss());
  await page.evaluate(() => {
    location.hash = "capture/" + crypto.randomUUID();
  });
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  await expect(text).toHaveValue("Synthetic conversation");
  const attempts: unknown[] = [];
  await page.route("**/api/captures", (route) => {
    attempts.push(route.request().postDataJSON());
    if (attempts.length === 1)
      return route.fulfill({
        status: 503,
        json: { error: { message: "Retry save" } },
      });
    return route.fulfill({ json: { capture: { id: crypto.randomUUID() } } });
  });
  await dialog.getByText("Save as note").click();
  await expect(dialog.getByText("Retry save")).toBeVisible();
  await dialog.getByText("Save as note").click();
  await expect(dialog.getByText("Saved to your notebook.")).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
});
