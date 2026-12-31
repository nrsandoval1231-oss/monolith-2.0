import type { Note, Reading } from "./reader";
export type Line = Note & { assistant: boolean };
const tokens = (s: string) =>
  new Set(
    (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter(
        (t) =>
          !/^(i|a|an|and|or|you|your|we|it|my|our|me|do|did|the|to|in|this|of|on|at|from|can|could|was|is|are|had|have|has|when|where|who|what|which|how|much|many|for|about|tell|said|please|that|s|with|got|give|any|be|before|after|last|first|latest|original|current|now|earliest|chatgpt)$/u.test(
            t,
          ),
      )
      .map((t) => (t.length > 4 ? t.replace(/(?:ed|s)$/u, "") : t)),
  );
const numeric =
  /\b(?:how (?:many|much|long|old)|price|cost|amount|number|quantity)\b/iu;
const amount =
  /[$£€]?\d+(?:[.,]\d+)*(?:%|\s?(?:km|miles?|lbs?|kg|hours?|minutes?|years?|days?|weeks?|months?|am|pm)\b)?/giu;
function value(q: string, text: string) {
  const clean = text.replace(/^(?:You|ChatGPT):\s*/u, "").trim();
  if (numeric.test(q)) {
    const numbers = clean.match(amount);
    if (numbers?.length === 1) return numbers[0]!;
  }
  if (/^where\b/iu.test(q)) {
    const place =
      /\b(?:in|at|to|from) ([A-Z][\p{L}'-]+(?: [A-Z][\p{L}'-]+){0,3})[.!]?$/u.exec(
        clean,
      );
    if (place) return place[1]!;
  }
  if (/^(?:what|which|who)\b/iu.test(q)) {
    const match =
      /\b(?:was|is|named|called|chose|bought|prefer|recommend|suggest|picked|ordered|use|using|selected|favorite is) (?:a |an |the )?([^.!?;]{1,72})[.!]?$/iu.exec(
        clean,
      );
    if (match) return match[1]!;
  }
  return clean;
}

export function proposals(question: string, lines: Line[]) {
  const query = tokens(question);
  if (!query.size) return [];
  const askAssistant =
    /\b(?:your|you (?:suggest|recommend|tell|say|advise)|yourself|assistant)\w*\b/iu.test(
      question,
    );
  const first = /\b(?:original|initial|first|earliest)\b/iu.test(question);
  const df = new Map<string, number>();
  const rows = lines.map((line) => {
    const words = tokens(line.text);
    const matches = [...query].filter((t) => words.has(t));
    for (const w of matches) df.set(w, (df.get(w) ?? 0) + 1);
    return { line, words, matches };
  });
  const idf = (w: string) =>
    Math.log(1 + (lines.length + 1) / (1 + (df.get(w) ?? 0)));
  const total = [...query].reduce((v, w) => v + idf(w), 0);
  const days = [...new Set(lines.map((l) => l.day))].sort();
  return rows.flatMap(({ line, words, matches }) => {
    const { text, assistant, id } = line;
    if (!matches.length || !text.trim() || text.length > 600) return [];
    const uncertain =
      /\?|\b(?:if|might|maybe|tentative|possibly|never|not|would|could|should|hope|planning|considering|hypothetical|instead of)\b/iu.test(
        text,
      );
    const score = matches.reduce((v, w) => v + idf(w), 0);
    const share = matches.length / query.size;
    const lexical = score / (1 + words.size / 35);
    const explicit = /\b(?:my|our|i|we)\b/iu.test(text);
    const answer = value(question, text);
    if (!answer.trim()) return [];
    const recency = days.indexOf(line.day) / Math.max(1, days.length - 1);
    const voice = assistant === askAssistant;
    const features = [
      1,
      share,
      score / total,
      Number(voice),
      Number(uncertain),
      Number(explicit),
      Number(numeric.test(question) && /\d/u.test(text)),
      first ? 1 - recency : recency,
      Number(answer.length < text.length),
      matches.length / Math.max(1, words.size),
    ];
    const result: Reading = {
      answer,
      citations: [{ id, start: 0, end: text.length, quote: text }],
    };
    return [
      { result, features, lexical, eligible: voice && !uncertain, share },
    ];
  });
}
export function respond(
  q: string,
  lines: Line[],
  mode: "lexical" | "guarded" | "learned" | "typed",
  weights: number[],
) {
  const ranked = proposals(q, lines)
    .filter((p) => mode === "lexical" || p.eligible)
    .map((p) => ({
      ...p,
      score:
        mode === "learned"
          ? p.features.reduce((s, v, i) => s + v * weights[i]!, 0)
          : p.lexical,
    }))
    .sort((a, b) => b.score - a.score);
  const top = ranked[0];
  if (
    !top ||
    (mode === "learned" && top.score <= 0) ||
    ((mode === "guarded" || mode === "typed") && top.share < 0.5) ||
    ranked.some(
      (p) => p.score === top.score && p.result.answer !== top.result.answer,
    )
  )
    return { answer: null, citations: [] };
  if (mode === "typed") {
    const text = top.result.citations[0]!.quote;
    const clean = text.replace(/^(?:You|ChatGPT):\s*/u, "").trim();
    if (/^where\b/iu.test(q) && top.result.answer === clean)
      return { answer: null, citations: [] };
    if (/\b(?:name|named|called)\b/iu.test(q)) {
      const label =
        /\b(?:named|called|known as) (?:the )?([^.!?;]{1,64})[.!]?$/iu.exec(
          clean,
        );
      if (label) return { ...top.result, answer: label[1]! };
    }
  }
  return top.result;
}
