// Rebuild the git-ignored deploy config for an already deployed API Worker from its live settings,
// so a second machine can deploy without hand-copying Access values. Reads only; deploys nothing.
// Secrets are never returned by Cloudflare and stay on the Worker. Prints names, never var values.
//
//   node infra/cloudflare/pull-staging-config.mjs [worker] [route-pattern] [zone]
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const [
  worker = "monolith-staging-api",
  pattern = "monolith.sabrathena.com/api/*",
  zone = "sabrathena.com",
] = process.argv.slice(2);
const target = "private/api-staging.jsonc";
const fail = (message) => {
  console.error(`STOPPED: ${message} Nothing was written.`);
  process.exit(1);
};
if (!/^[a-z0-9-]+$/.test(worker)) fail("Invalid worker name.");
if (existsSync(target)) fail(`${target} already exists.`);

/** Run a read-only wrangler command and parse the JSON object in its output. */
const wrangler = (args) => {
  const out = execSync(`npx wrangler ${args} --name ${worker} --json`, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
};
const deployment = wrangler("deployments status");
const live = [...(deployment.versions ?? [])].sort(
  (a, b) => b.percentage - a.percentage,
)[0];
if (!live?.version_id) fail("No live deployment was found.");
const version = wrangler(`versions view ${live.version_id}`);
const bindings = version.resources?.bindings;
const runtime = version.resources?.script_runtime;
if (!Array.isArray(bindings) || !runtime?.compatibility_date)
  fail("Unexpected response from Cloudflare.");

const known = ["plain_text", "secret_text", "hyperdrive", "ratelimit"];
const unknown = bindings.filter((b) => !known.includes(b.type));
// Deploying without a binding the live Worker has would silently remove it.
if (unknown.length)
  fail(`Unsupported binding types: ${unknown.map((b) => b.type).join(", ")}.`);
const of = (type) => bindings.filter((b) => b.type === type);
const config = {
  name: worker,
  main: "../apps/api/src/index.ts",
  workers_dev: false,
  preview_urls: false,
  compatibility_date: runtime.compatibility_date,
  compatibility_flags: runtime.compatibility_flags ?? [],
  routes: [{ pattern, zone_name: zone }],
  vars: Object.fromEntries(of("plain_text").map((b) => [b.name, b.text])),
  hyperdrive: of("hyperdrive").map((b) => ({ binding: b.name, id: b.id })),
  ratelimits: of("ratelimit").map((b) => ({
    name: b.name,
    namespace_id: String(b.namespace_id),
    simple: b.simple,
  })),
  observability: { enabled: false },
};
mkdirSync("private", { recursive: true });
writeFileSync(target, JSON.stringify(config, null, 2) + "\n", { flag: "wx" });
console.log(
  "RESULT: " +
    JSON.stringify({
      wrote: target,
      liveVersion: live.version_id,
      compatibilityDate: config.compatibility_date,
      flags: config.compatibility_flags,
      varNames: Object.keys(config.vars).sort(),
      secretNames: of("secret_text")
        .map((b) => b.name)
        .sort(),
      hyperdrive: config.hyperdrive,
      ratelimits: config.ratelimits,
    }),
);
