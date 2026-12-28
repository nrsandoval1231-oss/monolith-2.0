import { Hono } from "hono";
import { z } from "zod";
import type { Session } from "@monolith/contracts";
import { GraphRepository, graphKinds } from "@monolith/db/graph";
const querySchema = z
  .strictObject({
    scope: z.literal("universe").optional(),
    repositoryIds: z
      .string()
      .transform((value) => value.split(","))
      .pipe(
        z
          .array(z.string().regex(/^\d{1,20}$/))
          .min(1)
          .max(5),
      )
      .optional(),
    cluster: z.enum([...graphKinds, "captures"]).optional(),
    focus: z
      .uuid()
      .transform((value) => value.toLowerCase())
      .optional(),
    ids: z
      .string()
      .transform((value) => value.split(","))
      .pipe(
        z
          .array(z.uuid().transform((value) => value.toLowerCase()))
          .min(1)
          .max(20)
          .refine((ids) => new Set(ids).size === ids.length),
      )
      .optional(),
  })
  .refine((input) => !(input.focus && input.ids));
export function graphRoutes(repository: GraphRepository) {
  const app = new Hono<{ Variables: { user: Session } }>();
  app.get("/graph", async (c) => {
    const parsed = querySchema.safeParse(c.req.query());
    if (!parsed.success)
      return c.json(
        {
          error: {
            code: "invalid_input",
            message: "Choose a valid memory group or source.",
          },
        },
        400,
      );
    const result = await repository.projection(c.get("user").id, parsed.data);
    return result
      ? c.json(result)
      : c.json(
          { error: { code: "not_found", message: "Memory not found." } },
          404,
        );
  });
  return app;
}
