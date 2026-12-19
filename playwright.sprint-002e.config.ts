import { defineConfig } from "@playwright/test";
import base from "./playwright.canonical.config";

const origin = "http://localhost:5383";
const localDatabaseRequired =
  "Visual evidence requires the disposable loopback monolith_002e_visual_test database.";
let database: URL;
try {
  database = new URL(process.env.DATABASE_URL ?? "");
} catch {
  throw new Error(localDatabaseRequired);
}
if (
  !["postgresql:", "postgres:"].includes(database.protocol) ||
  !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) ||
  database.pathname !== "/monolith_002e_visual_test" ||
  database.search ||
  database.hash
) {
  throw new Error(localDatabaseRequired);
}

export default defineConfig({
  ...base,
  testDir: "./tests/visual",
  testMatch: "**/sprint-002e.spec.ts",
  outputDir: "test-results/visual-002e",
  use: { ...base.use, baseURL: origin, timezoneId: "UTC", locale: "en-US" },
  projects: base.projects?.map((project) =>
    project.name === "desktop"
      ? {
          ...project,
          use: { ...project.use, viewport: { width: 1536, height: 1024 } },
        }
      : project,
  ),
  webServer: {
    command: "npm run dev:intelligence",
    env: {
      NODE_ENV: "development",
      AUTH_MODE: "development",
      MEMORY_MODE: "fixture",
      DEV_USER_ID: "sprint-002e-visual-fixture",
      PROCESSOR_OWNER_ID: "sprint-002e-visual-fixture",
      PROCESSOR_IDLE_POLL_SECONDS: "1",
      API_PORT: "8983",
      WEB_PORT: "5383",
      APP_ORIGIN: origin,
    },
    url: origin,
    reuseExistingServer: false,
    timeout: 90000,
  },
});
