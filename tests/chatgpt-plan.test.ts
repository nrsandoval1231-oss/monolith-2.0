import { Hono } from "hono";
import { expect, test, vi } from "vitest";
import type { Session } from "@monolith/contracts";
import { planRoutes } from "../apps/api/src/chatgpt-plan";

function setup(mode: Session["mode"] = "personal") {
  let sharing = false;
  const getSession = async () => ({
    sharing,
    status: sharing ? ("connected" as const) : ("disconnected" as const),
    profileId: "private",
  });
  const client = {
    getSession,
    signIn: vi.fn(async () => {
      sharing = true;
      return getSession();
    }),
    listModels: vi.fn(async () => [{ slug: "demo", displayName: "Demo" }]),
    streamResponse: vi.fn(async () => ({ text: "Synthetic answer" })),
    disconnect: vi.fn(async () => {
      sharing = false;
    }),
  };
  const app = new Hono<{ Variables: { user: Session } }>();
  app.use("*", async (c, next) => {
    c.set("user", { id: "sample", mode });
    await next();
  });
  const path = "/api/connections/chatgpt";
  app.route(
    path,
    planRoutes(async () => client),
  );
  const call = async (body?: object) =>
    await app.request(
      path,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {},
    );
  return { call, client };
}
const consent = { action: "connect", personalUse: true };
const request = {
  action: "ask",
  connection: crypto.randomUUID(),
  prompt: "Which day?",
  model: "demo",
};
test("plan use requires a personal session, explicit sign-in and sharing", async () => {
  const dev = setup("development");
  expect((await dev.call(consent)).status).toBe(404);
  expect(dev.client.signIn).not.toHaveBeenCalled();
  const { call, client } = setup();
  expect((await call({ action: "connect" })).status).toBe(400);
  expect((await call(request)).status).toBe(409);
  expect(client.streamResponse).not.toHaveBeenCalled();
  const { connection } = await (await call(consent)).json();
  const ask = { ...request, connection };
  expect(await (await call()).json()).toEqual({
    connection,
    available: true,
    connected: true,
    sharing: true,
  });
  expect(await (await call({ action: "models" })).json()).toEqual({
    models: [{ slug: "demo", displayName: "Demo" }],
  });
  expect((await call({ ...ask, prompt: "a".repeat(32001) })).status).toBe(400);
  expect(await (await call(ask)).json()).toEqual({ text: "Synthetic answer" });
  expect(client.streamResponse).toHaveBeenCalledWith(
    expect.objectContaining({ input: "Which day?", model: "demo" }),
  );
  await call({ action: "disconnect" });
  expect((await call(ask)).status).toBe(409);
});
test("provider exceptions do not expose sensitive error content or lock future questions", async () => {
  const { call, client } = setup();
  const { connection } = await (await call(consent)).json();
  const ask = { ...request, connection };
  client.streamResponse.mockRejectedValueOnce(
    new Error("sensitive user content"),
  );
  const result = await call(ask);
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain("sensitive");
  expect((await call(ask)).status).toBe(200);
});

test("another sign-in invalidates review and remote revocation failure clears the local session", async () => {
  const { call, client } = setup();
  const { connection } = await (await call(consent)).json();
  await call(consent);
  expect((await call({ ...request, connection })).status).toBe(409);
  expect(client.streamResponse).not.toHaveBeenCalled();
  const disconnect = client.disconnect.getMockImplementation()!;
  client.disconnect.mockImplementationOnce(async () => {
    await disconnect();
    throw { code: "revocation_failed", message: "hidden" };
  });
  expect(await (await call({ action: "disconnect" })).json()).toEqual({
    available: true,
    sharing: false,
    connected: false,
    revocationPending: true,
  });
});
