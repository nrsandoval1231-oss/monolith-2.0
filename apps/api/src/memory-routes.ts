import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Session } from "@monolith/contracts";
import { localDay } from "@monolith/memory";
import type { IntelligenceServices } from "./intelligence";
function knownTimeZone(timeZone: string) {
  try {
    localDay(new Date(), timeZone);
    return true;
  } catch {
    return false;
  }
}
const questionSchema = z.strictObject({
  question: z.string().trim().min(1).max(500),
  // Optional previous question for follow-ups: a separate, weaker signal than the current question.
  context: z.string().trim().min(1).max(350).optional(),
  repositoryIds: z
    .array(z.string().regex(/^\d{1,20}$/))
    .max(5)
    .optional(),
  // Used by note answers to read relative words in notes; never stored or logged.
  // A zone this server does not know is as good as none: it never fails a question.
  timeZone: z
    .string()
    .max(64)
    .refine(knownTimeZone)
    .optional()
    .catch(undefined),
});
const requestSchema = z.strictObject({ idempotencyKey: z.uuid() });
const reviewSchema = z.strictObject({
  decision: z.enum(["accepted", "rejected", "active", "superseded"]),
  expectedVersion: z.number().int().min(0).max(2147483646),
  idempotencyKey: z.uuid(),
});
const connectionReviewSchema = z.strictObject({
  decision: z.enum(["suggested", "accepted", "rejected"]),
});
/** Bind bounded intelligence requests to the authenticated owner supplied by the parent API middleware. */
export function memoryRoutes(services: IntelligenceServices) {
  const app = new Hono<{ Variables: { user: Session } }>();
  const error = (code: string, message: string) => ({
    error: { code, message },
  });
  // Scoped to this router's own paths: mounted at /api, a "*" here would also wrap unknown and GitHub routes.
  const own = [
    "/intelligence/*",
    "/recall",
    "/captures/:id/intelligence",
    "/captures/:id/reprocess",
    "/memories/:id/review",
    "/connections/:id/review",
  ];
  for (const path of own) {
    app.use(
      path,
      bodyLimit({
        maxSize: 4096,
        onError: (c) =>
          c.json(error("too_large", "This memory request is too large."), 413),
      }),
    );
    // Same JSON-only contract as the capture routes; Origin checks remain the CSRF control.
    app.use(path, async (c, next) => {
      if (
        c.req.method === "POST" &&
        !c.req.header("Content-Type")?.startsWith("application/json")
      )
        return c.json(error("invalid_input", "Send a JSON request."), 400);
      await next();
    });
  }
  app.get("/intelligence/status", async (c) => {
    // Queue numbers are advisory: never let them hide the configured mode.
    const queue = await services
      .queueHealth(c.get("user").id)
      .catch(() => null);
    return c.json({
      mode: services.model?.mode ?? "disabled",
      processingEnabled: Boolean(services.processing),
      semanticRecall: Boolean(services.model),
      // Only when on: a written answer takes longer, and the browser then says which day it is.
      ...(services.noteRecall ? { noteAnswers: true } : {}),
      // The version this API stamps on new captures. The processor claims only versions it lists, so compare this with the
      // `version` in its `memory_worker_started` log line: they must match (infra/vps/README.md). Content-free.
      processingVersion: services.model?.version ?? null,
      queue,
    });
  });
  app.post("/recall", async (c) => {
    let input;
    try {
      input = questionSchema.safeParse(await c.req.json());
    } catch {
      return c.json(
        error("invalid_input", "Enter a question of up to 500 characters."),
        400,
      );
    }
    if (!input.success)
      return c.json(
        error("invalid_input", "Enter a question of up to 500 characters."),
        400,
      );
    const { question, repositoryIds, context, timeZone } = input.data;
    // Repository scoping exists only in memory recall.
    return c.json(
      services.noteRecall && !repositoryIds
        ? await services.noteRecall.recall(
            c.get("user").id,
            question,
            context,
            c.req.raw.signal,
            timeZone,
          )
        : await services.recall.recall(
            c.get("user").id,
            question,
            8,
            repositoryIds,
            context,
          ),
    );
  });
  app.get("/captures/:id/intelligence", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Capture not found."), 404);
    const detail = await services.recall.detail(
      c.get("user").id,
      c.req.param("id"),
    );
    return detail
      ? c.json(detail)
      : c.json(error("not_found", "Capture not found."), 404);
  });
  app.post("/captures/:id/reprocess", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Capture not found."), 404);
    if (!services.processing)
      return c.json(
        error("intelligence_disabled", "Memory processing is not configured."),
        409,
      );
    let input;
    try {
      input = requestSchema.safeParse(await c.req.json());
    } catch {
      return c.json(error("invalid_input", "Invalid processing request."), 400);
    }
    if (!input.success)
      return c.json(error("invalid_input", "Invalid processing request."), 400);
    const job = await services.processing.enqueue(
      c.get("user").id,
      c.req.param("id"),
      input.data.idempotencyKey,
    );
    // An explicit reprocess also lets a note the indexer gave up on be tried again.
    // Best effort: the job is queued, so this must not turn the request into an error.
    if (job)
      try {
        await services.retryIndex?.(c.get("user").id, c.req.param("id"));
      } catch {
        console.error(JSON.stringify({ event: "memory_retry_index_failed" }));
      }
    return job
      ? c.json({ job }, 202)
      : c.json(error("not_found", "Capture not found."), 404);
  });
  app.post("/memories/:id/review", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Interpretation not found."), 404);
    let input;
    try {
      input = reviewSchema.safeParse(await c.req.json());
    } catch {
      return c.json(error("invalid_input", "Invalid review."), 400);
    }
    if (!input.success)
      return c.json(error("invalid_input", "Invalid review."), 400);
    const review = await services.recall.review(
      c.get("user").id,
      c.req.param("id"),
      input.data,
    );
    return review
      ? c.json({ review }, 201)
      : c.json(error("not_found", "Interpretation not found."), 404);
  });
  app.post("/connections/:id/review", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Connection not found."), 404);
    let input;
    try {
      input = connectionReviewSchema.safeParse(await c.req.json());
    } catch {
      return c.json(error("invalid_input", "Invalid review."), 400);
    }
    if (!input.success)
      return c.json(error("invalid_input", "Invalid review."), 400);
    const connection = await services.recall.reviewConnection(
      c.get("user").id,
      c.req.param("id"),
      input.data.decision,
    );
    return connection
      ? c.json({ connection })
      : c.json(error("not_found", "Connection not found."), 404);
  });
  return app;
}
