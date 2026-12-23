const stopNames =
  /^(?:a|an|the|we|i|he|she|it|they|this|that|new|old|if|when|note|notes|memo|update|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/iu;
const namePattern =
  /(?<![\p{L}\p{N}])[\p{Lu}][\p{L}\d'’.-]*(?:\s+[\p{Lu}][\p{L}\d'’.-]*){0,3}/gu;
const kindPatterns = [
  ["preference", /\b(?:prefer|preference|favo[u]?rite|would rather)\b/iu],
  [
    "decision",
    /\b(?:decid(?:ed|e)|decision|approv(?:ed|e)|cancel(?:led|ed)|confirm(?:ed|ation)|instead of|replaces|supersedes)\b/iu,
  ],
  [
    "relationship",
    /\b(?:depends? on|requires?|blocked by|reports to|works with|independent of)\b/iu,
  ],
  ["event", /\b(?:scheduled|appointment|deadline|rescheduled|meeting|due)\b/iu],
  ["project", /\b(?:project|pilot|initiative|program|workstream)\b/iu],
];
const uncertainty =
  /\b(?:maybe|perhaps|possibly|might|could|uncertain|not sure|for now|today only|tentative(?:ly)?)\b/iu;
const historical =
  /\b(?:used to|formerly|previously|last year|was|were|had been|no longer)\b/iu;
const thirdParty =
  /\b(?:said|says|wrote|writes|told|reported|claimed|according to)\b/iu;
const rationale =
  /\b(?:because|due to|so that|therefore|as a result|which means)\b/iu;

/** Split into exact source-preserving sentence/clause spans, expressed as Unicode code points. */
export function sourceSegments(text) {
  const points = Array.from(text);
  const segments = [];
  let start = 0;
  for (let i = 0; i < points.length; i++) {
    const decimalOrVersionDot =
      points[i] === "." &&
      /\p{N}/u.test(points[i - 1] ?? "") &&
      /\p{N}/u.test(points[i + 1] ?? "");
    if (/[.!?;\n]/u.test(points[i]) && !decimalOrVersionDot) {
      let end = i + 1;
      while (end < points.length && /[.!?;”’"')\]]/u.test(points[end])) end++;
      const raw = points.slice(start, end);
      let leading = 0;
      let trailing = raw.length;
      while (leading < trailing && /\s/u.test(raw[leading])) leading++;
      while (trailing > leading && /\s/u.test(raw[trailing - 1])) trailing--;
      if (trailing > leading)
        segments.push({ start: start + leading, end: start + trailing });
      start = end;
    }
  }
  if (start < points.length) {
    const raw = points.slice(start);
    let leading = 0;
    let trailing = raw.length;
    while (leading < trailing && /\s/u.test(raw[leading])) leading++;
    while (trailing > leading && /\s/u.test(raw[trailing - 1])) trailing--;
    if (trailing > leading)
      segments.push({ start: start + leading, end: start + trailing });
  }
  return segments;
}

/** Local deterministic candidate for comparison; production performs validation and persistence downstream. */
export function extractSprint004({
  originalText,
  capturedAt = "2027-01-01T12:00:00.000Z",
}) {
  const points = Array.from(originalText);
  const headerBreak = originalText.indexOf("\n\n");
  const bodyOffset =
    headerBreak < 0
      ? 0
      : Array.from(originalText.slice(0, headerBreak + 2)).length;
  const title = headerBreak < 0 ? "" : originalText.slice(0, headerBreak);
  const capturedYear = new Date(capturedAt).getUTCFullYear();
  const titleNames = [...(title.match(namePattern) ?? [])];
  const candidates = [];
  for (const segment of sourceSegments(originalText)) {
    if (segment.start < bodyOffset || candidates.length >= 8) continue;
    const quote = points.slice(segment.start, segment.end).join("");
    if (!quote || /[?]/u.test(quote)) continue;
    const entities = [
      ...new Set([...(quote.match(namePattern) ?? []), ...titleNames]),
    ]
      .map((name) => name.replace(/[.]+$/u, "").trim())
      .filter((name) => name.length > 1 && !stopNames.test(name))
      .slice(0, 12);
    const kind =
      kindPatterns.find(([, pattern]) => pattern.test(quote))?.[0] ?? "fact";
    const yearReferences = [...quote.matchAll(/\bin\s+(\d{4})\b/giu)].map(
      (match) => Number(match[1]),
    );
    const futureYear = yearReferences.some((year) => year > capturedYear);
    const pastYear = yearReferences.some((year) => year < capturedYear);
    const temporal =
      uncertainty.test(quote) || futureYear
        ? "uncertain"
        : pastYear || historical.test(quote)
          ? "historical"
          : "current";
    const attribution =
      thirdParty.test(quote) || /["“”]/u.test(quote) ? "uncertain" : "owner";
    candidates.push({
      kind,
      source: "capture",
      start: segment.start,
      end: segment.end,
      subject: entities[0] ?? "",
      predicate: kind,
      value: "",
      entities,
      temporal,
      attribution,
      confidence: 0.65,
      durable: true,
      rationale: rationale.test(quote),
    });
  }
  return {
    candidates,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      embeddingTokens: 0,
      costMicrousd: 0,
    },
  };
}
