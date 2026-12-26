import { defineConfig, devices } from "@playwright/test";
import { csp } from "./tests/browser/ports";
// Serves the production build through Cloudflare Pages' own header handling
// (wrangler pages dev), so the shipped apps/web/public/_headers is applied.
// Never reuses an existing server: a running Vite dev server must not be able
// to make this test pass without any CSP.
const env = {
  API_PORT: String(csp.api),
  APP_ORIGIN: csp.origin,
  CSP_PREVIEW_PORT: String(csp.web),
  CSP_PAGES_PORT: String(csp.pages),
  WRANGLER_SEND_METRICS: "false",
};
export default defineConfig({
  outputDir: "test-results/csp",
  testDir: "./tests/browser",
  testMatch: "**/csp.spec.ts",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: csp.origin, trace: "retain-on-failure" },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        // Same software-WebGL flags as playwright.canonical.config.ts, so the
        // Explore scene can initialise in headless Chromium without a GPU.
        launchOptions: {
          args: [
            "--enable-webgl",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
          ],
        },
      },
    },
  ],
  webServer: [
    {
      command: "npm run dev -w @monolith/api",
      url: `http://127.0.0.1:${csp.api}/api/session`,
      env,
      reuseExistingServer: false,
      timeout: 60000,
    },
    {
      command: `npm run build -w @monolith/web && npx wrangler pages dev apps/web/dist --port ${csp.pages} --ip 127.0.0.1`,
      url: `http://127.0.0.1:${csp.pages}/`,
      env,
      reuseExistingServer: false,
      timeout: 120000,
    },
    {
      command: "node --import tsx tests/csp-preview.ts",
      url: `${csp.origin}/`,
      env,
      reuseExistingServer: false,
      timeout: 30000,
    },
  ],
});
