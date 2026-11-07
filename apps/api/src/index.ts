import { Pool } from "pg";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { createApp } from "./app";
interface Env {
  CAPTURE_LIMITER: {
    limit(input: { key: string }): Promise<{ success: boolean }>;
  };
  HYPERDRIVE: { connectionString: string };
  [key: string]: unknown;
}
export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: { waitUntil(promise: Promise<unknown>): void },
  ) {
    // Production has no development-auth switch: the Worker pins both values.
    const config = parseConfig({
      ...env,
      DATABASE_URL: env.HYPERDRIVE.connectionString,
      NODE_ENV: "production",
      AUTH_MODE: "access",
    });
    const pool = new Pool({
      connectionString: config.DATABASE_URL,
      max: 2,
      connectionTimeoutMillis: 5000,
    });
    pool.on("error", () => {
      // pg evicts broken idle clients; do not crash or log driver credentials.
      console.warn(
        "Database connection interrupted; reconnecting on next request.",
      );
    });
    try {
      return await createApp(
        new CaptureRepository(pool),
        config,
        async (owner) =>
          (await env.CAPTURE_LIMITER.limit({ key: owner })).success,
      ).fetch(request);
    } finally {
      ctx.waitUntil(pool.end());
    }
  },
};
