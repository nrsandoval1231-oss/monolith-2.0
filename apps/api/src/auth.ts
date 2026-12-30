import { createHash, timingSafeEqual } from "node:crypto";
import { type Config, isLoopback } from "@monolith/config";
import type { Session } from "@monolith/contracts";

export async function authenticate(
  request: Request,
  config: Config,
): Promise<Session | null> {
  // Check the addressed API separately from the configured browser origin.
  if (
    !["development", "test"].includes(config.NODE_ENV) ||
    config.AUTH_MODE !== "development" ||
    !config.DEV_USER_ID?.trim() ||
    !isLoopback(new URL(request.url))
  )
    return null;
  return { id: config.DEV_USER_ID, mode: "development" };
}

// The personal server also requires the enrolled device and login at its gate.
export function ownerAuthenticator(ownerId: string, ownerSecret: string) {
  if (!ownerId.trim())
    throw new Error("Personal runtime requires PERSONAL_OWNER_ID");
  if (ownerSecret.length < 32)
    throw new Error(
      "Personal owner secret must contain at least 32 characters",
    );
  const ownerDigest = createHash("sha256").update(ownerSecret).digest();
  return async (request: Request): Promise<Session | null> => {
    const authorization = request.headers.get("authorization") ?? "";
    const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(authorization);
    if (!match) return null;
    let decoded: string;
    try {
      decoded = Buffer.from(match[1], "base64").toString("utf8");
    } catch {
      return null;
    }
    const separator = decoded.indexOf(":");
    if (separator < 0 || decoded.slice(0, separator) !== "owner") return null;
    const submitted = createHash("sha256")
      .update(decoded.slice(separator + 1))
      .digest();
    if (!timingSafeEqual(ownerDigest, submitted)) return null;
    return { id: ownerId, mode: "personal" };
  };
}
