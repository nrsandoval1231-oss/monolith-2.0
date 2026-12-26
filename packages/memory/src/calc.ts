/** A small arithmetic checker for the calculations a model offers with its claims. No eval. */

export interface Operand {
  value: number;
  /** An h:mm time or duration; `value` is in minutes. */
  time: boolean;
}
interface Evaluated {
  value: number;
  operands: Operand[];
  time: boolean;
  /** Set when the text is a single literal, which carries its own precision. */
  literal?: { decimals: number; percent: boolean; raw: string };
}

const TOKEN =
  /\s*(?:(\d+)\s+(\d+)\/(\d+)|(\d{1,3}):([0-5]\d)|(\d+(?:\.(\d+))?)|([-+*/()%]))/y;

/** Recursive descent over + - * / ( ) %, mixed fractions and h:mm; null when it is not arithmetic. */
export function evaluate(expression: string): Evaluated | null {
  if (expression.length > 200) return null;
  type Token = string | (Operand & { decimals: number; raw: string });
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < expression.trimEnd().length) {
    const m = TOKEN.exec(expression);
    if (!m) return null;
    at = TOKEN.lastIndex;
    const raw = m[0].trim();
    if (m[1] !== undefined)
      tokens.push({
        value: Number(m[1]) + Number(m[2]) / Number(m[3]),
        time: false,
        decimals: 2,
        raw,
      });
    else if (m[4] !== undefined)
      tokens.push({
        value: Number(m[4]) * 60 + Number(m[5]),
        time: true,
        decimals: 0,
        raw,
      });
    else if (m[6] !== undefined)
      tokens.push({
        value: Number(m[6]),
        time: false,
        decimals: m[7]?.length ?? 0,
        raw,
      });
    else tokens.push(m[8]!);
  }
  const operands: Operand[] = [];
  let next = 0;
  let depth = 0;
  const unary = (): number | null => {
    const token = tokens[next++];
    let value: number | null;
    if (token === "-") {
      if (++depth > 20) return null;
      const inner = unary();
      return inner === null ? null : -inner;
    }
    if (token === "(") {
      if (++depth > 20) return null;
      value = sum();
      if (value === null || tokens[next++] !== ")") return null;
    } else if (typeof token === "object") {
      operands.push({ value: token.value, time: token.time });
      value = token.value;
    } else return null;
    if (tokens[next] === "%") {
      next++;
      value /= 100;
    }
    return value;
  };
  const chain = (
    part: () => number | null,
    ops: Record<string, (a: number, b: number) => number>,
    additive = false,
  ) => {
    let value = part();
    while (value !== null) {
      const token = tokens[next];
      const op = typeof token === "string" ? ops[token] : undefined;
      if (!op) break;
      const start = ++next;
      const right = part();
      // "1000 + 8%" means eight percent of the thousand.
      const relative =
        additive && next - start === 2 && tokens[next - 1] === "%";
      value =
        right === null ? null : op(value, relative ? value * right : right);
    }
    return value;
  };
  const product = () =>
    chain(unary, { "*": (a, b) => a * b, "/": (a, b) => a / b });
  const sum = (): number | null =>
    chain(product, { "+": (a, b) => a + b, "-": (a, b) => a - b }, true);
  const value = sum();
  if (value === null || next !== tokens.length || !Number.isFinite(value))
    return null;
  const only = tokens[0];
  const percent = tokens.length === 2 && tokens[1] === "%";
  return {
    value,
    operands,
    time: operands.some((o) => o.time),
    ...(typeof only === "object" && (tokens.length === 1 || percent)
      ? { literal: { decimals: only.decimals, percent, raw: only.raw } }
      : {}),
  };
}

/** Does the stated side equal the computed one, allowing ordinary rounding of the stated figure? */
function matches(computed: number, stated: Evaluated, time: boolean) {
  if (!stated.literal) return Math.abs(computed - stated.value) < 1e-6;
  const { decimals, percent } = stated.literal;
  const slack = stated.time ? 1e-6 : 0.5 * 10 ** -decimals + 1e-9;
  const close = (value: number, scale: number) =>
    Math.abs(computed - value) <= slack / scale ||
    // Clock arithmetic may wrap past midnight.
    (time && Math.abs(computed + 1440 - value) <= slack / scale);
  // "20 / 80 = 25%" and "20 / 80 * 100 = 25%" both state a quarter.
  return percent
    ? close(stated.value, 100) || close(stated.value * 100, 1)
    : close(stated.value, 1);
}

const months =
  /\b(?:jan|feb|mar|apr|may|june?|july?|aug|sep|sept|oct|nov|dec|january|february|march|april|august|september|october|november|december)\b|\d{4}-\d{2}-\d{2}/iu;
/** Numbers any note may be converted with without stating them. */
const CONSTANTS = new Set([60, 24, 7, 12, 100, 52, 365]);

/**
 * "wrong" when any stated equality is false. Otherwise the numbers that correct calculations over
 * grounded operands produced; anything that is not arithmetic (dates, prose) contributes nothing.
 * With `times`, a figure used more often than it is stated makes its sum unusable and is reported.
 */
export function checkCalc(
  calc: string,
  grounded: (operand: Operand) => boolean,
  times?: (value: number) => number,
  overused: number[] = [],
): "wrong" | string[] {
  const derived: string[] = [];
  /** The figures each earlier result was made from, with how often. */
  const spent: Array<[number, Map<number, number>]> = [];
  const known: number[] = [];
  /** Results of a product or a share: notes may not write them, and a sum takes each once. */
  const worked = new Set<number>();
  const have = (value: number) => known.some((k) => Math.abs(k - value) < 1e-6);
  for (const segment of calc.slice(0, 600).split(/;|\n|,(?!\d)|\bthen\b/iu)) {
    if (months.test(segment)) continue;
    const parts = segment
      .replace(
        /(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\b\.?/giu,
        (_, h: string, m: string | undefined, half: string) =>
          `${(Number(h) % 12) + (half.toLowerCase() === "p" ? 12 : 0)}:${m ?? "00"}`,
      )
      .replace(
        /(?<!\d)(\d+)\s*(?:hours?|hrs?|h)\s*([0-5]?\d)\s*(?:minutes?|mins?|m)\b/giu,
        (_, h: string, m: string) => `${h}:${m.padStart(2, "0")}`,
      )
      .replace(/%\s*of\s+/giu, "% * ")
      .replace(/(?<=[\d%)])\s*[x×·]\s*(?=[\d(])/giu, " * ")
      .replace(/÷/gu, "/")
      // 68" is 68 inches. A foot mark stays, so that 6' 2" is left unread.
      .replace(/(?<=\d)\s*["”″]/gu, " ")
      .replace(/[$€£¥]|\p{L}+\.?/gu, " ")
      .split("=")
      .map(evaluate);
    if (parts.length < 2 || parts.some((p) => p === null)) continue;
    const steps = parts as Evaluated[];
    // "3 = 21" is a unit conversion or a restatement, not arithmetic to judge or to trust.
    if (steps.slice(0, -1).every((step) => step.literal)) continue;
    const time = steps[0]!.time;
    for (let i = 1; i < steps.length; i++)
      if (!matches(steps[i - 1]!.value, steps[i]!, time)) return "wrong";
    let supported = false;
    const usable = steps.slice(0, -1).every((step, i) =>
      step.operands.every((operand) => {
        if (have(operand.value) || grounded(operand)) return (supported = true);
        // A later side of a chain restates an earlier one.
        return i > 0 || (!operand.time && CONSTANTS.has(operand.value));
      }),
    );
    if (!usable || !supported) continue;
    if (times) {
      // Within one sum: "40 + 40" needs 40 twice. Two shares of one total are two sums.
      const used = new Map<number, number>();
      const over = steps[0]!.operands.filter(({ value, time }) => {
        if (time) return false;
        // An earlier result brings the figures it was made from: none of them is free again.
        const from = spent.find(([made]) => Math.abs(made - value) < 1e-6)?.[1];
        const parts = from ?? new Map([[value, 1]]);
        return [...parts].some(([figure, count]) => {
          if (CONSTANTS.has(figure)) return false;
          // "40 * 3" and "10 * 3" share their three nights; only "48 + 6" from "6 * 8" adds one again.
          if (
            from &&
            figure !== value &&
            worked.has(value) &&
            !steps[0]!.operands.some((o) => o.value === figure)
          )
            return false;
          used.set(figure, (used.get(figure) ?? 0) + count);
          return (
            used.get(figure)! >
            Math.max(times(figure), worked.has(figure) ? 1 : 0)
          );
        });
      });
      if (over.length) {
        overused.push(...over.map((operand) => operand.value));
        continue;
      }
      // A share of a figure is not the figure: "50 * 0.2 = 10; 50 + 10 = 60" adds a tip once. A count
      // of packs does use up how many there are.
      const product = /[*x×\/÷%]/u.test(segment);
      const share =
        /[\/÷%]/u.test(segment) ||
        steps[0]!.operands.some(({ value }) => value < 1);
      for (const made of [steps[0]!.value, steps.at(-1)!.value])
        if (!spent.some(([value]) => value === made)) {
          if (product) worked.add(made);
          spent.push([
            made,
            product
              ? new Map([...(share ? [] : used), [made, 1] as const])
              : used,
          ]);
        }
    }
    const last = steps.at(-1)!;
    known.push(steps[0]!.value, last.value);
    const raw = last.literal?.raw;
    if (raw === undefined) continue;
    derived.push(...(raw.match(/\d+(?:\.\d+)?/gu) ?? []));
    derived.push(String(Math.abs(Number(last.value.toFixed(4)))));
  }
  return derived.map((d) => String(Number(d)));
}
