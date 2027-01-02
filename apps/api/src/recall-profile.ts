/**
 * Explicit, reversible access to the frozen Recall Lab 002 E recall flags.
 * This is an engineering preview, not a qualified default or a provider opt-in.
 * Keep the raw research flags available for exact historical reproductions.
 */
const previewFlags = {
  RECALL_NOTE_ANSWERS: "true",
  RECALL_PASSAGE_ANSWERS: "false",
  RECALL_EVIDENCE_DELIVERY: "true",
  RECALL_EXPERIMENTAL_INTENT: "true",
  RECALL_INTELLIGENT_READING: "true",
  RECALL_EVIDENCE_MULTI_HOP: "false",
  RECALL_EVIDENCE_BYTES: "48000",
} as const;

export function recallProfile(env: Record<string, string | undefined>) {
  // Paused and disabled processing must remain available without a model.
  if (!env.MEMORY_MODE || env.MEMORY_MODE === "disabled") return env;
  if (env.RECALL_PROFILE === undefined) return env;
  if (env.RECALL_PROFILE !== "intact-evidence-preview")
    throw new Error("Invalid recall configuration: RECALL_PROFILE");
  for (const [key, value] of Object.entries(previewFlags)) {
    if (env[key] !== undefined && env[key] !== value)
      throw new Error(`RECALL_PROFILE conflicts with ${key}`);
  }
  return { ...env, ...previewFlags };
}
