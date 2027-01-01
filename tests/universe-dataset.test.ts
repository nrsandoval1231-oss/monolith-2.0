import { describe, expect, it } from "vitest";
import { cameraSample, PATH_SECONDS } from "./universe-benchmark/camera-path";
import { DATASET_SEED } from "./universe-benchmark/contract";
import { createTopology } from "./universe-benchmark/dataset";
import {
  pendingJobs,
  planJobs,
  settle,
  waitForIdle,
} from "./universe-benchmark/gate";

const topology = createTopology(1000, DATASET_SEED);
const links = topology.edges.length / 2;
const degree = new Uint32Array(topology.count);
for (const end of topology.edges) degree[end]++;

describe("synthetic universe topology", () => {
  it("is identical for the same seed and differs for another", () => {
    expect(createTopology(1000, DATASET_SEED)).toEqual(topology);
    expect(createTopology(1000, 1).edges).not.toEqual(topology.edges);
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

describe("run gate", () => {
  const plan = (arms: string[]) =>
    planJobs({
      arms,
      scales: [1000],
      profiles: ["desktop"],
      passes: ["capped"],
      qualities: ["0"],
      repeats: 4,
    });
  it("alternates the arm order between repeats", () => {
    const order = plan(["incumbent", "three"]).map((j) => j.arm[0]);
    expect(order.join("")).toBe("ittiitti");
  });

  it("requeues failed and contaminated jobs until the attempt cap", () => {
    const jobs = plan(["three"]);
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
