import { learnedOrder } from "./learn";
import { prioritize } from "./research";
import type { EvidenceRecord } from "@monolith/contracts";
import { searchStems } from "@monolith/db/note-search";
import {
  evidenceItemMeasurement,
  noteAnswerMessage,
  itemText,
} from "@monolith/memory";

type Item = EvidenceRecord["items"][number];

export function subset(item: Item, indices: number[], n: number): Item {
  return {
    ...item,
    n,
    omittedLines: item.passage.length - indices.length,
    passage: indices.map((j, i) => {
      const line = item.passage[j]!;
      if (i && indices[i - 1] === j - 1) return line;
      const { gap, ...rest } = line;
      return i ? { ...rest, separated: true } : rest;
    }),
  };
}

function turns(item: Item) {
  const groups: number[][] = [];
  item.passage.forEach(({ text, gap }, j) => {
    if (
      !j ||
      (/\n\r?\n$/u.test(gap ?? "") &&
        /^(You|ChatGPT|Gemini|Claude): /u.test(text) &&
        (groups.length > 1 ||
          !/^\w+ · Imported chat$/u.test(item.passage[0]!.text) ||
          j !== 1))
    )
      groups.push([]);
    groups.at(-1)!.push(j);
  });
  return groups;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Inputs are complete eligible imported transcripts, in retrieval order.
export function prepare(question: string, items: Item[]) {
  const query = searchStems(question);
  const header = Buffer.byteLength(
    noteAnswerMessage({
      question,
      items: [],
      delivery: {
        selected: 9999,
        omitted: 9999,
        partial: 9999,
        unavailable: 9999,
      },
    }),
  );
  const costs = items.map((item) =>
    evidenceItemMeasurement({ ...item, n: items.length }),
  );
  const rows = items.flatMap((item, rank) =>
    turns(item).map((indices, position) => {
      const text = indices.map((j) => item.passage[j]!.text).join(" ");
      const words = [...searchStems(text)].filter((word) => query.has(word));
      const owner = /^(?:\w+ · Imported chat )?You: /u.test(text);
      const chars = Array.from(
        itemText(subset(item, indices, items.length)),
      ).length;
      return {
        indices,
        rank,
        position,
        words,
        owner,
        chars,
        text,
        day: item.savedDay ?? item.savedAt.slice(0, 10),
      };
    }),
  );
  const df = new Map<string, number>();
  for (const { words } of rows)
    for (const w of words) df.set(w, (df.get(w) ?? 0) + 1);
  const features = rows.map((row) => {
    const rarity = sum(
      row.words.map((w) => Math.log((rows.length + 1) / df.get(w)!)),
    );
    return { ...row, rarity };
  });
  return (strategy: string, budget: number) => {
    let remaining = budget - header;
    const selected = items.map(() => [] as number[]);
    const sizes = items.map(() => 0);
    const depths = items.map(() => 0);
    const order = [
      "rarity",
      "density",
      "diverse",
      "combined",
      "hybrid",
    ].includes(strategy)
      ? features
          .map((r) => {
            const relevance = r.words.length + 1 / (1 + r.rank);
            let score: number;
            switch (strategy) {
              case "rarity":
                score = r.rarity + relevance * 0.01;
                break;
              case "density":
                score = relevance / r.chars;
                break;
              case "diverse":
                score = relevance;
                break;
              case "combined":
                score = (r.rarity + relevance) / Math.sqrt(r.chars);
                break;
              case "hybrid":
                score =
                  ((r.rarity + relevance + 8 / Math.sqrt(r.rank + 1)) *
                    (r.owner ? 3 : 1)) /
                  Math.pow(200 + r.chars, 0.35);
                break;
              default:
                throw new Error("Unknown strategy");
            }
            return { ...r, score };
          })
          .sort((a, b) => b.score - a.score)
      : [
            "gb",
            "mlp",
            "pointwise",
            "pairwise",
            "attention",
            "blend",
            "fusion",
            "knapsack",
          ].includes(strategy)
        ? learnedOrder(question, features, strategy, budget)
        : prioritize(question, features, strategy);
    if (
      (strategy === "diverse" || strategy === "combined") &&
      "score" in (order[0] ?? {})
    ) {
      const ranked = order as ((typeof features)[number] & { score: number })[];
      for (const row of ranked) row.score /= 1 + depths[row.rank]!++;
      ranked.sort((a, b) => b.score - a.score);
    }
    for (const { rank, indices } of order) {
      const merged = selected[rank]!.concat(indices).sort((a, b) => a - b);
      const cost = costs[rank]!;
      let bytes = cost.heading,
        dates = 0;
      for (const [i, j] of merged.entries()) {
        const line = cost.lines[j]!;
        bytes += !i
          ? line.first
          : merged[i - 1] === j - 1
            ? line.joined
            : line.detached;
        dates += line.date;
      }
      if (dates) bytes += dates + cost.dateHeading;
      const delta = bytes - sizes[rank]!;
      if (delta > remaining) continue;
      selected[rank] = merged;
      sizes[rank] = bytes;
      remaining -= delta;
    }
    return selected;
  };
}
export function select(
  question: string,
  items: Item[],
  strategy: string,
  budget: number,
) {
  return prepare(question, items)(strategy, budget);
}
