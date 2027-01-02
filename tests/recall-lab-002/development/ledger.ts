import { answer, type Note, type Reading, type Citation } from "./reader";

// Date of capture isn't an event date. Admit only explicit, unambiguous logs.
// Keep all operand spans. The caller can independently check the arithmetic.
type Entry = { stamp: number; cents: number; citation: Citation };
export type Feature =
  "changes" | "values" | "calendar" | "totals" | "composition";
const unknown: Reading = { answer: null, citations: [] };
const money = (n: number) => "$" + (n / 100).toFixed(2);
// Interpret operation and topic separately. Reject conflicting intents and
// relative windows. There is no trusted question timestamp in this protocol.
function decompose(q: string) {
  if (
    !/\b(?:pay(?:ment)?|paid|purchases?|expense|spent|spending|buy|cost)\b/u.test(
      q,
    ) ||
    /\b(?:not|except|before|after|this|yesterday|week|month|year|today|budget|will|would|could|if|plan)\b/u.test(
      q,
    )
  )
    return;
  const topic = /(?: for | of | on | buy )([a-z ]+)\?$/u.exec(q)?.[1]?.trim();
  if (!topic) return;
  const earliest = /\b(?:earliest|first|initial)\b/u.test(q);
  const latest = /\b(?:latest|last|most recent)\b/u.test(q);
  const total = /\b(?:total|overall|altogether)\b/u.test(q);
  const interval = /\bdays\b/u.test(q) && earliest && latest;
  const count = /\b(?:distinct|different|separate) (?:days|dates)\b/u.test(q);
  const direction = earliest !== latest ? (earliest ? "first" : "last") : "";
  if (+interval + +total + +count + Number(!!direction) !== 1) return;
  return [
    q,
    direction,
    total ? "sum" : "",
    interval ? "interval" : "",
    count ? "count" : "",
    topic,
  ];
}
function entries(notes: Note[], topic: string, compose: boolean) {
  const byDate = new Map<number, Entry>();
  for (const note of notes) {
    let assistant = false;
    for (const line of note.text.matchAll(/[^\n]+/gu)) {
      const text = line[0].trim();
      if (/^(ChatGPT|Assistant|You|User):/iu.test(text))
        assistant = !/^(You|User):/iu.test(text);
      if (assistant) continue;
      const normalized = compose
        ? text.replace(
            /^((?:(?:You|User):\s*)?)I (spent|paid) (\$[\d.]+) (on|for) ([a-z ]+) on (\d{4}-\d\d-\d\d)\.$/iu,
            "$1On $6, I $2 $3 $4 $5.",
          )
        : text;
      const match =
        /^(?:(?:You|User):\s*)?(?:On )?(\d{4}-\d\d-\d\d)[:,]? I (?:spent|paid) \$(\d{1,7})(?:\.(\d\d))? (?:on|for) ([a-z ]+)[.!]?$/iu.exec(
          normalized,
        );
      if (!match || match[4]!.trim().toLowerCase() !== topic) continue;
      const stamp = Date.parse(match[1]! + "T00:00:00Z");
      if (
        !Number.isFinite(stamp) ||
        new Date(stamp).toISOString().slice(0, 10) !== match[1]
      )
        return [];
      const cents = Number(match[2]) * 100 + Number(match[3] ?? 0);
      const start = line.index! + line[0].indexOf(text);
      // One daily total per topic. Conflicting amounts are never resolved by order.
      if (byDate.has(stamp)) {
        if (byDate.get(stamp)!.cents !== cents) return [];
        continue;
      }
      byDate.set(stamp, {
        stamp,
        cents,
        citation: { id: note.id, start, end: start + text.length, quote: text },
      });
    }
  }
  return [...byDate.values()].sort((a, b) => a.stamp - b.stamp);
}

export function read(
  question: string,
  notes: Note[],
  enabled: Feature[],
): Reading {
  const q = question.toLowerCase().trim();
  const compose = enabled.includes("composition");
  const request =
    /^(?:how much did i (first|last) (?:spend on|pay for)|how much did i (spend in total on|pay in total for)|how many (days) between my first and last payments for|on how many (dates) did i pay for) ([a-z ]+)\?$/u.exec(
      q,
    ) ?? (compose ? decompose(q) : undefined);
  if (request) {
    const rows = entries(notes, request[5]!.trim(), compose);
    if (!rows.length) return unknown;
    const first = rows[0]!,
      last = rows.at(-1)!;
    if (request[1] && enabled.includes("values")) {
      const entry = request[1] === "first" ? first : last;
      return { answer: money(entry.cents), citations: [entry.citation] };
    }
    if (request[3] && enabled.includes("calendar") && rows.length > 1)
      return {
        answer: String((last.stamp - first.stamp) / 86400000),
        citations: [first.citation, last.citation],
      };
    if ((request[2] || request[4]) && enabled.includes("totals"))
      return {
        answer: request[4]
          ? String(rows.length)
          : money(rows.reduce((n, r) => n + r.cents, 0)),
        citations: rows.map((r) => r.citation),
      };
    return unknown;
  }
  if (!enabled.includes("changes")) return answer(question, notes);
  // Normalize a relocation predicate while preserving offsets and original quotes.
  const normalized = notes.map((n) => ({
    ...n,
    text: n.text.replace(/\b(?:relocated|transferred|shifted) to\b/giu, (s) =>
      "moved to".padEnd(s.length),
    ),
  }));
  const r = answer(question, normalized);
  const byId = new Map(notes.map((n) => [n.id, n.text]));
  return {
    ...r,
    citations: r.citations.map((c) => ({
      ...c,
      quote: byId.get(c.id)!.slice(c.start, c.end),
    })),
  };
}
