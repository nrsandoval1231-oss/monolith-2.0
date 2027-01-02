type Line = { text: string; speaker: string; date: string };

const interrogative = /^(?:who|what|when|where|which|why|how|is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\b/i;
const dependent = /^(?:(?:who|what|when|where|which|why|how)\s+)?(?:(?:is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\s+)?(?:it|they|he|she|this|that|these|those|its|their|his|her)\b/i;

// Hide quoted spans while locating boundaries, preserving offsets. Apostrophes
// inside words are not quotation delimiters.
function maskQuotes(s: string): string | null {
  let out = "", closing = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (closing) {
      out += "~";
      if (c === closing && s[i - 1] !== "\\") closing = "";
    } else if (c === '"' || c === "“" || c === "‘" ||
      (c === "'" && !/[\w]/.test(s[i - 1] ?? ""))) {
      closing = c === "“" ? "”" : c === "‘" ? "’" : c;
      out += "~";
    } else out += c;
  }
  return closing ? null : out;
}

export function queryParts(question: string): string[] {
  const fallback = [question];
  let body = question.trim();
  const masked = maskQuotes(body);
  if (!masked || /[\[\]{}()`]/.test(masked)) return fallback;

  // Strip only a clear introductory sentence, retaining a topic heading.
  const intro = /^(?:please answer (?:the following|these) questions|i have (?:two|a couple of) questions|please help me with (?:the following|these) questions)\.\s+/i.exec(body);
  if (intro) body = body.slice(intro[0].length);
  let scope = "";
  const context = /^([^?.!\n]{1,120}\.)\s+(?=(?:who|what|when|where|which|why|how)\b)/i.exec(body);
  if (context) {
    scope = context[1] + " ";
    body = body.slice(context[0].length);
  }
  const heading = /^([^?\n:]{1,100}):\s*(?:\r?\n\s*)?/.exec(body);
  const prefix = /^((?:for|regarding|concerning|about|in the case of)\s+[^,?\n]+),\s*/i.exec(body);
  if (heading) {
    scope = /^(?:for|regarding|concerning|about|in the case of)\s/i.test(heading[1]) ? heading[1].trim() + ", " : `Regarding ${heading[1].trim()}, `;
    body = body.slice(heading[0].length);
  } else if (prefix) {
    scope = prefix[0].trim() + " ";
    body = body.slice(prefix[0].length);
  }
  const m = maskQuotes(body);
  if (!m) return fallback;

  const list = body.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (list.length === 2 && list.every(s => /^(?:\d+[.)]|[-*•])\s+/.test(s))) {
    const items = list.map(s => s.replace(/^(?:\d+[.)]|[-*•])\s+/, ""));
    if (items.every(s => s.length > 1) && !items.some(s => dependent.test(s)))
      return items.map(s => scope + s);
  }

  // Two explicit questions, or two coordinated direct interrogatives.
  const boundaries = [...m.matchAll(/\?\s+(?=\S)|\s+(?:and|also)\s+(?=(?:who|what|when|where|which|why|how|is|are|does|did|can|will|would|should)\b)/gi)];
  if (boundaries.length === 1) {
    const b = boundaries[0];
    const first = body.slice(0, b.index! + (b[0].startsWith("?") ? 1 : 0)).trim();
    const second = body.slice(b.index! + b[0].length).trim();
    if (interrogative.test(first) && interrogative.test(second) && !dependent.test(second) &&
      !/\?/.test(first.replace(/\?$/, "")) && !/\?.+/.test(second)) {
      return [scope + (first.endsWith("?") ? first : first + "?"),
        scope + (second.endsWith("?") ? second : second + "?")];
    }
  }

  // A coordinated noun phrase shares its question frame and trailing scope.
  // Limit this to a simple noun pair to avoid splitting names or alternatives.
  const noun = /^(what (?:is|are)|what|please (?:tell me|describe|explain)|tell me|describe|explain)\s+(?:the\s+)?([\p{L}][\p{L}\d -]{0,45}?)\s+and\s+(?:the\s+)?([\p{L}][\p{L}\d -]{0,45}?)(\s+(?:for|of|about|on|in|at|with|from)\s+[^?]+)?\??$/iu.exec(m);
  if (noun && m === body && !/\b(?:or|and|to|that|whether|between|who|what|when|where|which|why|how)\b/i.test(noun[2] + " " + noun[3])) {
    const frame = noun[1];
    const suffix = noun[4] ?? "";
    const make = (n: string) => {
      const f = /^what are$/i.test(frame) ? "What is" : frame;
      return scope + f + " the " + n.trim() + suffix + "?";
    };
    return [make(noun[2]), make(noun[3])];
  }
  const implicit = /^([\p{L}][\p{L}\d -]{0,35}?)\s+and\s+([\p{L}][\p{L}\d -]{0,35}?)(\s+(?:for|of|about|on|in|at|with|from)\s+[^?]+)?\??$/iu.exec(body);
  if (implicit && !interrogative.test(body) && !/\b(?:or|and|to|that|whether|between|who|what|when|where|which|why|how)\b/i.test(implicit[1] + " " + implicit[2])) {
    return [implicit[1], implicit[2]].map(n => scope + "What is the " + n.trim().toLowerCase() + (implicit[3] ?? "") + "?");
  }
  return fallback;
}

export function fusePositions(original: Line[], probes: Line[][]): number[] {
  if (probes.length === 0) return original.map((_, i) => i);
  const key = (line: Line) => JSON.stringify([line.text, line.speaker, line.date]);
  const positions = new Map<string, number | null>();
  original.forEach((line, i) => {
    const k = key(line);
    positions.set(k, positions.has(k) ? null : i);
  });
  const ranks = probes.map(probe => {
    const indices: number[] = [];
    const seen = new Set<number>();
    for (const line of probe) {
      const pos = positions.get(key(line));
      if (pos === null) continue;
      if (pos !== undefined && !seen.has(pos)) {
        seen.add(pos);
        indices.push(pos);
      }
    }
    return indices;
  });
  const result: number[] = [], seen = new Set<number>();
  const valid = ranks;
  for (let rank = 0; rank < Math.max(0, ...valid.map(p => p.length)); rank++) {
    for (const probe of valid) {
      const pos = probe[rank];
      if (pos !== undefined && !seen.has(pos)) {
        seen.add(pos);
        result.push(pos);
      }
    }
  }
  return result;
}




