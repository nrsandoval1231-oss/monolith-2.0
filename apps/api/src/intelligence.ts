import type { Pool } from "pg";
import type { OwnerModel, QueueHealth } from "@monolith/contracts";
import { createOwnerModel } from "@monolith/db/model";
import { ProcessingRepository } from "@monolith/db/processing";
import { queueHealth } from "@monolith/db/jobs";
import { RecallRepository } from "@monolith/db/recall";
export interface IntelligenceServices {
  model: OwnerModel | null;
  processing: ProcessingRepository | null;
  recall: RecallRepository;
  queueHealth(owner: string): Promise<QueueHealth>;
}
/** Assemble shared owner-scoped services while preserving disabled-mode inspection and retrieval. */
export function createIntelligence(
  pool: Pool,
  env: Record<string, string | undefined>,
): IntelligenceServices {
  const model = createOwnerModel(pool, env);
  return {
    model,
    processing: model
      ? new ProcessingRepository(
          pool,
          model,
          undefined,
          env.GITHUB_IMPORT_APPROVED === "true" || model.mode === "fixture",
        )
      : null,
    recall: new RecallRepository(pool, model),
    queueHealth: (owner) => queueHealth(pool, owner),
  };
}
