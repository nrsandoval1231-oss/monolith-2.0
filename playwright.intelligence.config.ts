import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  outputDir: "test-results/intelligence",
  testIgnore: [],
  testMatch: "**/intelligence.spec.ts",
  use: { ...base.use, baseURL: "http://localhost:5273" },
  webServer: {
    command: "npm run dev:intelligence",
    env: {
      MEMORY_MODE: "fixture",
      DEV_USER_ID: "intelligence-fixture",
      API_PORT: "8887",
      WEB_PORT: "5273",
      APP_ORIGIN: "http://localhost:5273",
    },
    url: "http://localhost:5273",
    reuseExistingServer: !process.env.CI,
    timeout: 90000,
  },
});
