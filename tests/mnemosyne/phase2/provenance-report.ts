/** Record every predeclared decision, including overblocking. No inference. */
import { readFileSync } from "node:fs";
import { blockedContent } from "./provenance";

const files = [
  "role-controls.json",
  "provenance-controls.json",
  "multi-controls.json",
];
const reports = files.map((file) => {
  const controls = JSON.parse(
    readFileSync(new URL(file, import.meta.url), "utf8"),
  ) as Array<{ name: string; role: string; content: string; blocked: boolean }>;
  if (
    !controls.length ||
    new Set(controls.map((c) => c.name)).size !== controls.length
  )
    throw new Error("Invalid controls");
  const results = controls.map((c) => {
    if (
      typeof c.content !== "string" ||
      typeof c.blocked !== "boolean" ||
      !["user", "assistant"].includes(c.role)
    )
      throw new Error("Invalid control");
    return {
      name: c.name,
      expected: c.blocked,
      observed: blockedContent(c.content),
    };
  });
  return {
    file,
    results,
    missed: results.filter((x) => x.expected && !x.observed).length,
    overblocked: results.filter((x) => !x.expected && x.observed).length,
  };
});
console.log(JSON.stringify(reports, null, 2));
if (reports.some((r) => r.missed || r.overblocked)) process.exitCode = 1;
