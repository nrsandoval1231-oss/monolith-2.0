import { registerHooks } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { intentSource } from "./application-weight";

const weight = process.env.MNEMOSYNE_INTENT_WEIGHT;
if (weight !== "12" && weight !== "3")
  throw Error("Set intent weight to 12 or 3");
registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith("/packages/db/src/note-intent.ts"))
      return nextLoad(url, context);
    const original = readFileSync(new URL(url), "utf8");
    intentSource(original, weight);
    const loaded = nextLoad(url, context);
    if (!loaded.source) throw Error("Intent source unavailable");
    const source =
      typeof loaded.source === "string"
        ? loaded.source
        : new TextDecoder().decode(loaded.source);
    process.env.MNEMOSYNE_HOOK_APPLIED = weight;
    process.env.MNEMOSYNE_INTENT_SOURCE = createHash("sha256")
      .update(original)
      .digest("hex");
    return { ...loaded, source: intentSource(source, weight) };
  },
});
