import { expect, test } from "@playwright/test";

test("Strict Mode starts only one initial session load", async ({ page }) => {
  let sessionRequests = 0;
  let statusRequests = 0;
  let releaseSecondSession!: () => void;
  let releaseSecondStatus!: () => void;
  let secondSessionFinished!: () => void;
  let secondStatusFinished!: () => void;
  let duplicateStatusStarted!: () => void;
  const secondSession = new Promise<void>((resolve) => {
    releaseSecondSession = resolve;
  });
  const secondStatus = new Promise<void>((resolve) => {
    releaseSecondStatus = resolve;
  });
  const secondSessionResponseFinished = new Promise<void>((resolve) => {
    secondSessionFinished = resolve;
  });
  const secondStatusResponseFinished = new Promise<void>((resolve) => {
    secondStatusFinished = resolve;
  });
  const duplicateStatusRequestStarted = new Promise<void>((resolve) => {
    duplicateStatusStarted = resolve;
  });
  await page.route("**/api/session", async (route) => {
    const requestNumber = ++sessionRequests;
    const response = await route.fetch();
    if (requestNumber === 2) {
      await secondSession;
      await route.fulfill({ response });
      secondSessionFinished();
    } else {
      await route.fulfill({ response });
    }
  });
  await page.route("**/api/intelligence/status", async (route) => {
    const requestNumber = ++statusRequests;
    if (requestNumber === 2) duplicateStatusStarted();
    const response = await route.fetch();
    if (requestNumber === 2) {
      await secondStatus;
      await route.fulfill({ response });
      secondStatusFinished();
    } else {
      await route.fulfill({ response });
    }
  });

  await page.goto("/");
  const write = page.getByRole("button", { name: "Write", exact: true });
  await expect(write).toBeVisible();
  try {
    await write.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    if (sessionRequests > 1) {
      releaseSecondSession();
      await secondSessionResponseFinished;
      await duplicateStatusRequestStarted;
      releaseSecondStatus();
      await secondStatusResponseFinished;
    }
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(sessionRequests).toBe(1);
    expect(statusRequests).toBe(1);
  } finally {
    releaseSecondSession();
    releaseSecondStatus();
  }
});
