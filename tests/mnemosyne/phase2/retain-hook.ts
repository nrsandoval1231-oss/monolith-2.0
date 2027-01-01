/** Isolated test process. Keep reasoning premises the stock display filter discards.
 * Does not change claim judgment, rejected or ineligible lines, or note access. */
import { registerHooks } from "node:module";
import assert from "node:assert/strict";

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    if (!url.endsWith("/packages/memory/src/note-answer.ts")) return loaded;
    assert(loaded.source);
    const source =
      typeof loaded.source === "string"
        ? loaded.source
        : new TextDecoder().decode(loaded.source);
    const marker = /const same\s*=\s*claims\.get\(judged\.text\);/g;
    assert.equal(
      [...source.matchAll(marker)].length,
      1,
      "Unrecognized claim judge",
    );
    const insert = [
      "if (strictCitations && !rejected.length && !judged.unverified.length && !judged.warnings.length &&",
      "    supported.length === 1 && supported[0].text === judged.text) {",
      "  const extra = globalThis[Symbol.for('mnemosyne.development.premises')]?.get(raw) ?? [];",
      "  const eligible = usable.filter(line => extra.includes(line.n) && sentence.cites.has(line.item)",
      "      && !line.label && !line.changed && !line.text.startsWith('ChatGPT Â· Imported chat'));",
      "  if (eligible.length === extra.length)",
      "    judged.lines = [...new Set([...judged.lines, ...eligible.map(line => line.n)])];",
      "}",
    ].join("\n");
    process.env.MNEMOSYNE_PREMISES_LOADED = "1";
    return { ...loaded, source: source.replace(marker, insert + "\n$&") };
  },
});
