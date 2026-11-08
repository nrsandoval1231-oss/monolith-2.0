import { defineConfig } from "@playwright/test";
import base from "./playwright.intelligence.config";
export default defineConfig({
  ...base,
  outputDir: "test-results/pilot",
  testMatch: "**/pilot-explore.spec.ts",
});
