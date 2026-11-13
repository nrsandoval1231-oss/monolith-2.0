import { GithubRepository } from "../../../packages/db/src/github";
import { GithubService, githubSettings } from "./github-service";
import { serve } from "@hono/node-server";
import { Pool } from "pg";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { createIntelligence } from "./intelligence";
import { createApp } from "./app";
const config = parseConfig(process.env);
const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 5000,
});
pool.on("error", () => {
  // pg evicts broken idle clients; do not crash or log driver credentials.
  console.warn(
    "Database connection interrupted; reconnecting on next request.",
  );
});
const intelligence = createIntelligence(pool, process.env);
const gs = githubSettings(process.env, config.APP_ORIGIN);
const port = Number(process.env.API_PORT ?? 8787);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("Invalid local API_PORT");
serve({
  fetch: createApp(
    new CaptureRepository(pool, {
      processingVersion: intelligence.model?.version,
    }),
    config,
    undefined,
    intelligence,
    gs ? new GithubService(new GithubRepository(pool), gs) : undefined,
  ).fetch,
  port,
  hostname: "127.0.0.1",
});
console.log(`Monolith API listening on http://127.0.0.1:${port}`);
