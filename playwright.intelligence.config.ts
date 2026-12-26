import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
import { intelligence, reuseExistingServer } from "./tests/browser/ports";
export default defineConfig({
  ...base,
  outputDir: "test-results/intelligence",
  testIgnore: [],
  testMatch: "**/intelligence.spec.ts",
  use: { ...base.use, baseURL: intelligence.origin },
  webServer: {
    command: "npm run dev:intelligence",
    env: {
      MEMORY_MODE: "fixture",
      DEV_USER_ID: "intelligence-fixture",
      API_PORT: String(intelligence.api),
      WEB_PORT: String(intelligence.web),
      APP_ORIGIN: intelligence.origin,
    },
    url: intelligence.origin,
    reuseExistingServer,
    timeout: 90000,
  },
});
