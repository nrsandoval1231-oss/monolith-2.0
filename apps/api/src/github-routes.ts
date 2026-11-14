import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Session } from "@monolith/contracts";
import { GithubRepository } from "../../../packages/db/src/github";
import { GithubService } from "./github-service";
import {
  RecallRepository,
  eligibleSql,
  sourceFields,
  sourceJoin,
  evidence,
} from "../../../packages/db/src/recall";
const id = z.string().regex(/^\d{1,20}$/);
export function githubRoutes(
  db: GithubRepository,
  service?: GithubService,
  processingVersion?: string,
) {
  const app = new Hono<{ Variables: { user: Session } }>();
  const fail = (c: any, code: string, status = 400) =>
    c.json(
      {
        error: {
          code,
          message:
            code === "github_import_gate"
              ? "Repository content import is gated until security and retention checks are approved."
              : code === "github_disabled"
                ? "GitHub is not configured yet."
                : code === "github_installation_missing"
                  ? "Install the read-only GitHub App on your personal account’s selected repositories, then connect again. Organization installations are not supported in Phase 1."
                  : "The GitHub request could not complete. Check the connection or retry.",
        },
      },
      status,
    );
  // Mounted at /api: scope to GitHub paths so these never run for unrelated /api routes.
  app.use(
    "/github/*",
    bodyLimit({ maxSize: 4096, onError: (c) => fail(c, "too_large", 413) }),
  );
  app.use("/github/*", async (c, next) => {
    if (
      c.req.method === "POST" &&
      !c.req.header("Content-Type")?.startsWith("application/json")
    )
      return fail(c, "invalid_input");
    await next();
  });
  app.onError((e, c) =>
    fail(
      c,
      e instanceof Error && e.message.startsWith("github_")
        ? e.message
        : "github_unavailable",
      e.message === "github_import_gate" ? 409 : 400,
    ),
  );
  app.get("/github/status", async (c) => {
    const owner = c.get("user").id;
    const repositories = await db.repositories(owner);
    const runs = (
      await db.pool.query(
        "SELECT DISTINCT ON(repository_id) id,repository_id,status,calls,entries,imported,bytes,error_code,available_at FROM github_sync_runs WHERE owner_id=$1 ORDER BY repository_id,created_at DESC LIMIT 5",
        [owner],
      )
    ).rows;
    return c.json({
      enabled: !!service,
      importApproved: service?.settings.approved ?? false,
      installUrl: service?.settings.slug
        ? `https://github.com/apps/${service.settings.slug}/installations/new`
        : null,
      connections: await db.connections(owner),
      repositories,
      runs,
    });
  });
  app.post("/github/connect", async (c) =>
    service
      ? c.json({ url: await service.startConnection(c.get("user").id) })
      : fail(c, "github_disabled", 409),
  );
  app.get("/github/callback", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    const state = z.uuid().safeParse(c.req.query("state")),
      code = z.string().min(1).max(512).safeParse(c.req.query("code"));
    if (!state.success || !code.success) return fail(c, "github_auth_state");
    await service.callback(c.get("user").id, state.data, code.data);
    return c.redirect("/?github=connected", 303);
  });
  app.get("/github/discover", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    const installation = id.safeParse(c.req.query("installationId")),
      page = z.coerce
        .number()
        .int()
        .min(1)
        .max(50)
        .safeParse(c.req.query("page") ?? 1);
    if (!installation.success || !page.success) return fail(c, "invalid_input");
    return c.json(
      await service.discover(c.get("user").id, installation.data, page.data),
    );
  });
  app.post("/github/select", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    const p = z
      .strictObject({ installationId: id, repositoryId: id })
      .safeParse(await c.req.json());
    if (!p.success) return fail(c, "invalid_input");
    await service.select(
      c.get("user").id,
      p.data.installationId,
      p.data.repositoryId,
    );
    return c.json({ selected: true });
  });
  app.post("/github/sync", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    if (!service.settings.approved) return fail(c, "github_import_gate", 409);
    const p = z
      .strictObject({ repositoryId: id, idempotencyKey: z.uuid() })
      .safeParse(await c.req.json());
    if (!p.success) return fail(c, "invalid_input");
    const r = await db.start(
      c.get("user").id,
      p.data.repositoryId,
      p.data.idempotencyKey,
    );
    return c.json(
      await service.sync(c.get("user").id, r.id, processingVersion),
    );
  });
  app.get("/github/runs/:id", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return fail(c, "invalid_input");
    return c.json(await service.status(c.get("user").id, c.req.param("id")));
  });
  app.post("/github/runs/:id/step", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return fail(c, "invalid_input");
    return c.json(
      await service.sync(
        c.get("user").id,
        c.req.param("id"),
        processingVersion,
      ),
    );
  });
  app.post("/github/runs/:id/retry", async (c) => {
    if (!service) return fail(c, "github_disabled", 409);
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return fail(c, "invalid_input");
    await service.retry(c.get("user").id, c.req.param("id"));
    return c.json(
      await service.sync(
        c.get("user").id,
        c.req.param("id"),
        processingVersion,
      ),
    );
  });
  app.post("/github/disconnect", async (c) => {
    await db.disconnect(c.get("user").id);
    return c.json({ disconnected: true, knowledgeRetained: true });
  });
  app.delete("/github/repositories/:id", async (c) => {
    if (!id.safeParse(c.req.param("id")).success)
      return fail(c, "invalid_input");
    return c.json(await db.remove(c.get("user").id, c.req.param("id")));
  });
  app.get("/github/repositories/:id", async (c) => {
    if (!id.safeParse(c.req.param("id")).success)
      return fail(c, "invalid_input");
    const owner = c.get("user").id;
    const before = c.req.query("before");
    if (before && !z.uuid().safeParse(before).success)
      return fail(c, "invalid_input");
    const profile = await db.profile(owner, c.req.param("id"), before);
    if (!profile) return fail(c, "not_found", 404);
    const rows = (
      await db.pool.query(
        `SELECT ${sourceFields} FROM memories m ${sourceJoin} WHERE m.owner_id=$1 AND ${eligibleSql} AND EXISTS(SELECT 1 FROM github_versions gv WHERE gv.owner_id=m.owner_id AND gv.capture_id=m.capture_id AND gv.repository_id=$2) ORDER BY m.created_at DESC LIMIT 160`,
        [owner, c.req.param("id")],
      )
    ).rows;
    const memories = [];
    for (const row of rows) {
      const m = await evidence(row);
      if (m && m.reviewState !== "rejected") memories.push(m);
    }
    return c.json({ ...profile, memories, verified: false });
  });
  return app;
}
