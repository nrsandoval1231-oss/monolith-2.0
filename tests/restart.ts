// Optional local durability/recovery check. Run with npm run dev already running.
import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
const execFile = promisify(execFileCallback);
const origin = "http://localhost:5173";
const saved = await fetch("http://127.0.0.1:8787/api/captures", {
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json" },
  body: JSON.stringify({
    originalText: "Synthetic database restart verification.",
    capturedAt: new Date().toISOString(),
    idempotencyKey: crypto.randomUUID(),
  }),
});
assert.equal(saved.status, 201);
const { capture } = await saved.json();
console.log("Capture committed; restarting local PostgreSQL.");
await execFile("docker", ["compose", "restart", "db"]);
await execFile("docker", ["compose", "up", "-d", "--wait", "db"]);
const returned = await fetch(
  "http://127.0.0.1:8787/api/captures/" + capture.id,
);
assert.equal(returned.status, 200);
assert.deepEqual((await returned.json()).capture, capture);
console.log(
  "PASS: original capture survives PostgreSQL restart; API recovers without application restart.",
);
