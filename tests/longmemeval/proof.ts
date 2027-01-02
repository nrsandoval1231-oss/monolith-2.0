import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { sha256 } from "./corpus";

export type Shard = { index: number; count: number };
export function parseShard(value: string): Shard {
  const match = /^([1-8])\/([1-8])$/u.exec(value);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || index > count)
    throw new Error(
      "--shard must be 1-based INDEX/COUNT with COUNT from 1 to 8",
    );
  return { index, count };
}

export function belongs(questionIndex: number, shard: Shard) {
  return questionIndex % shard.count === shard.index - 1;
}

export function questionCount(limit: number, shard: Shard) {
  return Math.floor((limit + shard.count - shard.index) / shard.count);
}

export async function fileSha256(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function codeManifest(root: string) {
  const files = execFileSync(
    "git",
    [
      "-C",
      root,
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      "package.json",
      "package-lock.json",
      "tsconfig.json",
      "apps/api/src",
      "packages/config",
      "packages/contracts",
      "packages/db",
      "packages/memory",
      "tests/longmemeval",
    ],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  const paths = [...new Set(files)]
    .filter((path) => !path.endsWith(".md"))
    .sort();
  const entries = [];
  for (const path of paths)
    entries.push([path, await fileSha256(resolve(root, path))] as const);
  return {
    files: entries.length,
    sha256: sha256(JSON.stringify(entries)),
    applicationSha256: sha256(
      JSON.stringify(
        entries.filter(([path]) => !path.startsWith("tests/longmemeval/")),
      ),
    ),
    harnessSha256: sha256(
      JSON.stringify(
        entries.filter(([path]) => path.startsWith("tests/longmemeval/")),
      ),
    ),
  };
}

type CaseCoordinate = {
  config: string;
  questionIndex: number;
  questionId: string;
  kind: string;
};

export function verifyCases(
  cases: readonly CaseCoordinate[],
  configs: readonly string[],
  limit: number,
  shard: Shard,
  complete: boolean,
  selection?: readonly number[],
) {
  const selected = selection && new Set(selection);
  const ids = new Map<number, string>();
  const indices = new Map<string, number>();
  const coordinates = new Set<string>();
  const expectedConfigs = new Set(configs);
  for (const row of cases) {
    const { questionIndex: index, questionId, kind, config } = row;
    const coordinate = `${config}/${index}`;
    const identity = `${questionId}/${kind}`;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= limit ||
      !belongs(index, shard) ||
      (selected !== undefined && !selected.has(index)) ||
      !expectedConfigs.has(config) ||
      typeof questionId !== "string" ||
      !questionId ||
      typeof kind !== "string" ||
      !kind ||
      coordinates.has(coordinate) ||
      (ids.has(index) && ids.get(index) !== identity) ||
      (indices.has(questionId) && indices.get(questionId) !== index)
    )
      throw new Error(
        "Benchmark result has a duplicate, mismatched or out-of-shard coordinate",
      );
    coordinates.add(coordinate);
    ids.set(index, identity);
    indices.set(questionId, index);
  }
  if (
    complete &&
    cases.length !==
      (selected?.size ?? questionCount(limit, shard)) * configs.length
  )
    throw new Error(
      "Benchmark result is missing expected case/configuration pairs",
    );
}

export async function readCases<T>(path: string) {
  const text = await readFile(path, "utf8");
  return text
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((row) => JSON.parse(row) as T);
}
