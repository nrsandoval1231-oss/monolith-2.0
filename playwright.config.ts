import { defineConfig, devices } from "@playwright/test";
import { reuseExistingServer, standard } from "./tests/browser/ports";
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
  use: { baseURL: standard.origin, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev",
    env: {
      WEB_PORT: String(standard.web),
      API_PORT: String(standard.api),
      APP_ORIGIN: standard.origin,
    },
    url: standard.origin,
    reuseExistingServer,
  },
});
