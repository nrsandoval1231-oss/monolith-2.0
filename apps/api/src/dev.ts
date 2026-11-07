import { serve } from "@hono/node-server";
import { Pool } from "pg";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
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
serve({
  fetch: createApp(new CaptureRepository(pool), config).fetch,
  port: 8787,
  hostname: "127.0.0.1",
});
console.log("Monolith API listening on http://127.0.0.1:8787");
