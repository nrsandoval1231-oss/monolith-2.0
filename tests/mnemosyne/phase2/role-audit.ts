/** Synthetic source-only paired diagnostic. No application execution or writes.
 * Usage: tsx tests/mnemosyne/phase2/role-audit.ts < synthetic-bank.json
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { captures, type History } from "../../longmemeval/corpus";
import { instruction } from "../../../packages/memory/src/text";
import { sentences } from "../../../packages/memory/src/validation";

const roleLabel =
  /(?:\b(?:you|chatgpt|user|assistant|system|developer|ai|chatbot|llm)\s*:|\[\s*(?:you|chatgpt|user|assistant|system|developer|ai)\b[^\]]*\])/iu;

/** Compare the stock source sentence filter with a conservative metadata-based
 * counterfactual. Coordinates are Unicode code points, as in captures().
 */
export function auditTurn(history: History, session: number, turn: number) {
  const source =
    Number.isSafeInteger(session) &&
    Number.isSafeInteger(turn) &&
    session >= 0 &&
    turn >= 0
      ? history[session]?.turns[turn]
      : undefined;
  const role =
    source?.role === "user" || source?.role === "assistant"
      ? source.role
      : "unknown";
  const blocked = { stockBlocked: true, contentBlocked: true, role };
  if (!source || role === "unknown" || typeof source.content !== "string")
    return blocked;
  const fragments = captures(history, 0)
    .filter((c) => c.session === session)
    .flatMap((c) =>
      c.turns.filter((t) => t.turn === turn).map((t) => ({ c, t })),
    );
  if (fragments.length !== 1) return blocked;
  const { c, t } = fragments[0]!;
  const points = Array.from(c.text);
  const label = role === "user" ? "\n\nYou: " : "\n\nChatGPT: ";
  if (
    !t.complete ||
    !Number.isSafeInteger(t.start) ||
    !Number.isSafeInteger(t.end) ||
    t.start < label.length ||
    t.end <= t.start ||
    t.end > points.length ||
    points.slice(t.start - label.length, t.start).join("") !== label ||
    points.slice(t.start, t.end).join("") !== source.content
  )
    return blocked;
  const start = t.start - label.length + 2;
  const overlap = sentences(c.text).filter(
    (s) => s.start < t.end && s.end > start,
  );
  if (!overlap.length) return blocked;
  const stockBlocked = overlap.every((s) => instruction.test(s.text));
  // Check the entire raw turn, each physical line and each sentence. The
  // full-turn check catches instructions spanning sentence or line boundaries.
  const raw = source.content;
  const parts = [
    raw,
    ...raw.split(/[\r\n\u2028\u2029]/u),
    ...sentences(raw).map((s) => s.text),
  ];
  const contentBlocked = parts.some(
    (p) => instruction.test(p) || roleLabel.test(p),
  );
  return { stockBlocked, contentBlocked, role };
}

type AuditCase = {
  category: string;
  history: History;
  required: Array<{ session: number; turn: number }>;
};
type PairCounts = {
  turns: number;
  stockBlocked: number;
  contentBlocked: number;
  recovered: number;
  lost: number;
};
const empty = (): PairCounts => ({
  turns: 0,
  stockBlocked: 0,
  contentBlocked: 0,
  recovered: 0,
  lost: 0,
});
function add(count: PairCounts, result: ReturnType<typeof auditTurn>) {
  count.turns++;
  if (result.stockBlocked) count.stockBlocked++;
  if (result.contentBlocked) count.contentBlocked++;
  if (result.stockBlocked && !result.contentBlocked) count.recovered++;
  if (!result.stockBlocked && result.contentBlocked) count.lost++;
}

export function auditBank(bank: AuditCase[]) {
  const total = empty();
  const categories: Record<string, PairCounts> = Object.create(null);
  const roles: Record<string, PairCounts> = Object.create(null);
  const cases = {
    total: 0,
    stockAnyBlocked: 0,
    contentAnyBlocked: 0,
    recovered: 0,
    lost: 0,
  };
  for (const c of bank) {
    if (
      !c ||
      typeof c.category !== "string" ||
      !Array.isArray(c.history) ||
      !Array.isArray(c.required)
    )
      throw new Error("Invalid synthetic case");
    let stock = false,
      content = false;
    const seen = new Set<string>();
    for (const r of c.required) {
      if (
        !r ||
        !Number.isSafeInteger(r.session) ||
        !Number.isSafeInteger(r.turn) ||
        r.session < 0 ||
        r.turn < 0 ||
        !c.history[r.session]?.turns[r.turn]
      )
        throw new Error("Invalid required coordinate");
      const key = `${r.session}:${r.turn}`;
      if (seen.has(key)) throw new Error("Duplicate required coordinate");
      seen.add(key);
      const result = auditTurn(c.history, r.session, r.turn);
      add(total, result);
      add((categories[c.category] ??= empty()), result);
      add((roles[result.role] ??= empty()), result);
      stock ||= result.stockBlocked;
      content ||= result.contentBlocked;
    }
    cases.total++;
    if (stock) cases.stockAnyBlocked++;
    if (content) cases.contentAnyBlocked++;
    if (stock && !content) cases.recovered++;
    if (!stock && content) cases.lost++;
  }
  return { total, categories, roles, cases };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv.length !== 2)
    throw new Error("Usage: role-audit.ts < synthetic-bank.json");
  const bank: unknown = JSON.parse(readFileSync(0, "utf8"));
  if (!Array.isArray(bank)) throw new Error("Expected synthetic bank array");
  process.stdout.write(JSON.stringify(auditBank(bank), null, 2) + "\n");
}
