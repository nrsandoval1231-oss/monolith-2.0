import { afterEach, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pool } from "pg";
import { sha256 } from "./corpus";
import { localModels } from "./models";
import { preflight } from "./preflight";

let dir: string;
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

function fixture(fault = "") {
  dir = mkdtempSync(join(tmpdir(), "preflight-"));
  for (const role of ["READER", "JUDGE"]) {
    const file = join(dir, role);
    writeFileSync(file, role);
    vi.stubEnv(`LME_${role}_ARTIFACT`, file);
    vi.stubEnv(`LME_${role}_MODEL`, role);
    vi.stubEnv(`LME_${role}_REVISION`, "sha256:" + sha256(role));
    vi.stubEnv(
      `LME_${role}_URL`,
      `http://127.0.0.1:${role === "READER" ? 5001 : 5002}/v1`,
    );
  }
  const query = vi.fn(async (sql: string) => {
    if (sql.startsWith("INSERT INTO users") && !fault)
      return { rows: [], rowCount: 0 };
    if (sql.startsWith("SELECT id FROM model_usage"))
      return {
        rows: fault ? [] : [{ id: "prior" }],
        rowCount: sql.includes("completed")
          ? fault === "usage"
            ? 2
            : 3
          : fault
            ? 0
            : 1,
      };
    if (sql.includes("float tokens")) return { rows: [{ tokens: 0, cost: 0 }] };
    return { rows: [], rowCount: 1 };
  });
  const pool = {
    query,
    connect: async () => ({ query, release: vi.fn() }),
  } as unknown as Pool;
  const transport = vi.fn(async (url: string, options: RequestInit) => {
    const model = url.includes("5001") ? "READER" : "JUDGE";
    if (url.endsWith("/models"))
      return Response.json({
        data: [{ id: fault === "listing" ? "unknown" : model }],
      });
    const req = JSON.parse(String(options.body));
    const prompt = req.messages[1].content;
    let content: string;
    if (model === "READER") {
      if (
        req.response_format.json_schema.name !== "note_answer" ||
        !req.response_format.json_schema.strict
      )
        throw new Error();
      content = JSON.stringify(
        prompt.includes("door cost?") && fault !== "refusal"
          ? { disposition: "unknown", claims: [], missing: ["cost"] }
          : {
              disposition: "answered",
              claims: [
                {
                  text: "The studio door is turquoise.",
                  cites: [fault === "citation" ? 2 : 1],
                  calc: "",
                },
              ],
              missing: [],
            },
      );
    } else {
      const data = JSON.parse(prompt);
      const ok =
        fault === "judge" ||
        !(data.response ?? data.claims[0].claim).includes("orange");
      content = data.claims
        ? JSON.stringify({ supported: [ok] })
        : ok
          ? "yes"
          : "no";
    }
    return Response.json({
      model,
      choices: [{ finish_reason: "stop", message: { content } }],
      usage: {
        prompt_tokens:
          prompt.length > 40000 && fault !== "context" ? 11000 : 1300,
        completion_tokens: 40,
      },
    });
  });
  vi.stubGlobal("fetch", transport);
  const local = localModels(pool);
  return {
    query,
    transport,
    local,
    run: () => preflight(pool, local, "fixture"),
  };
}

test("local adapters exercise structured reading, citations, abstention, long context and independent grading", async () => {
  const { run, query, transport } = fixture();
  const result = await run();
  expect(result.controls.longBytes).toBeGreaterThan(46000);
  expect(result.judgeCalls.map((c) => c.supported)).toEqual([[true], [false]]);
  expect(transport).toHaveBeenCalledTimes(9);
  for (const [url, options] of transport.mock.calls) {
    expect(new URL(url).hostname).toBe("127.0.0.1");
    expect(["error", "manual"]).toContain(options.redirect);
    expect(new Headers(options.headers).has("Authorization")).toBe(false);
  }
  expect(query).not.toHaveBeenCalledWith("DELETE FROM users WHERE id=$1", [
    "fixture",
  ]);
  expect(JSON.stringify(result)).not.toContain(dir);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("DELETE FROM model_usage"),
    ["fixture", ["prior"]],
  );
});
test.each(["citation", "refusal", "context", "judge", "usage"])(
  "rejects failed %s control and cleans fixture",
  async (fault) => {
    const { run, query } = fixture(fault);
    await expect(run()).rejects.toThrow(/preflight failed/);
    expect(query).toHaveBeenCalledWith("DELETE FROM users WHERE id=$1", [
      "fixture",
    ]);
  },
);
test("rejects incorrect hashes or shared artifacts before connecting", async () => {
  const { run, transport, local } = fixture();
  writeFileSync(join(dir, "READER"), "changed");
  await expect(run()).rejects.toThrow(
    "Local inference preflight failed at reader artifact",
  );
  local.readerSettings.revision = local.judgeSettings.revision;
  await expect(run()).rejects.toThrow("independent identities");
  expect(transport).not.toHaveBeenCalled();
});
test("requires advertised identity before completions", async () => {
  const { run, transport } = fixture("listing");
  await expect(run()).rejects.toThrow("reader model listing");
  expect(transport).toHaveBeenCalledTimes(1);
});
test("rejects non-local and credential-bearing endpoints without contact", async () => {
  const { transport, local, run } = fixture();
  for (const endpoint of [
    "https://example.invalid/v1",
    "http://token@127.0.0.1/v1",
    "http://127.0.0.1/v1?key=token",
  ]) {
    local.judgeSettings.base = endpoint;
    await expect(run()).rejects.toThrow(
      "Local inference preflight failed at independent identities",
    );
  }
  expect(transport).not.toHaveBeenCalled();
});
