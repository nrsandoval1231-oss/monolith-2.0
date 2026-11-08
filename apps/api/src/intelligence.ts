import type { Pool } from "pg";
import type { OwnerModel } from "@monolith/contracts";
import { createOwnerModel } from "@monolith/db/model";
import { ProcessingRepository } from "@monolith/db/processing";
import { RecallRepository } from "@monolith/db/recall";
export interface IntelligenceServices {
  model: OwnerModel | null;
  processing: ProcessingRepository | null;
  recall: RecallRepository;
}
/** Assemble shared owner-scoped services while preserving disabled-mode inspection and retrieval. */
export function createIntelligence(
  pool: Pool,
  env: Record<string, string | undefined>,
): IntelligenceServices {
  const model = createOwnerModel(pool, env);
  return {
    model,
    processing: model ? new ProcessingRepository(pool, model) : null,
    recall: new RecallRepository(pool, model),
  };
}
