import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { sha256 } from "../longmemeval/corpus";
import { codeManifest } from "../longmemeval/proof";
import { budget } from "./replay";

const [root, primary] = process.argv.slice(2);
assert(root?.startsWith(".tmp/") && primary);
const dev = JSON.parse(readFileSync(root + "/dev-competition.json", "utf8"));
const strategies = dev.results.map((r: { name: string }) => r.name) as string[];
assert(
  strategies.includes(primary) &&
    strategies.length === new Set(strategies).size,
);
const lab = Object.fromEntries(
  [
    "run",
    "replay",
    "select",
    "research",
    "worker",
    "learn",
    "training/evaluate",
  ].map((name) => [
    name,
    sha256(readFileSync("tests/recall-lab/" + name + ".ts")),
  ]),
);
const sealed = Array.from({ length: 500 }, (_, i) => i)
  .sort((a, b) =>
    sha256("recall-lab-001/" + a).localeCompare(sha256("recall-lab-001/" + b)),
  )
  .slice(0, 100);
const generator = JSON.parse(readFileSync(root + "/generator.json", "utf8"));
const freeze = {
  primary,
  strategies: [primary, ...strategies.filter((s) => s !== primary)],
  lab,
  code: await codeManifest(process.cwd()),
  budget,
  networks: sha256(readFileSync(root + "/networks.json")),
  models: sha256(readFileSync(root + "/models.json")),
  split: sha256(JSON.stringify(sealed)),
  sealed: generator.partitions.sealed.sha256,
};
assert.equal(dev.networks, freeze.networks);
assert.equal(dev.models, freeze.models);
assert.equal(dev.sha256, generator.partitions.dev.sha256);
for (const [path, hash] of Object.entries(dev.sources))
  assert.equal(hash, lab[path]);
writeFileSync(
  "tests/recall-lab/freeze.json",
  JSON.stringify(freeze, null, 2) + "\n",
  { flag: "wx" },
);
