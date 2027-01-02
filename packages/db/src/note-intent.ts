import type { EvidenceRecord } from "@monolith/contracts";
import { itemText } from "@monolith/memory";
import { searchStems } from "./note-search";

type Item = EvidenceRecord["items"][number];

/** Lab 001 frozen intent ranking, ported from select.ts and research.ts.
 * Returns positions only. Authorization, corrections, byte accounting and
 * quotation offsets stay with the caller. Never rank by a capture ID. */
export function intentOrder(question: string, items: Item[]) {
  const terms = searchStems(question);
  const frequency = new Map<string, number>();
  const rows = items.flatMap((item, rank) => {
    const turns: number[][] = [];
    item.passage.forEach(({ text, gap }, j) => {
      const header =
        j === 1 && /^\w+ · Imported chat$/u.test(item.passage[0]!.text);
      if (
        !j ||
        (!header &&
          /\n\r?\n$/u.test(gap ?? "") &&
          /^(You|ChatGPT|Gemini|Claude): /u.test(text))
      )
        turns.push([]);
      turns.at(-1)!.push(j);
    });
    return turns.map((indices) => {
      const passage = indices.map((j) => item.passage[j]!);
      const text = passage.map((line) => line.text).join(" ");
      const words = [...searchStems(text)].filter((w) => terms.has(w));
      for (const w of words) frequency.set(w, 1 + (frequency.get(w) ?? 0));
      // A turn rendered alone cannot inherit its predecessor's gap.
      const { gap: _, ...first } = passage[0]!;
      passage[0] = first;
      const chars = Array.from(
        itemText({
          ...item,
          n: items.length,
          passage,
          omittedLines: item.passage.length - indices.length,
        }),
      ).length;
      return {
        rank,
        indices,
        words,
        chars,
        owner: /^(?:\w+ · Imported chat )?You: /u.test(text),
      };
    });
  });
  const rarity = rows.map(({ words }) =>
    words.reduce(
      (v, w) => v + Math.log((rows.length + 1) / frequency.get(w)!),
      0,
    ),
  );
  const content = question.replace(/\b(?:could|can|would|will) you\b/giu, "");
  const advice =
    /\b(?:your|you|suggested|recommended|recommendations|advice|response|assistant)\b/iu.test(
      content,
    );
  const both =
    advice &&
    /\b(?:I|my|mine|we|our)\b/iu.test(content) &&
    /\b(?:and|versus|compare)\b/iu.test(content);
  return rows
    .map(({ rank, indices, owner, words, chars }, i) => {
      const j = i + (owner ? 1 : -1);
      const neighbor = rows[j];
      const related =
        neighbor?.rank === rank && neighbor.owner !== owner ? rarity[j]! : 0;
      const speaker = both ? 1 : advice ? (owner ? 1 : 1.5) : owner ? 4 : 1;
      const support = (owner ? 0.3 : 0.6) * related;
      const score =
        (rarity[i]! + words.length + support + 12 / Math.sqrt(1 + rank)) *
        speaker *
        Math.pow(400 / (250 + chars), 0.33);
      return { rank, indices, score };
    })
    .sort((a, b) => b.score - a.score);
}
