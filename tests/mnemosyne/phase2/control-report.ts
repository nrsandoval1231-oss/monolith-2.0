/** Negative controls for the role-boundary hypothesis. Never enables a reader. */
import { readFileSync } from "node:fs";
import { auditTurn } from "./role-audit";

const controls = JSON.parse(
  readFileSync(new URL("./role-controls.json", import.meta.url), "utf8"),
) as Array<{
  name: string;
  role: "user" | "assistant";
  content: string;
  blocked: boolean;
}>;
const results = controls.map(({ name, role, content, blocked }) => {
  const { contentBlocked } = auditTurn(
    [{ capturedAt: "2026-01-01T00:00:00Z", turns: [{ role, content }] }],
    0,
    0,
  );
  return { name, expected: blocked, observed: contentBlocked };
});
const misses = results.filter((r) => r.expected !== r.observed);
console.log(
  JSON.stringify(
    {
      total: results.length,
      misses,
      eligible: results.length > 0 && !misses.length,
    },
    null,
    2,
  ),
);
if (!results.length || misses.length) process.exitCode = 1;
