import { z } from "zod";

export function isLoopback(url: URL) {
  return (
    ["http:", "https:"].includes(url.protocol) &&
    ["localhost", "127.0.0.1"].includes(url.hostname)
  );
}

// Only the local API uses this schema. The personal server validates its own
// Tailscale origin and authenticates the owner independently.
const schema = z.object({
  NODE_ENV: z.enum(["development", "test"]),
  AUTH_MODE: z.literal("development"),
  DATABASE_URL: z
    .string()
    .url()
    .refine((x) => /^postgres(ql)?:/.test(x)),
  APP_ORIGIN: z.string().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.origin === value && isLoopback(url);
  }, "Development authentication requires an exact loopback origin"),
  DEV_USER_ID: z.string().trim().min(1).max(200),
});
export type Config = z.infer<typeof schema>;
export function parseConfig(env: unknown): Config {
  return schema.parse(env);
}
