import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Config } from "@monolith/config";
import { createCaptureSchema, type Session } from "@monolith/contracts";
import { CaptureRepository, ConflictError } from "@monolith/db";
import { authenticate } from "./auth";
const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });
export function createApp(
  repository: CaptureRepository,
  config: Config,
  allowWrite: (owner: string) => Promise<boolean> = async () => true,
) {
  const app = new Hono<{ Variables: { user: Session } }>();
  const error = (code: string, message: string) => ({
    error: { code, message },
  });
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    await next();
  });
  app.use("/api/*", async (c, next) => {
    const user = await authenticate(c.req.raw, config);
    if (!user)
      return c.json(
        error("unauthorized", "Sign in to access your memory."),
        401,
      );
    c.set("user", user);
    if (
      !["GET", "HEAD"].includes(c.req.method) &&
      c.req.header("Origin") !== config.APP_ORIGIN
    )
      return c.json(
        error("forbidden", "This request did not come from Monolith."),
        403,
      );
    await next();
  });
  app.use(
    "/api/captures",
    bodyLimit({
      maxSize: 32768,
      onError: (c) =>
        c.json(
          error(
            "too_large",
            "This capture is too large. Keep text under 10,000 characters.",
          ),
          413,
        ),
    }),
  );
  app.get("/api/session", (c) => c.json(c.get("user")));
  app.post("/api/captures", async (c) => {
    if (!(await allowWrite(c.get("user").id))) {
      c.header("Retry-After", "60");
      return c.json(
        error(
          "rate_limited",
          "A few too many thoughts at once. Your text is still here; retry in a minute.",
        ),
        429,
      );
    }
    if (!c.req.header("Content-Type")?.startsWith("application/json"))
      return c.json(error("invalid_input", "Send a JSON text capture."), 400);
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json(
        error(
          "invalid_input",
          "Invalid capture. Your text has not been saved.",
        ),
        400,
      );
    }
    const parsed = createCaptureSchema.safeParse(raw);
    if (!parsed.success)
      return c.json(
        error(
          "invalid_input",
          "Add a thought of up to 10,000 characters and a valid capture timestamp.",
        ),
        400,
      );
    const result = await repository.create(c.get("user").id, parsed.data);
    return c.json({ capture: result.capture }, result.created ? 201 : 200);
  });
  app.get("/api/captures", async (c) => {
    const q = c.req.query("q") ?? "";
    if (q.length > 500)
      return c.json(
        error("invalid_input", "Search is limited to 500 characters."),
        400,
      );
    let cursor: z.infer<typeof cursorSchema> | undefined;
    if (c.req.query("cursor")) {
      try {
        cursor = cursorSchema.parse(JSON.parse(atob(c.req.query("cursor")!)));
      } catch {
        return c.json(error("invalid_input", "Invalid page cursor."), 400);
      }
    }
    const rows = await repository.list(c.get("user").id, q, cursor);
    const captures = rows.slice(0, 30);
    const last = captures.at(-1);
    return c.json({
      captures,
      retrieval: "basic-keyword",
      nextCursor:
        rows.length > 30 && last
          ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id }))
          : null,
    });
  });
  app.get("/api/captures/:id", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Capture not found."), 404);
    const capture = await repository.get(c.get("user").id, c.req.param("id"));
    return capture
      ? c.json({ capture })
      : c.json(error("not_found", "Capture not found."), 404);
  });
  app.onError((err, c) => {
    if (err instanceof ConflictError)
      return c.json(
        error(
          "idempotency_conflict",
          "A different thought was already saved from this draft. Your text is still here.",
        ),
        409,
      );
    // Deliberately omit exception details: drivers can include SQL and personal data.
    return c.json(
      error(
        "storage_unavailable",
        "Could not reach your memory. Your text is safe here; please retry.",
      ),
      503,
    );
  });
  return app;
}
