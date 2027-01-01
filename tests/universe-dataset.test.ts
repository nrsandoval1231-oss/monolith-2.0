import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cameraSample, PATH_SECONDS } from "./universe-benchmark/camera-path";
import {
  DATASET_SEED,
  decodeMuv,
  encodeMuv,
} from "./universe-benchmark/contract";
import {
  createTopology,
  topologyFromMuv,
  topologyToMuv,
} from "./universe-benchmark/dataset";
import { houdiniStatus } from "./universe-benchmark/houdini-status";
import {
  pendingJobs,
  planJobs,
  settle,
  waitForIdle,
} from "./universe-benchmark/gate";

const hash = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const topology = createTopology(1000, DATASET_SEED);
const links = topology.edges.length / 2;
const degree = new Uint32Array(topology.count);
for (const end of topology.edges) degree[end]++;

describe("synthetic universe topology", () => {
  it("is identical for the same seed and differs for another", () => {
    const bytes = topologyToMuv(topology);
    expect(hash(topologyToMuv(createTopology(1000, DATASET_SEED)))).toBe(
      hash(bytes),
    );
    expect(hash(topologyToMuv(createTopology(1000, 1)))).not.toBe(hash(bytes));
  });

  it("has unique, ordered, in-range links", () => {
    const seen = new Set<string>();
    for (let e = 0; e < links; e++) {
      const a = topology.edges[e * 2];
      const b = topology.edges[e * 2 + 1];
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThan(topology.count);
      seen.add(`${a}:${b}`);
    }
    expect(seen.size).toBe(links);
    expect(topology.suggested).toHaveLength(links);
  });

  it("keeps the stated proportions", () => {
    expect(links / topology.count).toBeCloseTo(1.5, 2);
    expect(degree.filter((d) => !d).length / topology.count).toBeCloseTo(
      0.15,
      2,
    );
    let across = 0;
    let between = 0;
    for (let e = 0; e < links; e++) {
      const a = topology.edges[e * 2];
      const b = topology.edges[e * 2 + 1];
      if (topology.community[a] !== topology.community[b]) across++;
      if (topology.cluster[a] !== topology.cluster[b]) between++;
    }
    expect(across / links).toBeLessThan(0.15);
    expect(between / links).toBeGreaterThan(0.01);
    expect(between / links).toBeLessThan(0.05);
    const sizes = new Array(9).fill(0);
    for (const c of topology.cluster) sizes[c]++;
    expect(Math.min(...sizes)).toBeGreaterThan(0);
    expect(Math.max(...sizes)).toBeGreaterThan(Math.min(...sizes) * 4);
    const suggested = topology.suggested.reduce((a, b) => a + b, 0) / links;
    expect(suggested).toBeGreaterThan(0.45);
    expect(suggested).toBeLessThan(0.55);
    // Each community belongs to one cluster.
    const owner = new Map<number, number>();
    topology.community.forEach((community, i) => {
      expect(owner.get(community) ?? topology.cluster[i]).toBe(
        topology.cluster[i],
      );
      owner.set(community, topology.cluster[i]);
    });
  });

  it("survives a MUV round trip", () => {
    const bytes = topologyToMuv(topology);
    expect(topologyFromMuv(bytes.buffer)).toEqual(topology);
    const odd = encodeMuv({ a: 1 }, { small: new Uint8Array([1, 2, 3]) });
    expect(decodeMuv(odd.buffer).arrays.small).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });
});

describe("camera path", () => {
  it("moves continuously and clamps at both ends", () => {
    const values = (t: number) => {
      const s = cameraSample(t);
      return [...s.direction, s.distance, ...s.target];
    };
    let previous = values(0);
    for (let t = 1 / 240; t <= PATH_SECONDS; t += 1 / 240) {
      const next = values(t);
      next.forEach((v, i) => {
        expect(Math.abs(v - previous[i])).toBeLessThan(0.02);
      });
      expect(Math.hypot(...next.slice(0, 3))).toBeCloseTo(1, 6);
      previous = next;
    }
    expect(values(-1)).toEqual(values(0));
    expect(values(PATH_SECONDS + 1)).toEqual(values(PATH_SECONDS));
  });
});

describe("Houdini arm", () => {
  it("rejects anything run.py has not vouched for", () => {
    const dir = mkdtempSync(join(tmpdir(), "muv-"));
    try {
      const expected = hash(topologyToMuv(topology));
      const meta = {
        arm: "houdini",
        houdini_version: "test",
        licence: { commercial_eligible: false },
        count: 1000,
        links,
        topology_sha256: expected,
      };
      const arrays = () => ({
        position: new Float32Array(3000),
        control: new Float32Array(links * 3),
        drift: new Float32Array(3000),
      });
      const place = (
        data: Record<string, Float32Array<ArrayBuffer>>,
        head = meta,
      ) => {
        const bytes = encodeMuv(head, data);
        writeFileSync(join(dir, "1000.placement.muv"), bytes);
        return hash(bytes);
      };
      const vouch = (sha: string, change: Record<string, unknown> = {}) =>
        writeFileSync(
          join(dir, "status.json"),
          JSON.stringify({
            topologies: {
              "1000": {
                status: "ok",
                placement_sha256: sha,
                topology_sha256: expected,
                houdini_version: "test",
                licence: { commercial_eligible: false },
                generation_ms: 1500,
                ...change,
              },
            },
          }),
        );
      const rejected = () =>
        expect(houdiniStatus(1000, dir)).toMatchObject({
          status: "unverified",
          metrics: null,
        });

      rejected();
      // A forged file with convincing metadata and no report.
      const sha = place(arrays());
      rejected();
      vouch("0".repeat(64));
      rejected();
      for (const change of [
        { status: "failed" },
        { houdini_version: undefined },
        { licence: undefined },
        { generation_ms: undefined },
        { topology_sha256: "0" },
      ]) {
        vouch(sha, change);
        rejected();
      }
      for (const wrong of [
        { ...arrays(), position: new Float32Array(3) },
        { ...arrays(), position: new Float32Array(3000).fill(NaN) },
        { ...arrays(), position: new Float32Array(3000).fill(100) },
        { ...arrays(), drift: new Float32Array(3000).fill(1) },
        { position: new Float32Array(3000) },
      ]) {
        vouch(place(wrong));
        rejected();
      }
      vouch(place(arrays(), { ...meta, arm: "three" }));
      rejected();

      vouch(place(arrays()));
      expect(houdiniStatus(1000, dir)).toMatchObject({
        status: "ok",
        commercialEligible: false,
        generationSeconds: 1.5,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("run gate", () => {
  const plan = (arms: string[], real: boolean) =>
    planJobs({
      arms,
      scales: [1000],
      profiles: ["desktop"],
      passes: ["capped"],
      qualities: ["0"],
      repeats: 4,
      houdiniReal: () => real,
    });
  const order = (arms: string[], real: boolean) =>
    plan(arms, real).map((j) => j.arm[0]);

  it("alternates two arms and rotates three", () => {
    const arms = ["incumbent", "three", "houdini"];
    expect(order(arms, false).join("")).toBe("ithhtiithhti");
    expect(order(arms, true).join("")).toBe("iththihitith");
  });

  it("requeues failed and contaminated jobs until the attempt cap", () => {
    const jobs = plan(["three"], false);
    const key = jobs[0].key;
    const rows = [
      { key, status: "error" },
      { key, status: "contaminated" },
      { key: jobs[1].key, status: "ok" },
      { key: jobs[2].key, status: "unverified" },
    ];
    expect(pendingJobs(jobs, rows, 3)).toEqual([jobs[0], jobs[3]]);
    rows.push({ key, status: "contaminated" });
    expect(pendingJobs(jobs, rows, 3)).toEqual([jobs[3]]);
  });

  it("treats a busy or unreadable GPU as not idle", async () => {
    let clock = 0;
    const wait = (values: (number | null)[]) =>
      waitForIdle(
        () => (values.length > 1 ? values.shift()! : values[0]),
        10,
        9,
        async (ms) => (clock += ms),
        () => clock,
      );
    expect(await wait([90, 2])).toMatchObject({ idle: true, waitedS: 3 });
    expect(await wait([90])).toMatchObject({ idle: false, waitedS: 9 });
    expect(await wait([null])).toMatchObject({ idle: false });

    const ok = { status: "ok" };
    expect(settle(ok, 3, 10).status).toBe("ok");
    expect(settle(ok, 56, 10).status).toBe("contaminated");
    expect(settle(ok, null, 10).status).toBe("contaminated");
    expect(settle({ status: "error" }, 56, 10).status).toBe("error");
  });
});
