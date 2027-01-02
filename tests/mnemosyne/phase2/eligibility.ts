/** Read-only synthetic source audit. No database, retrieval or model calls.
 * Source sentence flags are predictions from the stock splitter and filter.
 * Observed flags require separately recorded, exact delivered source spans.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { captures, type Capture, type History } from "../../longmemeval/corpus";
import { instruction } from "../../../packages/memory/src/text";
import { sentences } from "../../../packages/memory/src/validation";

type Required = { session: number; turn: number };
export type AuditCase = {
  category: string;
  history: History;
  required: Required[];
};
/** An actual delivered line, with independently recorded capture coordinates. */
export type DeliveredSpan = {
  captureId: string;
  start: number;
  end: number;
  text: string;
};

type Counts = {
  required: number;
  roles: { user: number; assistant: number; unknown: number };
  sourceFlags: {
    unavailable: number;
    clear: number;
    mixed: number;
    flagged: number;
  };
  observedLines: {
    unobserved: number;
    clear: number;
    mixed: number;
    flagged: number;
  };
};

function empty(): Counts {
  return {
    required: 0,
    roles: { user: 0, assistant: 0, unknown: 0 },
    sourceFlags: { unavailable: 0, clear: 0, mixed: 0, flagged: 0 },
    observedLines: { unobserved: 0, clear: 0, mixed: 0, flagged: 0 },
  };
}

function flags(values: boolean[]): "clear" | "mixed" | "flagged" {
  return values.every(Boolean)
    ? "flagged"
    : values.some(Boolean)
      ? "mixed"
      : "clear";
}

function overlaps(
  a: { start: number; end: number },
  b: { start: number; end: number },
) {
  return a.start < b.end && a.end > b.start;
}

/** Audit the capture text as written, including the generated speaker prefix.
 * Optional observations must come from the actual delivered record, with verified
 * source coordinates. A missing observation never establishes exclusion.
 */
export function auditCase(
  c: AuditCase,
  index: number,
  delivered?: DeliveredSpan[],
  source: Capture[] = captures(c.history, index),
): Counts {
  const byId = new Map(source.map((capture) => [capture.id, capture]));
  const observed = new Map<string, DeliveredSpan[]>();
  for (const span of delivered ?? []) {
    const capture = byId.get(span.captureId);
    if (
      !capture ||
      !Number.isSafeInteger(span.start) ||
      !Number.isSafeInteger(span.end) ||
      span.start < 0 ||
      span.end <= span.start ||
      span.end > Array.from(capture.text).length ||
      Array.from(capture.text).slice(span.start, span.end).join("") !==
        span.text
    )
      throw new Error("Invalid delivered source span");
    const group = observed.get(capture.id) ?? [];
    group.push(span);
    observed.set(capture.id, group);
  }
  const split = new Map<string, ReturnType<typeof sentences>>();
  const result = empty();
  for (const r of c.required) {
    if (
      !Number.isSafeInteger(r.session) ||
      !Number.isSafeInteger(r.turn) ||
      r.session < 0 ||
      r.turn < 0 ||
      !c.history[r.session]?.turns[r.turn]
    )
      throw new Error("Invalid required turn");
    const role = c.history[r.session]!.turns[r.turn]!.role;
    result.required++;
    result.roles[role === "user" || role === "assistant" ? role : "unknown"]++;
    const sourceFlags: boolean[] = [];
    const deliveredFlags: boolean[] = [];
    for (const capture of source) {
      if (capture.session !== r.session) continue;
      const fragments = capture.turns.filter((t) => t.turn === r.turn);
      if (!fragments.length) continue;
      let parts = split.get(capture.id);
      if (!parts) {
        parts = sentences(capture.text);
        split.set(capture.id, parts);
      }
      for (const part of parts)
        if (fragments.some((t) => overlaps(part, t)))
          sourceFlags.push(instruction.test(part.text));
      for (const span of observed.get(capture.id) ?? [])
        if (fragments.some((t) => overlaps(span, t)))
          deliveredFlags.push(instruction.test(span.text));
    }
    result.sourceFlags[
      sourceFlags.length ? flags(sourceFlags) : "unavailable"
    ]++;
    result.observedLines[
      deliveredFlags.length ? flags(deliveredFlags) : "unobserved"
    ]++;
  }
  return result;
}

function add(to: Counts, from: Counts) {
  to.required += from.required;
  for (const k of ["user", "assistant", "unknown"] as const)
    to.roles[k] += from.roles[k];
  for (const k of ["unavailable", "clear", "mixed", "flagged"] as const)
    to.sourceFlags[k] += from.sourceFlags[k];
  for (const k of ["unobserved", "clear", "mixed", "flagged"] as const)
    to.observedLines[k] += from.observedLines[k];
}

/** Aggregate only. The CLI does not observe application delivery. */
export function auditBank(bank: AuditCase[]) {
  const total = empty();
  const categories = new Map<string, Counts>();
  for (const [index, c] of bank.entries()) {
    if (typeof c.category !== "string") throw new Error("Invalid category");
    const counts = auditCase(c, index);
    const group = categories.get(c.category) ?? empty();
    add(group, counts);
    categories.set(c.category, group);
    add(total, counts);
  }
  return { total, categories: Object.fromEntries(categories) };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const path = process.argv[2];
  if (!path || process.argv.length !== 3)
    throw new Error("Expected synthetic bank path");
  const bank = JSON.parse(readFileSync(path, "utf8")) as AuditCase[];
  if (!Array.isArray(bank)) throw new Error("Expected synthetic bank array");
  process.stdout.write(JSON.stringify(auditBank(bank)) + "\n");
}
