import { test, expect } from "@playwright/test";

test("Obelisk family branding and local type load and header controls stay separate across breakpoints", async ({
  page,
}, info) => {
  await page.goto("/");
  const header = page.getByRole("link", { name: "Monolith home", exact: true });
  const logo = header.locator("img");
  await expect(header).toHaveText("MONOLITH");
  await expect(logo).toHaveAttribute("src", "/brand/standing-book.svg");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "/brand/standing-book.svg",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/brand/app-icon.png",
  );
  expect((await page.request.get("/brand/app-icon.png")).ok()).toBe(true);
  const palette = await page.evaluate(async () => {
    await Promise.all([
      document.fonts.load('400 32px "Jost"'),
      document.fonts.load("500 16px Inter"),
    ]);
    const style = getComputedStyle(document.documentElement);
    return {
      chalk: style.getPropertyValue("--chalk").trim(),
      olive: style.getPropertyValue("--olive").trim(),
      fonts: [...document.fonts]
        .filter((font) => font.status === "loaded")
        .map((font) => font.family.replaceAll('"', "")),
    };
  });
  expect(palette.chalk).toBe("#f7f0e7");
  expect(palette.olive).toBe("#535641");
  expect(palette.fonts).toEqual(expect.arrayContaining(["Jost", "Inter"]));
  await expect(logo).toBeVisible();
  await expect(header.locator(".notebook-brand")).toHaveCSS(
    "font-family",
    /Jost/,
  );
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(33, 34, 29)",
  );
  await expect(logo).toHaveAttribute("src", "/brand/standing-book-dark.svg");
  await page.reload();
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(247, 240, 231)",
  );
  await expect
    .poll(() =>
      logo.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  const widths =
    info.project.name === "mobile"
      ? [320, 375, 414]
      : [651, 700, 850, 851, 1024, 1280];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(header).toBeVisible();
    const logoBox = await header.boundingBox();
    const themeBox = await page
      .getByRole("button", { name: "Switch to dark theme", exact: true })
      .boundingBox();
    const nav = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    if (await nav.isVisible()) {
      const navBox = await nav.boundingBox();
      expect(
        logoBox!.x + logoBox!.width,
        `logo/nav overlap at ${width}px`,
      ).toBeLessThanOrEqual(navBox!.x);
      expect(
        navBox!.x + navBox!.width,
        `nav/theme overlap at ${width}px`,
      ).toBeLessThanOrEqual(themeBox!.x);
    } else {
      expect(
        logoBox!.x + logoBox!.width,
        `mobile header overlap at ${width}px`,
      ).toBeLessThanOrEqual(themeBox!.x);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `horizontal overflow at ${width}px`,
    ).toBeLessThanOrEqual(width);
  }
});
