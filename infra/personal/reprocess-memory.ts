import { Pool } from "pg";
import { MemoryReprocessingRepository } from "@monolith/db/reprocessing";
import { configuration, createModel } from "@monolith/memory";

function argument(name: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? undefined : process.argv[index + 1];
}

const command = process.argv[2];
const owner = argument("owner");
const runId = argument("run");
const url = process.env.PERSONAL_ADMIN_DATABASE_URL;
if (
  !url ||
  !owner ||
  !["dry-run", "prepare", "resume", "rollback"].includes(command ?? "")
)
  throw new Error(
    "Use reprocess-memory.ts <dry-run|prepare|resume|rollback> --owner <owner> [--run <uuid>] [--approve]",
  );
if (command !== "dry-run" && !process.argv.includes("--approve"))
  throw new Error("Explicit owner approval is required for a state change");
if ((command === "resume" || command === "rollback") && !runId)
  throw new Error("Supply the reviewed run ID");
const parsed = new URL(url);
if (
  !["postgres:", "postgresql:"].includes(parsed.protocol) ||
  parsed.hostname !== "127.0.0.1" ||
  parsed.pathname !== "/monolith_alpha_personal"
)
  throw new Error("Use a dedicated loopback personal database");
const pool = new Pool({
  connectionString: url,
  max: 1,
  connectionTimeoutMillis: 5000,
  ...(command === "dry-run"
    ? { options: "-c default_transaction_read_only=on" }
    : {}),
});
try {
  const repository = new MemoryReprocessingRepository(pool);
  if (command === "rollback") {
    await repository.rollback(owner, runId!);
    console.log("Cancelled the run before publication.");
  } else {
    // Configuration determines version and rates. No provider credentials
    // are necessary to calculate an inventory or prepare the local queue.
    const env = { ...process.env, MODEL_API_KEY: "configuration-only" };
    const config = configuration(env);
    const model = createModel(env);
    if (
      !config ||
      config.mode !== "remote" ||
      !model ||
      !config.monthlyCostMicroUsd
    )
      throw new Error(
        "Configure the verified target model and UTC monthly ceiling first",
      );
    const target = {
      version: model.version,
      embeddingModel: model.embeddingModel,
      dimensions: model.dimensions,
      inputRate: config.inputPrice,
      outputRate: config.outputPrice,
      embeddingRate: config.embeddingPrice,
      maxOutputTokens: config.maxOutputTokens,
    };
    const result =
      command === "prepare"
        ? { runId: await repository.prepare(owner, target, true) }
        : command === "resume"
          ? await repository.resume(owner, runId!, target)
          : await repository.inventory(owner, target);
    console.log(JSON.stringify(result, null, 2));
  }
} finally {
  await pool.end();
}
