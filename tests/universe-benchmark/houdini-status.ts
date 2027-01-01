import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DATASET_SEED, decodeMuv, type SectionArray } from "./contract";
import { createTopology, topologyToMuv } from "./dataset";
import { placementProblem } from "./placement-meta";

export const HOUDINI_DIR = fileURLToPath(
  new URL("../../.tmp/universe-benchmark/houdini", import.meta.url),
);

export type HoudiniStatus =
  | { status: "unverified"; reason: string; metrics: null }
  | {
      status: "ok";
      file: string;
      meta: Record<string, unknown>;
      commercialEligible: boolean;
      generationSeconds: number;
    };

const unverified = (reason: string): HoudiniStatus => ({
  status: "unverified",
  reason,
  metrics: null,
});
const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** Same limits as houdini/validate.py. */
const BOUND = 30 * 1.02;
const DRIFT = 0.15 + 1e-6;

function arrayProblem(
  arrays: Record<string, SectionArray>,
  count: number,
  links: number,
) {
  const wanted = {
    position: [count, BOUND],
    control: [links, BOUND],
    drift: [count, DRIFT],
  };
  if (Object.keys(arrays).sort().join() !== "control,drift,position")
    return "sections must be exactly position, control and drift";
  for (const [name, [length, limit]] of Object.entries(wanted)) {
    const array = arrays[name];
    if (!(array instanceof Float32Array) || array.length !== length * 3)
      return `${name} has the wrong type or length`;
    if (!array.every(Number.isFinite)) return `${name} has non-finite values`;
    for (let i = 0; i < array.length; i += 3)
      if (Math.hypot(array[i], array[i + 1], array[i + 2]) > limit)
        return `${name} is out of bounds`;
  }
  return null;
}

/** Shown in reports and composites, so it must not name this machine's folders. */
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const shown = (path: string) => relative(REPO, path).replaceAll("\\", "/");

/**
 * A placement counts only with run.py's status.json vouching for those exact
 * bytes. This prevents accidents (fixtures, stale or half-made files), not
 * deliberate forgery: both files are local and unsigned.
 */
export function houdiniStatus(count: number, dir = HOUDINI_DIR): HoudiniStatus {
  const file = join(dir, `${count}.placement.muv`);
  const report = join(dir, "status.json");
  try {
    const entry = existsSync(report)
      ? JSON.parse(readFileSync(report, "utf8")).topologies?.[`${count}`]
      : undefined;
    if (entry && entry.status !== "ok")
      return unverified(
        `run.py reported ${entry.status}: ${entry.reason ?? "no reason"}`,
      );
    if (!existsSync(file))
      return unverified(`no Houdini export found at ${shown(file)}`);
    if (!entry) return unverified(`${shown(report)} has no entry for ${count}`);
    const bytes = readFileSync(file);
    const topology = createTopology(count, DATASET_SEED);
    const links = topology.edges.length / 2;
    const expected = sha256(topologyToMuv(topology));
    if (entry.placement_sha256 !== sha256(bytes))
      return unverified("status.json does not match the placement bytes");
    if (!entry.houdini_version)
      return unverified("status.json records no Houdini version");
    if (typeof entry.licence?.commercial_eligible !== "boolean")
      return unverified("status.json records no licence");
    if (!Number.isFinite(entry.generation_ms))
      return unverified("status.json records no generation time");
    const { meta, arrays } = decodeMuv(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    );
    const problem =
      placementProblem(meta, { count, links }) ??
      (meta.topology_sha256 === expected && entry.topology_sha256 === expected
        ? null
        : "file was built from a different topology") ??
      arrayProblem(arrays, count, links);
    if (problem) return unverified(problem);
    return {
      status: "ok",
      file,
      meta,
      commercialEligible: entry.licence.commercial_eligible,
      generationSeconds: entry.generation_ms / 1000,
    };
  } catch (error) {
    return unverified(
      `unreadable Houdini output: ${(error as Error).message.replaceAll(REPO, "")}`,
    );
  }
}
