import { createRemoteJWKSet, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";
import type { Config } from "@monolith/config";
import type { Session } from "@monolith/contracts";
const keySets = new Map<string, JWTVerifyGetKey>();
export async function authenticate(
  request: Request,
  config: Config,
  testKeys?: JWTVerifyGetKey,
): Promise<Session | null> {
  if (config.AUTH_MODE === "development") {
    // Defense in depth: never accept dev identity over a remotely addressed API.
    if (
      config.NODE_ENV === "production" ||
      !["localhost", "127.0.0.1"].includes(new URL(request.url).hostname)
    )
      return null;
    return { id: config.DEV_USER_ID!, mode: "development" };
  }
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return null;
  try {
    const issuer = config.ACCESS_ISSUER!;
    let keys = testKeys ?? keySets.get(issuer);
    if (!keys) {
      keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
      keySets.set(issuer, keys);
    }
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: config.ACCESS_AUDIENCE,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp", "iat"],
    });
    if (!payload.sub || payload.sub !== config.ACCESS_SUBJECT) return null;
    return { id: payload.sub, mode: "access" };
  } catch {
    return null;
  }
}
