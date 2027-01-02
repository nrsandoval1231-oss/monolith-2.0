// Alternative turn orderings. Only eligible source features and the query enter here.
type Turn = {
  rank: number;
  position: number;
  indices: number[];
  words: string[];
  rarity: number;
  chars: number;
  owner: boolean;
  day: string;
  text: string;
};
export function prioritize(question: string, rows: Turn[], strategy: string) {
  const reply =
    /\b(?:you|your|suggested|recommended|suggestions|recommendations|advice|provided|previous response|assistant)\b/iu.test(
      question,
    );
  const temporal =
    /\b(?:days?|weeks?|months?|before|after|between|first|last|since|earlier|recent|when|ago)\b/iu.test(
      question,
    );
  // Identify the speaker being asked about, ignoring polite requests.
  const content = question.replace(/\b(?:could|can|would|will) you\b/giu, "");
  const asksAdvice =
    /\b(?:your|you|suggested|recommended|recommendations|advice|response|assistant)\b/iu.test(
      content,
    );
  const personal = /\b(?:I|my|mine|we|our)\b/iu.test(content);
  const both =
    asksAdvice && personal && /\b(?:and|versus|compare)\b/iu.test(content);
  const topics = question
    .split(/\b(?:and|or|versus|before|after|between)\b/iu)
    .map((part) => part.toLowerCase());
  const scores = rows
    .map((row, i) => {
      const { rank, owner, chars, rarity, words } = row;
      const neighbor = rows[i + (owner ? 1 : -1)];
      const related =
        neighbor?.rank === rank && neighbor.owner !== owner
          ? neighbor.rarity
          : 0;
      const prior = 12 / Math.sqrt(1 + rank);
      const weight = rarity + words.length;
      const density = Math.pow(400 / (200 + chars), 0.35);
      const exchange = (weight + 0.45 * related + prior) * density;
      const base = (weight + prior) * density;
      const ownerFirst = owner ? 5 : 1;
      const role = reply ? (owner ? 1 : 2) : ownerFirst;
      let score: number;
      switch (strategy) {
        case "intent": {
          // In owner histories the two sides can have very different lengths.
          // Favor owner statements unless reconstructing a response or both sides.
          const speaker = both
            ? 1
            : asksAdvice
              ? owner
                ? 1
                : 1.5
              : owner
                ? 4
                : 1;
          const support = owner ? 0.3 * related : 0.6 * related;
          score =
            (weight + support + prior) *
            speaker *
            Math.pow(400 / (250 + chars), 0.33);
          break;
        }
        case "dialogue": {
          const speaker = both
            ? 1
            : asksAdvice
              ? owner
                ? 0.85
                : 1.7
              : personal || temporal
                ? owner
                  ? 4
                  : 1
                : owner
                  ? 1.35
                  : 1;
          // A short follow-up can inherit relevance from a long response and vice versa.
          const joint =
            Math.max(weight, 0.7 * related) + 0.25 * Math.min(weight, related);
          score =
            (joint + prior) * speaker * Math.pow(500 / (400 + chars), 0.25);
          break;
        }
        case "owner":
          score = base * ownerFirst;
          break;
        case "exchange":
          score = exchange * role;
          break;
        case "timeline":
          score =
            exchange *
            (temporal ? ownerFirst : role) *
            (temporal &&
            /\b(?:yesterday|today|last|ago|on|next|\d+)\b/iu.test(row.text)
              ? 1.4
              : 1);
          break;
        case "reserve":
          score = base * role;
          break;
        case "cover":
          score = (base + 0.2 * related) * role;
          break;
        case "mmr":
          score = exchange * role;
          break;
        default:
          throw new Error("Unknown strategy " + strategy);
      }
      return { ...row, score };
    })
    .sort((a, b) => b.score - a.score);
  if (strategy === "reserve") {
    // Secure a short, relevant turn for each distinct source before buying depth.
    const first = new Set<number>();
    for (const r of scores)
      if (r.chars <= 500 && r.words.length && !first.has(r.rank)) {
        first.add(r.rank);
        r.score += 10000;
      }
  }
  if (strategy === "cover" || strategy === "timeline" || strategy === "mmr") {
    // Lazy greedy marginal gains. Upper bounds only decrease as terms recur.
    const hits = new Map<string, number>();
    const seen = new Set<string>();
    const pending = scores.map((row) => {
      const words = row.words.map((w) => "word:" + w);
      const keys =
        strategy === "timeline"
          ? [row.day]
          : [
              ...words,
              "source:" + row.rank,
              ...topics.flatMap((part, i) =>
                row.words.some((w) => part.includes(w)) ? ["topic:" + i] : [],
              ),
            ];
      const tokens =
        strategy === "mmr"
          ? new Set(row.text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu))
          : new Set<string>();
      return { row, keys, tokens, bound: row.score };
    });
    const order: Turn[] = [];
    while (pending.length) {
      const head = pending[0]!;
      const { row, keys, tokens } = head;
      const novelty =
        strategy === "mmr"
          ? 1 -
            [...tokens].filter((w) => seen.has(w)).length /
              Math.max(1, tokens.size)
          : keys.reduce((s, k) => s + 1 / (1 + (hits.get(k) ?? 0)), 0) /
            keys.length;
      head.bound = row.score * (0.6 + 0.4 * novelty);
      if (pending.length > 1 && head.bound < pending[1]!.bound) {
        pending.shift();
        let lo = 0,
          hi = pending.length;
        while (lo < hi) {
          const middle = (lo + hi) >>> 1;
          if (pending[middle]!.bound >= head.bound) lo = middle + 1;
          else hi = middle;
        }
        pending.splice(lo, 0, head);
        continue;
      }
      order.push(row);
      keys.forEach((k) => hits.set(k, (hits.get(k) ?? 0) + 1));
      tokens.forEach((t) => seen.add(t));
      pending.shift();
    }
    return order;
  }
  return scores.sort((a, b) => b.score - a.score);
}
