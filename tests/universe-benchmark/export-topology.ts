/** npx tsx tests/universe-benchmark/export-topology.ts [--counts 1000,10000] [--out dir] */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DATASET_SEED, SCALES } from "./contract";
import { createTopology, topologyToMuv } from "./dataset";

const arg = (name: string) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const out =
  arg("out") ??
  fileURLToPath(
    new URL("../../.tmp/universe-benchmark/topology", import.meta.url),
  );
mkdirSync(out, { recursive: true });
for (const count of arg("counts")?.split(",").map(Number) ?? SCALES) {
  const bytes = topologyToMuv(createTopology(count, DATASET_SEED));
  const file = join(out, `${count}.muv`);
  writeFileSync(file, bytes);
  console.log(
    `${file} ${bytes.length} bytes sha256 ${createHash("sha256").update(bytes).digest("hex")}`,
  );
}
