import { expect, test } from "vitest";
import { parseConfig } from "@monolith/config";
import { authenticate, ownerAuthenticator } from "../apps/api/src/auth";

const local = parseConfig({
  NODE_ENV: "development",
  AUTH_MODE: "development",
  DEV_USER_ID: "alice",
  APP_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://unused/db",
});

test("development requires a local origin, explicit owner and nonproduction mode", () => {
  for (const invalid of [
    { NODE_ENV: "production" },
    { AUTH_MODE: "personal" },
    { AUTH_MODE: undefined },
    { DEV_USER_ID: undefined },
    { DEV_USER_ID: " " },
    { APP_ORIGIN: "https://memory.example" },
    { APP_ORIGIN: "http://localhost:5173/notes" },
    { APP_ORIGIN: "ftp://localhost" },
    { APP_ORIGIN: "invalid" },
  ])
    expect(() => parseConfig({ ...local, ...invalid })).toThrow();
});

test("development identity is local and independent of client headers", async () => {
  const request = (host: string) =>
    new Request(`http://${host}/api/session`, {
      headers: { "X-User-Id": "bob" },
    });
  for (const host of ["localhost", "127.0.0.1:8787"])
    expect(await authenticate(request(host), local)).toEqual({
      id: "alice",
      mode: "development",
    });
  expect(await authenticate(request("memory.example"), local)).toBeNull();
  // A caller that skipped environment parsing must still fail closed.
  const production = { ...local, NODE_ENV: "production" };
  expect(
    await authenticate(request("localhost"), production as typeof local),
  ).toBeNull();
});

test("personal authentication requires the owner login and secret", async () => {
  const secret = "synthetic-owner-secret-for-tests-only";
  const auth = ownerAuthenticator("alice", secret);
  const request = (authorization: string) =>
    new Request("https://memory.example/api/session", {
      headers: { authorization, "X-User-Id": "bob" },
    });
  const basic = (credentials: string) =>
    "Basic " + Buffer.from(credentials).toString("base64");
  for (const invalid of [
    "",
    "Basic malformed!",
    basic("owner"),
    basic("owner:wrong"),
    basic("bob:" + secret),
    "Bearer " + secret,
  ])
    expect(await auth(request(invalid))).toBeNull();
  expect(await auth(request(basic("owner:" + secret)))).toEqual({
    id: "alice",
    mode: "personal",
  });
  expect(() => ownerAuthenticator("", secret)).toThrow();
  expect(() => ownerAuthenticator("alice", "short")).toThrow();
});
