# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: pilot-explore.spec.ts >> fixture handoff recovers after authenticated source deletion and remount
- Location: tests/browser/pilot-explore.spec.ts:14:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('Some focused memories are no longer available. Showing your current world.', { exact: true })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('Some focused memories are no longer available. Showing your current world.', { exact: true }) with timeout 5000ms
  - waiting for getByText('Some focused memories are no longer available. Showing your current world.', { exact: true })

```

```yaml
- banner:
  - link "Monolith home":
    - /url: /
    - text: MONOLITH 2.0 YOUR WORLD. CONNECTED.
  - navigation "Main navigation":
    - button "Home"
    - button "Remember"
    - button "Explore"
  - text: Local development
  - button "Saved thoughts"
- main:
  - region "Explore your memories":
    - text: EXPLORE
    - heading "The Living Mind" [level=1]
    - paragraph: Your memories, ideas, decisions, projects, and experiences — all connected.
    - text: Search this projection
    - textbox "Search this projection":
      - /placeholder: Find a thought…
    - alert:
      - paragraph: Your world could not be loaded. Please retry.
      - button "Try again"
    - complementary:
      - text: YOUR WORLD
      - heading "Your World" [level=2]
      - paragraph: In this projection
      - text: Captures
      - strong: "0"
      - text: Projects
      - strong: "0"
      - text: People
      - strong: "0"
      - text: Connections
      - strong: "0"
      - text: Discover
      - navigation "Memory clusters"
      - button "Ask Monolith"
    - text: A readable view of your world
    - button "Zoom in": +
    - button "Zoom out": −
    - button "Recenter constellation": ◎ Recenter
    - button "◈ 3D view" [pressed]
  - status: Thought deleted from active storage.
- contentinfo: YOUR WORLD. CONNECTED. Private by design
```

# Test source

```ts
  6   |     exact: true,
  7   |   });
  8   |   const nav = (await desktop.isVisible())
  9   |     ? desktop
  10  |     : page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  11  |   await nav.getByRole("button", { name, exact: true }).click();
  12  | }
  13  | 
  14  | test("fixture handoff recovers after authenticated source deletion and remount", async ({
  15  |   page,
  16  | }) => {
  17  |   test.setTimeout(90000);
  18  |   await page.goto("/");
  19  |   expect((await (await page.request.get("/api/session")).json()).id).toBe(
  20  |     "intelligence-fixture",
  21  |   );
  22  |   const ids: string[] = [];
  23  |   try {
  24  |     // Synthetic persisted fixtures establish lifecycle behavior, not live answer quality.
  25  |     for (const originalText of [
  26  |       "We changed direction. Monolith should focus on personal memory and continuity instead.",
  27  |       "We decided to keep the interface simple and capture-first.",
  28  |     ]) {
  29  |       const response = await page.request.post("/api/captures", {
  30  |         headers: { Origin: "http://localhost:5273" },
  31  |         data: {
  32  |           originalText,
  33  |           capturedAt: new Date().toISOString(),
  34  |           idempotencyKey: crypto.randomUUID(),
  35  |         },
  36  |       });
  37  |       expect(response.status()).toBe(201);
  38  |       ids.push((await response.json()).capture.id);
  39  |     }
  40  |     for (const id of ids)
  41  |       await expect
  42  |         .poll(
  43  |           async () => {
  44  |             const data = await (
  45  |               await page.request.get(`/api/captures/${id}/intelligence`)
  46  |             ).json();
  47  |             return data.jobs.some(
  48  |               (job: { status: string }) => job.status === "completed",
  49  |             );
  50  |           },
  51  |           { timeout: 30000 },
  52  |         )
  53  |         .toBe(true);
  54  |     await destination(page, "Remember");
  55  |     await page
  56  |       .locator(".remember-page input")
  57  |       .fill("What did we decide Monolith should become, and why?");
  58  |     await page
  59  |       .locator(".remember-page form")
  60  |       .evaluate((form: HTMLFormElement) => form.requestSubmit());
  61  |     await expect(page.getByTestId("recall-answer")).toBeVisible();
  62  |     const handoff = page.getByRole("button", {
  63  |       name: /Explore these memories/,
  64  |     });
  65  |     if (!(await handoff.isVisible()))
  66  |       await page.locator(".remember-context-panel summary").first().click();
  67  |     const graphRequests: string[] = [];
  68  |     page.on("request", (request) => {
  69  |       if (new URL(request.url()).pathname === "/api/graph")
  70  |         graphRequests.push(request.url());
  71  |     });
  72  |     const focusedResponse = page.waitForResponse(
  73  |       (response) =>
  74  |         new URL(response.url()).pathname === "/api/graph" &&
  75  |         /(?:ids|focus)=/.test(response.url()) &&
  76  |         response.status() === 200,
  77  |     );
  78  |     await handoff.click();
  79  |     const focused = await (await focusedResponse).json();
  80  |     const initialGraphRequests = [...graphRequests];
  81  |     const target = focused.nodes.find(
  82  |       (node: { evidence: { captureId: string } }) =>
  83  |         ids.includes(node.evidence.captureId),
  84  |     );
  85  |     expect(target).toBeTruthy();
  86  |     await page.getByRole("button", { name: /List view/ }).click();
  87  |     await page
  88  |       .locator(".explore-access-list button")
  89  |       .filter({ hasText: target.evidence.text })
  90  |       .first()
  91  |       .click();
  92  |     await page.getByRole("button", { name: /Open source memory/ }).click();
  93  |     const deletedText = await page.getByTestId("original-text").textContent();
  94  |     await page
  95  |       .getByRole("button", { name: "Delete thought", exact: true })
  96  |       .click();
  97  |     await page
  98  |       .getByRole("button", { name: "Delete permanently", exact: true })
  99  |       .click();
  100 |     await expect(page.getByTestId("original-text")).toHaveCount(0);
  101 |     await expect(
  102 |       page.getByText(
  103 |         "Some focused memories are no longer available. Showing your current world.",
  104 |         { exact: true },
  105 |       ),
> 106 |     ).toBeVisible();
      |       ^ Error: expect(locator).toBeVisible() failed
  107 |     await expect(page.locator(".explore-page [role=alert]")).toHaveCount(0);
  108 |     await expect(page.locator(".explore-page")).not.toContainText(deletedText!);
  109 |     const current = await (await page.request.get("/api/graph")).json();
  110 |     expect(
  111 |       current.nodes.some(
  112 |         (node: { evidence: { captureId: string } }) =>
  113 |           node.evidence.captureId === target.evidence.captureId,
  114 |       ),
  115 |     ).toBe(false);
  116 |     expect(
  117 |       initialGraphRequests.every((url) => /(?:ids|focus)=/.test(url)),
  118 |     ).toBe(true);
  119 |     await destination(page, "Home");
  120 |     await destination(page, "Explore");
  121 |     await expect(
  122 |       page.getByText(
  123 |         "Some focused memories are no longer available. Showing your current world.",
  124 |         { exact: true },
  125 |       ),
  126 |     ).toBeVisible();
  127 |     await expect(page.locator(".explore-page [role=alert]")).toHaveCount(0);
  128 |     await expect(page.locator(".explore-page")).not.toContainText(deletedText!);
  129 |   } finally {
  130 |     for (const id of ids)
  131 |       await page.request.delete(`/api/captures/${id}`, {
  132 |         headers: { Origin: "http://localhost:5273" },
  133 |       });
  134 |   }
  135 | });
  136 | 
```