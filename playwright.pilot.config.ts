import { defineConfig } from "@playwright/test";
// The pilot now includes actual renderer checks; reuse the canonical software-WebGL setup.
import base from "./playwright.canonical.config";
export default defineConfig({
  ...base,
  outputDir: "test-results/pilot",
  testMatch: "**/pilot-explore.spec.ts",
});
