import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  outputDir: "test-results/standard",
  testDir: "./tests/browser",
  testIgnore: [
    "**/intelligence.spec.ts",
    "**/canonical-*.spec.ts",
    "**/pilot-explore.spec.ts",
    "**/csp.spec.ts",
  ],
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:5173", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
  },
});
