/** Explicit preload for isolated Mnemosyne tests. Never imported by the app.
 * The stock judge still sees the full record for access and owner controls.
 */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

function replaceOnce(source: string, pattern: RegExp, replacement: string) {
  assert.equal(
    [...source.matchAll(new RegExp(pattern.source, "g"))].length,
    1,
    "Unrecognized note answer judge",
  );
  return source.replace(pattern, replacement);
}

/** Patch only the cited input to the existing sentence assessor. */
export function scopedJudgeSource(source: string) {
  source = replaceOnce(
    source,
    /interface Judging \{/,
    "interface Judging {\n  premises?: Set<number>;",
  );
  source = replaceOnce(
    source,
    /note,\s*text: line\.text,/,
    "note,\n        speaker: line.speaker,\n        text: line.text,",
  );
  source = replaceOnce(
    source,
    /const judging: Judging = \{/,
    "const judging: Judging = {\n    premises: scopedPremises(raw, lines, usable),",
  );
  source = replaceOnce(
    source,
    /return assess\(\s*text,\s*judging\.usable\.filter\(\(line\) => cites\.has\(line\.item\)\),/,
    `if (judging.premises && !judging.usable.some(line =>
    cites.has(line.item) && judging.premises!.has(line.n))) return null;
  return assess(
    text,
    judging.usable.filter((line) => cites.has(line.item) &&
      (!judging.premises || judging.premises.has(line.n))),`,
  );
  return (
    source +
    `

/** Reader positions refer to the original, one-based linesOf order. */
function scopedPremises(raw: unknown, lines: Numbered[], usable: Numbered[]) {
  const map = Reflect.get(globalThis, Symbol.for("mnemosyne.development.premises"));
  const proposed = map?.get(raw);
  if (proposed === undefined) return undefined;
  if (!Array.isArray(proposed) || proposed.some(n =>
    !Number.isSafeInteger(n) || !lines.some(line => line.n === n)) || new Set(proposed).size !== proposed.length)
    throw new Error("invalid_development_premises");
  if (proposed.some(n => !usable.some(line => line.n === n))) {
    const reject = Reflect.get(globalThis, Symbol.for("mnemosyne.development.reject"));
    if (!reject) throw new Error("ineligible_development_premise");
    reject();
    return new Set<number>();
  }
  return new Set<number>(proposed);
}
`
  );
}

// Importing the helper in a test does not install a process-wide hook.
// Installation requires an explicit --import path to this file.
if (
  process.execArgv.some((arg) => /(?:^|[/\\])span-hook\.(?:ts|js)$/u.test(arg))
) {
  process.env.MNEMOSYNE_PREMISES_LOADED = "1";
  registerHooks({
    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);
      if (!url.endsWith("/packages/memory/src/note-answer.ts")) return loaded;
      // tsx may already have transformed nextLoad's source. Patch the
      // original TypeScript, then transpile it for this test process only.
      const source = readFileSync(fileURLToPath(url), "utf8");
      const patched = scopedJudgeSource(source);
      const compiled = ts.transpileModule(patched, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        },
      });
      return { ...loaded, format: "module", source: compiled.outputText };
    },
  });
}
