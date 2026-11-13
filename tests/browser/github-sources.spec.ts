import { test, expect } from "@playwright/test";
test("Sources stays in the existing dialog and explains disabled GitHub", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Saved thoughts", exact: true })
    .click();
  await page.getByRole("button", { name: "Sources · GitHub" }).click();
  await expect(
    page.getByRole("heading", { name: "Sources", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("GitHub connection is not configured yet.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", {
      name: "Main navigation",
      includeHidden: true,
    }),
  ).toHaveCount(1);
});
test("synthetic discovery, selection, progress and source inspection", async ({
  page,
}) => {
  let selected = false;
  let imported = false;
  const repo = {
    repository_id: "101",
    full_name: "synthetic/monolith",
    description: "Synthetic only",
    selected: true,
    active: true,
  };
  await page.route("**/api/github/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith("/status")
      ? {
          enabled: true,
          importApproved: true,
          installUrl: null,
          connections: [{ installation_id: "11", account_login: "synthetic" }],
          repositories: selected ? [repo] : [],
          runs: imported
            ? [
                {
                  id: "r",
                  repository_id: "101",
                  status: "completed",
                  imported: 1,
                  calls: 3,
                },
              ]
            : [],
        }
      : path.endsWith("/discover")
        ? {
            repositories: [
              {
                id: "101",
                fullName: repo.full_name,
                private: true,
                description: repo.description,
              },
            ],
            nextPage: null,
          }
        : path.endsWith("/select")
          ? ((selected = true), { selected: true })
          : path.endsWith("/sync")
            ? ((imported = true),
              {
                id: "r",
                repository_id: "101",
                status: "completed",
                imported: 1,
                calls: 3,
              })
            : path.endsWith("/repositories/101")
              ? {
                  repository: {
                    full_name: repo.full_name,
                    description: repo.description,
                  },
                  memories: [],
                  sources: [
                    {
                      id: "v",
                      capture_id: "synthetic",
                      path: "README.md",
                      document_type: "overview",
                      commit_sha: "a".repeat(40),
                      state: "ready",
                    },
                  ],
                }
              : {};
    await route.fulfill({ json: body });
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Saved thoughts", exact: true })
    .click();
  await page.getByRole("button", { name: "Sources · GitHub" }).click();
  await page
    .getByRole("button", { name: "Discover synthetic repositories" })
    .click();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page
    .getByRole("button", { name: "Import documentation", exact: true })
    .click();
  await expect(
    page.getByText("completed · 1 documents · 3/200 GitHub requests"),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Inspect project and sources" })
    .click();
  await expect(
    page.getByRole("region", { name: "Project profile" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /README.md · overview/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
