import { dirname, join } from "node:path";
import { readFileSync } from "node:fs";
import { searchStems } from "@monolith/db/note-search";

export type Passage = {
  rank: number;
  position: number;
  text: string;
  owner: boolean;
  day: string;
  chars: number;
};
const bounded = (value: number) => value / (1 + value);
const names = (text: string) =>
  new Set(
    text.match(/\b(?:[A-Z][a-z]{2,}|[A-Z]{2,}|\d+(?:[.:-]\d+)*)\b/gu) ?? [],
  );

export function vectors(question: string, rows: Passage[]) {
  const terms = searchStems(question);
  const entities = names(question);
  const asksReply =
    /\b(?:you|your|recommend\w*|advi\w*|suggest\w*|reply|response)\b/iu.test(
      question,
    );
  const temporal =
    /\b(?:when|how long|earlier|latest|first|last|ago|since|between|before|after)\b/iu.test(
      question,
    );
  const dates = rows.map((r) => Date.parse(r.day));
  const earliest = Math.min(...dates),
    latest = Math.max(...dates);
  const freq = new Map<string, number>(),
    source = new Map<number, Set<string>>(),
    lengths = new Map<number, number>();
  const matches = rows.map(({ text, rank }) => {
    const tokens = searchStems(text);
    const hits = [...tokens].filter((w) => terms.has(w));
    const union = source.get(rank) ?? new Set<string>();
    for (const w of hits) {
      freq.set(w, 1 + (freq.get(w) ?? 0));
      union.add(w);
    }
    source.set(rank, union);
    lengths.set(rank, (lengths.get(rank) ?? 0) + 1);
    return { tokens, hits };
  });
  const count = Math.max(1, terms.size);
  return rows.map(({ rank, position, owner, text, chars }, i) => {
    const { tokens, hits } = matches[i]!;
    const other = i + (owner ? 1 : -1);
    const adjacent = rows[other]?.rank === rank ? matches[other] : undefined;
    const rarity = hits.reduce(
      (acc, w) => acc + Math.log((rows.length + 1) / freq.get(w)!),
      0,
    );
    const entityHits = [...names(text)].filter((w) => entities.has(w)).length;
    return [
      hits.length / count,
      bounded(hits.length / 3),
      bounded(rarity / 10),
      1 / Math.sqrt(1 + rank),
      Number(owner),
      Number(asksReply),
      Number(owner !== asksReply),
      entityHits / Math.max(1, entities.size),
      bounded(chars / 500),
      bounded((100 * hits.length) / chars),
      hits.length / Math.max(1, tokens.size),
      source.get(rank)!.size / count,
      (adjacent?.hits.length ?? 0) / count,
      position / lengths.get(rank)!,
      adjacent
        ? [...tokens].filter((w) => adjacent.tokens.has(w)).length /
          Math.max(1, tokens.size)
        : 0,
      Number(temporal),
      (dates[i]! - earliest) / Math.max(1, latest - earliest),
      Number(
        /\b(?:yesterday|tomorrow|today|week|month|year|day|\d{1,4})\b/iu.test(
          text,
        ),
      ),
      Number(
        /\b(?:instead|now|changed|cancelled|updated|actually|replaced)\b/iu.test(
          text,
        ),
      ),
      Number(text.trimEnd().endsWith("?")),
    ];
  });
}
export type Models = {
  gb: { bias: number; trees: [number, number, number, number, number][][] };
  mlp: { weights: number[][][]; biases: number[][] };
  champion: "gb" | "mlp";
};
export function predict(models: Models, name: "gb" | "mlp", x: number[]) {
  let logit = 0;
  if (name === "gb") {
    logit = models.gb.bias;
    for (const tree of models.gb.trees) {
      let node = 0;
      while (true) {
        const [feature, bound, left, right, leaf] = tree[node]!;
        if (feature === -1) {
          logit += leaf;
          break;
        }
        node = Math.fround(x[feature]!) <= bound ? left : right;
      }
    }
  } else {
    const { weights, biases } = models.mlp;
    let layer = x;
    for (const [i, matrix] of weights.entries()) {
      const next = biases[i]!.slice();
      for (let j = 0; j < matrix.length; j++)
        for (let k = 0; k < next.length; k++)
          next[k]! += matrix[j]![k]! * layer[j]!;
      layer = i === weights.length - 1 ? next : next.map((v) => Math.max(0, v));
    }
    logit = layer[0]!;
  }
  return 1 / (1 + Math.exp(-logit));
}
let trained: Models | undefined;
export function learnedOrder<
  T extends Passage & { rarity: number; words: string[] },
>(question: string, rows: T[], strategy: string, budget: number) {
  const models = (trained ??= JSON.parse(
    readFileSync(process.env.LAB_MODELS!, "utf8"),
  ) as Models);
  const x = vectors(question, rows);
  if (["pointwise", "pairwise", "attention"].includes(strategy)) {
    networks ??= JSON.parse(
      readFileSync(
        join(dirname(process.env.LAB_MODELS!), "networks.json"),
        "utf8",
      ),
    ) as Record<string, Network>;
    const scores = neural(networks[strategy]!, x);
    return rows
      .map((row, i) => ({ ...row, score: scores[i]! }))
      .sort((a, b) => b.score - a.score);
  }
  const reply = /\b(?:you|your|recommended|suggested|advice|response)\b/iu.test(
    question.replace(/\b(?:could|can|will|would) you\b/giu, ""),
  );
  const scored = rows
    .map((r, i) => {
      const p = predict(
        models,
        strategy === "gb" || strategy === "mlp" ? strategy : models.champion,
        x[i]!,
      );
      if (strategy === "fusion") {
        // The trained probabilities have uncertain calibration outside short
        // conversations. Limit their influence on retrieval and speaker priors.
        const confidence = predict(models, "gb", x[i]!);
        const adjacent = rows[i + (r.owner ? 1 : -1)];
        const support = adjacent?.rank === r.rank ? adjacent.rarity : 0;
        const prior = 10 / Math.sqrt(1 + r.rank);
        const score =
          ((prior + r.rarity + r.words.length + 0.25 * support) *
            (reply ? (r.owner ? 1 : 1.5) : r.owner ? 3 : 1) *
            (1 + 2 * Math.sqrt(confidence * p))) /
          Math.pow(250 + r.chars, 0.3);
        return { ...r, score };
      }
      const base =
        ((r.rarity +
          r.words.length +
          1 / (1 + r.rank) +
          8 / Math.sqrt(r.rank + 1)) *
          (r.owner ? 3 : 1)) /
        Math.pow(200 + r.chars, 0.35);
      return {
        ...r,
        score:
          strategy === "blend" || strategy === "knapsack"
            ? base * (0.85 + Math.sqrt(p))
            : p,
      };
    })
    .sort((a, b) => b.score - a.score);
  if (strategy !== "knapsack") return scored;
  // Optimize a provisional allocation on a 64-character grid, then apply
  // the same production byte accounting (including gaps) and backfill.
  const limit = Math.floor(budget / 64);
  const values = new Float64Array(limit + 1);
  const take = scored.map(({ chars, score }) => {
    const cost = Math.ceil(chars / 64);
    const decisions = new Uint8Array(limit + 1);
    for (let j = limit; j >= cost; j--) {
      const gain = values[j - cost]! + score * Math.sqrt(cost);
      if (gain > values[j]!) {
        values[j] = gain;
        decisions[j] = 1;
      }
    }
    return decisions;
  });
  const chosen = new Set<number>();
  let capacity = limit;
  for (let i = scored.length - 1; i >= 0; i--)
    if (take[i]![capacity]) {
      chosen.add(i);
      capacity -= Math.ceil(scored[i]!.chars / 64);
    }
  return [
    ...scored.filter((_, i) => chosen.has(i)),
    ...scored.filter((_, i) => !chosen.has(i)),
  ];
}

// Forward pass for the frozen PyTorch state_dict tensors. Input order and
// attention normalization stay local to a single question.
type Network = Record<string, number[] | number[][]>;
let networks: Record<string, Network> | undefined;
export function neural(network: Network, x: number[][]) {
  const linear = (name: string, row: number[]) => {
    const weights = network[name + ".weight"] as number[][];
    const bias = network[name + ".bias"] as number[];
    return weights.map((w, i) => {
      let sum = bias[i]!;
      for (let j = 0; j < row.length; j++) sum += row[j]! * w[j]!;
      return sum;
    });
  };
  const relu = (n: number) => Math.max(0, n);
  const hidden = x.map((row) => linear("project", row).map(relu));
  let context: number[] = [];
  if (network["attend.weight"] && hidden.length) {
    const logits = hidden.map((h) => linear("attend", h)[0]!);
    const max = Math.max(...logits);
    const weights = logits.map((z) => Math.exp(z - max));
    const sum = weights.reduce((a, b) => a + b, 0);
    context = hidden[0]!.map((_, j) =>
      hidden.reduce((s, h, i) => s + (weights[i]! * h[j]!) / sum, 0),
    );
  }
  return hidden.map((h) => {
    const value = linear("out", linear("mix", h.concat(context)).map(relu))[0]!;
    return 1 / (1 + Math.exp(-value));
  });
}
