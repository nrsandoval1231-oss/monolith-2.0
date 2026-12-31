import { test, expect, vi } from "vitest";
import { migrate } from "@monolith/db/migrate";
import { testPool } from "../db";
import { preflight } from "../longmemeval/preflight";
import { localModels } from "../longmemeval/models";
import { fileSha256 } from "../longmemeval/proof";
import { fileURLToPath } from "node:url";

// Keep PostgreSQL, reservations and both real adapters. Replace only the model transport.
test("synthetic preflight settles actual usage and cleans up its isolated owner", async () => {
  const pool = testPool();
  const owner = crypto.randomUUID();
  try {
    await migrate(pool);
    for (const [role, file] of [
      ["READER", "ledger.ts"],
      ["JUDGE", "reader.ts"],
    ]) {
      const path = fileURLToPath(
        new URL("./development/" + file, import.meta.url),
      );
      vi.stubEnv("LME_" + role + "_ARTIFACT", path);
      vi.stubEnv(
        "LME_" + role + "_REVISION",
        "sha256:" + (await fileSha256(path)),
      );
      vi.stubEnv("LME_" + role + "_URL", "http://127.0.0.1:5011/v1");
      vi.stubEnv("LME_" + role + "_MODEL", role);
    }
    const answers = [
      {
        disposition: "answered",
        claims: [
          { text: "The studio door is turquoise.", cites: [1], calc: "" },
        ],
        missing: [],
      },
      { disposition: "unknown", claims: [], missing: ["cost"] },
    ];
    const replies = [
      answers[0],
      answers[1],
      answers[0],
      "yes",
      { supported: [true] },
      "no",
      { supported: [false] },
    ];
    let calls = 0;
    vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
      if (url.endsWith("/models"))
        return Response.json({ data: [{ id: "READER" }, { id: "JUDGE" }] });
      const { model } = JSON.parse(String(options.body));
      const answer = replies[calls++];
      return Response.json({
        model,
        choices: [
          {
            finish_reason: "stop",
            message: {
              content:
                typeof answer === "string" ? answer : JSON.stringify(answer),
            },
          },
        ],
        usage: {
          prompt_tokens: calls === 3 ? 12000 : 1600,
          completion_tokens: 40,
        },
      });
    });
    const receipt = await preflight(pool, localModels(pool), owner);
    expect(receipt.passed).toBe(true);
    expect(calls).toBe(7);
    for (const sql of [
      "SELECT id FROM users WHERE id=$1",
      "SELECT id FROM model_usage WHERE owner_id=$1",
    ])
      expect((await pool.query(sql, [owner])).rowCount).toBe(0);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await pool.end();
  }
});
