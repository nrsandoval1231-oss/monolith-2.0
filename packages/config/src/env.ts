import { z } from "zod";
const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]),
    AUTH_MODE: z.enum(["development", "access"]),
    DATABASE_URL: z
      .string()
      .url()
      .refine((x) => /^postgres(ql)?:/.test(x)),
    APP_ORIGIN: z
      .string()
      .url()
      .refine((x) => new URL(x).origin === x),
    DEV_USER_ID: z.string().min(1).max(200).optional(),
    ACCESS_ISSUER: z.string().url().optional(),
    ACCESS_AUDIENCE: z.string().min(1).optional(),
    ACCESS_SUBJECT: z.string().min(1).optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    if (
      v.AUTH_MODE === "development" &&
      (v.NODE_ENV === "production" ||
        !v.DEV_USER_ID ||
        !["localhost", "127.0.0.1"].includes(new URL(v.APP_ORIGIN).hostname))
    )
      issue(
        "Development authentication requires a local development origin and explicit user",
      );
    if (
      v.AUTH_MODE === "access" &&
      (!v.ACCESS_ISSUER ||
        !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(
          v.ACCESS_ISSUER,
        ) ||
        !v.ACCESS_AUDIENCE ||
        !v.ACCESS_SUBJECT)
    )
      issue(
        "Access requires a valid team issuer, audience and allowed subject",
      );
    if (v.NODE_ENV === "production" && !v.APP_ORIGIN.startsWith("https://"))
      issue("Production origin requires HTTPS");
  });
export type Config = z.infer<typeof schema>;
export function parseConfig(env: unknown): Config {
  return schema.parse(env);
}
