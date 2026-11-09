import { defineConfig } from "@playwright/test";
import base from "./playwright.intelligence.config";
export default defineConfig({
  ...base,
  outputDir: "test-results/canonical",
  testMatch: "**/canonical-*.spec.ts",
  use: {
    ...base.use,
    launchOptions: {
      args: [
        "--enable-webgl",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
    },
  },
});
