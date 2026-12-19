import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Proves the SHIPPED apps/web/public/_headers is applied to the production
// build (served by `wrangler pages dev`, see playwright.csp.config.ts) and
// that the real capture/export flow runs under it without a single violation.
// Assumes _headers holds a single `/*` block; every indented line is parsed.
async function shippedHeaders() {
  const text = await readFile("apps/web/public/_headers", "utf8");
  const headers = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s+([A-Za-z-]+):\s*(.+?)\s*$/.exec(line);
    if (m) headers.set(m[1].toLowerCase(), m[2]);
  }
  return headers;
}

async function destination(page: Page, name: string) {
  const desktop = page.getByRole("navigation", {
    name: "Main navigation",
    exact: true,
  });
  const nav = (await desktop.isVisible())
    ? desktop
    : page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  await nav.getByRole("button", { name, exact: true }).click();
}

test("shipped CSP is applied and the production build runs under it", async ({
  page,
}, info) => {
  const expected = await shippedHeaders();
  const policy = expected.get("content-security-policy");
  expect(policy, "_headers must define a CSP").toBeTruthy();
  const consoleCsp: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) consoleCsp.push(m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  // Report each violation to Node as it happens, so navigations and the final
  // reload cannot discard what an earlier document recorded.
  const seen: string[] = [];
  await page.exposeBinding("__cspReport", (_source, v: string) => {
    seen.push(v);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      (window as unknown as { __cspReport: (v: string) => void }).__cspReport(
        `${e.violatedDirective} ${e.blockedURI}`,
      ),
    );
  });

  const res = await page.goto("/");
  expect(res).not.toBeNull();
  const assertShipped = (
    headers: Record<string, string>,
    what: string,
    names: string[],
  ) => {
    for (const name of names)
      expect(headers[name], `${what} ${name}`).toBe(expected.get(name));
  };
  const security = [
    "content-security-policy",
    "x-content-type-options",
    "referrer-policy",
    "permissions-policy",
  ];
  assertShipped(res!.headers(), "document", [...security, "cache-control"]);
  expect(res!.headers()["x-content-type-options"]).toBe("nosniff");
  const scriptUrl = await page.evaluate(
    () => document.querySelector<HTMLScriptElement>("script[src]")?.src,
  );
  expect(scriptUrl, "built page must load a script from /assets/").toContain(
    "/assets/",
  );
  const asset = await page.request.get(scriptUrl!);
  expect(asset.ok()).toBe(true);
  assertShipped(asset.headers(), "asset", security);

  // On any failure, surface what the browser reported about CSP first.
  try {
    const write = page.getByRole("textbox", { name: "Note text" });
    await expect(write).toBeVisible();
    const text = `Synthetic CSP ${info.project.name} thought ${Date.now()}.`;
    await page.getByLabel("Note text").fill(text);
    await expect(
      page.getByRole("region", { name: "Note editor" }).getByRole("status"),
    ).toHaveText("Saved");
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    const listed = page.getByRole("button", { name: text }).first();
    await expect(listed).toBeVisible();
    await listed.click();
    await expect(page.getByTestId("original-text")).toHaveText(text);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "All notes", exact: true }).click();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Export my memories", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(
      "monolith-memories-v1.json",
    );
    await page.getByRole("button", { name: "Close", exact: true }).click();
    // Remember and Explore (lazy three.js scene) are the newest CSP risks.
    await destination(page, "Remember");
    await expect(
      page.getByRole("heading", { name: /What would you like/ }),
    ).toBeVisible();
    await page.getByLabel("Your memory question").fill(text);
    await page
      .getByRole("button", { name: "Search text", exact: true })
      .click();
    await expect(
      page.getByRole("dialog").getByText(text, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page
      .getByRole("button", { name: "Ask from sources", exact: true })
      .click();
    await expect(
      page.locator('.remember-page [data-testid="recall-answer"]'),
    ).toBeVisible();
    await destination(page, "Explore");
    await expect(
      page.getByRole("heading", { name: /The Living/ }),
    ).toBeVisible();
    const scene = page.locator(".explore-page canvas");
    const fallback = page.locator(".explore-fallback");
    await expect(scene.or(fallback).first()).toBeVisible({ timeout: 20000 });
    const renderPath = (await scene.count()) ? "webgl-canvas" : "list-fallback";
    info.annotations.push({
      type: "explore-render-path",
      description: renderPath,
    });
    console.log(`Explore render path: ${renderPath}`);
    // Let the scene draw a few frames so texture/shader setup is exercised.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          let n = 0;
          const tick = () => (++n < 20 ? requestAnimationFrame(tick) : done());
          requestAnimationFrame(tick);
        }),
    );
    await page.reload();
    await expect(write).toBeVisible();
  } catch (e) {
    throw new Error(
      `${(e as Error).message}
CSP violations: ${JSON.stringify(seen)}
CSP console: ${JSON.stringify(consoleCsp)}
Page errors: ${JSON.stringify(pageErrors)}`,
    );
  }

  expect(seen).toEqual([]);
  expect(consoleCsp).toEqual([]);
  expect(pageErrors).toEqual([]);
});
