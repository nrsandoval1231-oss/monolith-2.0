import { defineConfig } from "@playwright/test";
import base from "./playwright.canonical.config";
import {
  denseUniverseDatabase,
  denseUniverseOwner,
} from "./tests/visual/dense-universe-fixture";

denseUniverseDatabase();

const origin = "http://localhost:5393";
const mobileMotion =
  process.env.DENSE_UNIVERSE_DEFAULT_MOTION === "1"
    ? "no-preference"
    : "reduce";
export default defineConfig({
  ...base,
  testDir: "./tests/visual",
  workers: 1,
  expect: { ...base.expect, timeout: 15000 },
  projects: base.projects?.map((project) =>
    project.name === "desktop"
      ? {
          ...project,
          use: { ...project.use, viewport: { width: 1536, height: 1024 } },
        }
      : { ...project, use: { ...project.use, reducedMotion: mobileMotion } },
  ),
  testMatch: "**/universe-dense.spec.ts",
  outputDir: "test-results/universe-dense",
  use: { ...base.use, baseURL: origin },
  webServer: {
    command: "npm run dev",
    env: {
      NODE_ENV: "development",
      AUTH_MODE: "development",
      MEMORY_MODE: "fixture",
      DEV_USER_ID: denseUniverseOwner,
      API_PORT: "8993",
      WEB_PORT: "5393",
      APP_ORIGIN: origin,
    },
    url: origin,
    reuseExistingServer: false,
    timeout: 90000,
  },
});
