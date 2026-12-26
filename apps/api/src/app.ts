import { githubRoutes } from "./github-routes";
import { GithubRepository } from "../../../packages/db/src/github";
import type { GithubService } from "./github-service";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { Config } from "@monolith/config";
import {
  createCaptureSchema,
  isSearchText,
  collectionIdSchema,
  collectionRenameSchema,
  organizationPatchSchema,
  noteRelationshipReviewSchema,
  correctionSchema,
  noteEditSchema,
  type Session,
} from "@monolith/contracts";
import {
  CaptureRepository,
  ConflictError,
  NoteConflictError,
} from "@monolith/db";
import {
  LifecycleRepository,
  DeletedCaptureError,
  CorrectionConflictError,
} from "@monolith/db/lifecycle";
import { ExportRepository, ExportLimitError } from "@monolith/db/export";
import { createMarkdownArchive } from "./markdown-export";
import { SourceReadTimeoutError } from "@monolith/db/deadline";
import { graphRoutes } from "./graph-routes";
import { GraphRepository } from "@monolith/db/graph";
import { memoryRoutes } from "./memory-routes";
import type { IntelligenceServices } from "./intelligence";
import { RecallRepository } from "@monolith/db/recall";
import { queueHealth } from "@monolith/db/jobs";
import {
  OrganizationRepository,
  OrganizationConflictError,
} from "@monolith/db/organization";
import { authenticate } from "./auth";
import { getMonthlyModelUsage } from "@monolith/db/model";
import {
  NoteRelationshipConflictError,
  NoteRelationshipRepository,
} from "@monolith/db/note-relationships";
const cursorSchema = z.object({
  createdAt: z.iso.datetime(),
  id: z.uuid(),
  exact: z.boolean().optional(),
});
const contextualRecallQuery = z.strictObject({
  version: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number)
    .pipe(z.int().max(2147483646)),
  offset: z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .pipe(z.int().max(10000)),
});
type RequestAuthenticator = (request: Request) => Promise<Session | null>;
type AppConfig =
  Config | { APP_ORIGIN: string; authenticateRequest: RequestAuthenticator };

export function createApp(
  repository: CaptureRepository,
  config: AppConfig,
  allowWrite: (owner: string) => Promise<boolean> = async () => true,
  intelligence?: IntelligenceServices,
  github?: GithubService,
) {
  const lifecycle = new LifecycleRepository(repository.pool, {
    processingVersion: repository.options.processingVersion,
    readDeadline: repository.options.readDeadline,
  });
  const exporter = new ExportRepository(repository.pool);
  const noteRelationships = new NoteRelationshipRepository(
    repository.pool,
    repository.options.readDeadline,
  );
  const organization = new OrganizationRepository(
    repository.pool,
    repository.options.readDeadline,
  );
  const model = intelligence?.model;
  const organizationVersions = model
    ? [model.version, ...(model.compatibleVersions ?? [])]
    : repository.options.processingVersion
      ? [repository.options.processingVersion]
      : [];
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
    const user = await ("authenticateRequest" in config
      ? config.authenticateRequest(c.req.raw)
      : authenticate(c.req.raw, config));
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
    if (
      (!["GET", "HEAD"].includes(c.req.method) ||
        c.req.path === "/api/export" ||
        c.req.path === "/api/export/markdown") &&
      !(await allowWrite(user.id))
    ) {
      c.header("Retry-After", "60");
      return c.json(
        error("rate_limited", "Please wait a minute before trying again."),
        429,
      );
    }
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
  app.use(
    "/api/captures/*",
    bodyLimit({
      maxSize: 32768,
      onError: (c) =>
        c.json(
          error("too_large", "Keep interpretations under 10,000 characters."),
          413,
        ),
    }),
  );
  app.get("/api/submissions/:key", async (c) => {
    if (!z.uuid().safeParse(c.req.param("key")).success)
      return c.json(
        error("invalid_input", "Invalid submission identifier."),
        400,
      );
    return c.json({
      deleted: await lifecycle.submissionDeleted(
        c.get("user").id,
        c.req.param("key"),
      ),
    });
  });
  app.get("/api/intelligence/budget", async (c) => {
    if (!("authenticateRequest" in config)) return c.notFound();
    return c.json(await getMonthlyModelUsage(repository.pool));
  });
  app.get("/api/export", async (c) => {
    const output = await exporter.snapshot(c.get("user").id);
    c.header("Content-Type", "application/json; charset=utf-8");
    c.header(
      "Content-Disposition",
      'attachment; filename="monolith-memories-v1.json"',
    );
    return c.body(output);
  });
  app.get("/api/export/markdown", async (c) => {
    const archive = createMarkdownArchive(
      await exporter.markdownSnapshot(c.get("user").id),
    );
    c.header("Content-Type", "application/zip");
    c.header(
      "Content-Disposition",
      'attachment; filename="monolith-notes.zip"',
    );
    c.header("Content-Length", String(archive.byteLength));
    return c.body(archive);
  });
  app.get("/api/captures/:id/deletion", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success)
      return c.json(error("not_found", "Capture not found."), 404);
    return c.json({
      deleted: await lifecycle.captureDeleted(c.get("user").id, id.data),
    });
  });
  app.delete("/api/captures/:id", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Capture not found."), 404);
    const receipt = await lifecycle.delete(c.get("user").id, c.req.param("id"));
    return receipt
      ? c.json(receipt)
      : c.json(error("not_found", "Capture not found."), 404);
  });
  const noteVersion = z.coerce.number().int().min(0).max(2147483647);
  app.get("/api/captures/:id/revisions", async (c) => {
    const before = noteVersion.safeParse(c.req.query("before") ?? 2147483647);
    if (!z.uuid().safeParse(c.req.param("id")).success || !before.success)
      return c.json(
        error("invalid_input", "Invalid note or revision cursor."),
        400,
      );
    const result = await repository.revisions(
      c.get("user").id,
      c.req.param("id"),
      before.data,
    );
    return result
      ? c.json(result)
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.get("/api/captures/:id/revisions/:version", async (c) => {
    const version = noteVersion.safeParse(c.req.param("version"));
    if (!z.uuid().safeParse(c.req.param("id")).success || !version.success)
      return c.json(error("invalid_input", "Invalid note revision."), 400);
    const revision = await repository.revision(
      c.get("user").id,
      c.req.param("id"),
      version.data,
    );
    return revision
      ? c.json({ revision })
      : c.json(error("not_found", "Note revision not found."), 404);
  });
  app.post("/api/captures/:id/revisions", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Note not found."), 404);
    if (!c.req.header("Content-Type")?.startsWith("application/json"))
      return c.json(error("invalid_input", "Send a JSON note revision."), 400);
    const input = noteEditSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!input.success)
      return c.json(
        error("invalid_input", "Enter a note of up to 10,000 characters."),
        400,
      );
    const revision = await repository.revise(
      c.get("user").id,
      c.req.param("id"),
      input.data,
    );
    return revision
      ? c.json({ revision })
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.get("/api/captures/:id/corrections", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Capture not found."), 404);
    let before: number | undefined;
    if (c.req.query("before") !== undefined) {
      const parsed = z.coerce
        .number()
        .int()
        .positive()
        .max(2147483647)
        .safeParse(c.req.query("before"));
      if (!parsed.success)
        return c.json(error("invalid_input", "Invalid history cursor."), 400);
      before = parsed.data;
    }
    const history = await lifecycle.history(
      c.get("user").id,
      c.req.param("id"),
      before,
    );
    return history
      ? c.json(history)
      : c.json(error("not_found", "Capture not found."), 404);
  });
  app.post("/api/captures/:id/corrections", async (c) => {
    if (!z.uuid().safeParse(c.req.param("id")).success)
      return c.json(error("not_found", "Capture not found."), 404);
    if (!c.req.header("Content-Type")?.startsWith("application/json"))
      return c.json(error("invalid_input", "Send a JSON interpretation."), 400);
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json(error("invalid_input", "Invalid interpretation."), 400);
    }
    const parsed = correctionSchema.safeParse(raw);
    if (!parsed.success)
      return c.json(
        error(
          "invalid_input",
          "Use an interpretation up to 10,000 characters and a valid version.",
        ),
        400,
      );
    const correction = await lifecycle.correct(
      c.get("user").id,
      c.req.param("id"),
      parsed.data,
    );
    return correction
      ? c.json({ correction }, 201)
      : c.json(error("not_found", "Capture not found."), 404);
  });
  app.get("/api/session", (c) => c.json(c.get("user")));
  app.post("/api/captures", async (c) => {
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
  app.get("/api/collections", async (c) => {
    const cursor = collectionIdSchema
      .optional()
      .safeParse(c.req.query("cursor"));
    if (!cursor.success)
      return c.json(error("invalid_input", "Invalid collections page."), 400);
    return c.json(
      await organization.collections(c.get("user").id, cursor.data ?? null),
    );
  });
  app.patch("/api/collections/:id", async (c) => {
    const id = collectionIdSchema.safeParse(c.req.param("id"));
    const input = collectionRenameSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    // Dates record when notes were captured and keep their own names.
    if (!id.success || id.data.startsWith("date:") || !input.success)
      return c.json(
        error("invalid_input", "Use a name of up to 64 characters."),
        400,
      );
    return (await organization.rename(
      c.get("user").id,
      id.data,
      input.data.name,
    ))
      ? c.json({ renamed: true })
      : c.json(error("not_found", "Collection not found."), 404);
  });
  app.get("/api/captures/:id/relationships", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const result =
      id.success && (await noteRelationships.get(c.get("user").id, id.data));
    return result
      ? c.json(result)
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.get("/api/captures/:id/contextual-recall", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json(error("not_found", "Note not found."), 404);
    const context = contextualRecallQuery.safeParse(c.req.query());
    if (!context.success)
      return c.json(error("invalid_input", "Invalid writing context."), 400);
    const result = await noteRelationships.contextualRecall(
      c.get("user").id,
      id.data,
      context.data.version,
      context.data.offset,
      model ? organizationVersions : [],
    );
    return result
      ? c.json(result)
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.get("/api/captures/:id/relationships/rejected", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json(error("not_found", "Note not found."), 404);
    const cursor = z.uuid().optional().safeParse(c.req.query("cursor"));
    if (!cursor.success)
      return c.json(
        error("invalid_input", "Invalid rejected relationships page."),
        400,
      );
    const result = await noteRelationships.getRejected(
      c.get("user").id,
      id.data,
      cursor.data ?? null,
    );
    return result
      ? c.json(result)
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.patch("/api/captures/:id/relationships/:relationshipId", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const relationship = z.uuid().safeParse(c.req.param("relationshipId"));
    if (!id.success || !relationship.success)
      return c.json(error("not_found", "Connection not found."), 404);
    if (!c.req.header("Content-Type")?.startsWith("application/json"))
      return c.json(
        error("invalid_input", "Send a JSON connection decision."),
        400,
      );
    const input = noteRelationshipReviewSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!input.success)
      return c.json(
        error("invalid_input", "Invalid connection decision."),
        400,
      );
    const review = await noteRelationships.review(
      c.get("user").id,
      id.data,
      relationship.data,
      input.data,
    );
    return review
      ? c.json({ review })
      : c.json(error("not_found", "Connection not found."), 404);
  });
  app.get("/api/captures/:id/organization", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    const result =
      id.success &&
      (await organization.get(c.get("user").id, id.data, organizationVersions));
    return result
      ? c.json({ organization: result })
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.patch("/api/captures/:id/organization", async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json(error("not_found", "Note not found."), 404);
    if (!c.req.header("Content-Type")?.startsWith("application/json"))
      return c.json(
        error("invalid_input", "Send JSON note organization changes."),
        400,
      );
    const input = organizationPatchSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!input.success)
      return c.json(
        error(
          "invalid_input",
          "Use a title of up to 120 characters and up to five tags of 48 characters each.",
        ),
        400,
      );
    const result = await organization.patch(
      c.get("user").id,
      id.data,
      input.data,
      organizationVersions,
    );
    return result
      ? c.json({ organization: result })
      : c.json(error("not_found", "Note not found."), 404);
  });
  app.get("/api/captures", async (c) => {
    const q = c.req.query("q") ?? "";
    if (!isSearchText(q, 500))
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
    const collection = collectionIdSchema
      .optional()
      .safeParse(c.req.query("collection"));
    if (!collection.success)
      return c.json(error("invalid_input", "Invalid collection."), 400);
    const rows = await repository.list(
      c.get("user").id,
      q,
      cursor,
      collection.data,
    );
    const captures = rows.slice(0, 30);
    const last = captures.at(-1);
    return c.json({
      captures,
      retrieval: "basic-keyword",
      nextCursor:
        rows.length > 30 && last
          ? btoa(
              JSON.stringify({
                createdAt: last.updatedAt ?? last.createdAt,
                id: last.id,
                exact: last.exactMatch,
              }),
            )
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
  app.route(
    "/api",
    memoryRoutes(
      intelligence ?? {
        model: null,
        processing: null,
        recall: new RecallRepository(repository.pool, null),
        queueHealth: (owner) => queueHealth(repository.pool, owner),
      },
    ),
  );
  app.route(
    "/api",
    graphRoutes(
      new GraphRepository(
        repository.pool,
        intelligence?.model?.mode ?? "disabled",
      ),
    ),
  );
  app.route(
    "/api",
    githubRoutes(
      new GithubRepository(repository.pool),
      github,
      repository.options.processingVersion,
    ),
  );
  app.onError((err, c) => {
    const domain = err as Error & { code?: string };
    if (domain.message === "request_key_conflict")
      return c.json(
        error(
          "processing_conflict",
          "This processing request belongs to another thought.",
        ),
        409,
      );
    if (domain.name === "MemoryReviewConflictError")
      return c.json(
        error(
          "review_conflict",
          "This interpretation changed. Reload it before reviewing again.",
        ),
        409,
      );
    if (
      ["budget_exceeded", "model_quota_exceeded"].includes(
        domain.code ?? domain.message,
      )
    )
      return c.json(
        error(
          "model_budget",
          "The model usage limit has been reached. Your saved memories are unchanged.",
        ),
        429,
      );
    if (
      [
        "model_timeout",
        "provider_unavailable",
        "invalid_model_response",
        "invalid_embedding",
        "invalid_provenance",
      ].includes(domain.code ?? domain.message)
    )
      return c.json(
        error(
          "model_unavailable",
          "Memory processing is temporarily unavailable. Your sources are unchanged; please retry.",
        ),
        503,
      );
    if (err instanceof DeletedCaptureError)
      return c.json(
        error(
          "capture_deleted",
          "This thought was deleted. Its original submission cannot be saved again.",
        ),
        410,
      );
    if (err instanceof NoteRelationshipConflictError)
      return c.json(
        error(
          "relationship_conflict",
          "This connection changed. Review the latest passages and try again.",
        ),
        409,
      );
    if (err instanceof OrganizationConflictError)
      return c.json(
        error(
          "organization_conflict",
          "Note organization changed. Reload it before applying your changes.",
        ),
        409,
      );
    if (err instanceof NoteConflictError)
      return c.json(
        error(
          "note_conflict",
          "This note changed in another session. Review the latest version before continuing.",
        ),
        409,
      );
    if (err instanceof CorrectionConflictError)
      return c.json(
        error(
          "correction_conflict",
          "The interpretation changed in another session. Review the latest version before saving.",
        ),
        409,
      );
    if (err instanceof SourceReadTimeoutError)
      return c.json(
        error(
          "source_timeout",
          "Reading this took too long. Your saved memories are unchanged; please try again.",
        ),
        503,
      );
    if (err instanceof ExportLimitError)
      return c.json(
        error(
          "export_limit",
          "Export exceeds the current size or time limit. No file was created. Contact your operator for a secure export.",
        ),
        413,
      );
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
        c.req.method === "POST" && c.req.path === "/api/captures"
          ? "Could not reach your memory. Your text is safe here; please retry."
          : "Could not complete this request. Please retry.",
      ),
      503,
    );
  });
  return app;
}
