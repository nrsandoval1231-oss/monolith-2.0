// Optional local durability/recovery check against an API you started for this purpose:
// API_PORT=8941 WEB_PORT=5373 APP_ORIGIN=http://localhost:5373 npm run dev
// It writes a synthetic capture, so it never falls back to the everyday ports.
// RESTART_DB_COMMAND replaces the Docker restart when the test database runs elsewhere.
import assert from "node:assert/strict";
import { exec, execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { standard } from "./browser/ports";
const execFile = promisify(execFileCallback);
const { origin } = standard;
const captures = `http://127.0.0.1:${standard.api}/api/captures`;
const saved = await fetch(captures, {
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
const restart = process.env.RESTART_DB_COMMAND;
if (restart) await promisify(exec)(restart);
else {
  await execFile("docker", ["compose", "restart", "db"]);
  await execFile("docker", ["compose", "up", "-d", "--wait", "db"]);
}
const returned = await fetch(`${captures}/${capture.id}`);
assert.equal(returned.status, 200);
assert.deepEqual((await returned.json()).capture, capture);
console.log(
  "PASS: original capture survives PostgreSQL restart; API recovers without application restart.",
);
