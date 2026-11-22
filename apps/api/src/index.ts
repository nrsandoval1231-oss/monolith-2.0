import { requestLog } from "./request-log";
import { GithubRepository } from "../../../packages/db/src/github";
import { GithubService, githubSettings } from "./github-service";
import { Pool } from "pg";
import { parseConfig } from "@monolith/config";
import { CaptureRepository } from "@monolith/db";
import { createIntelligence } from "./intelligence";
import { createApp } from "./app";
import { withReleaseRevision } from "./release";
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
    const modelEnv = Object.fromEntries(
      Object.entries(env).filter(([, value]) => typeof value === "string"),
    ) as Record<string, string>;
    const intelligence = createIntelligence(pool, {
      ...modelEnv,
      NODE_ENV: "production",
    });
    const gs = githubSettings(env, config.APP_ORIGIN);
    const startedAt = Date.now();
    try {
      const response = await createApp(
        new CaptureRepository(pool, {
          processingVersion: intelligence.model?.version,
        }),
        config,
        async (owner) =>
          (await env.CAPTURE_LIMITER.limit({ key: owner })).success,
        intelligence,
        gs ? new GithubService(new GithubRepository(pool), gs) : undefined,
      ).fetch(request);
      console.log(requestLog(request, response.status, startedAt));
      return withReleaseRevision(response, request, env.RELEASE_SHA);
    } catch (failure) {
      console.error(requestLog(request, 500, startedAt, failure));
      throw failure;
    } finally {
      ctx.waitUntil(pool.end());
    }
  },
};
