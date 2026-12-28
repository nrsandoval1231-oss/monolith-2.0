import type { Pool } from "pg";
import type { OwnerModel, QueueHealth } from "@monolith/contracts";
import { createOwnerModel } from "@monolith/db/model";
import { ProcessingRepository } from "@monolith/db/processing";
import { queueHealth } from "@monolith/db/jobs";
import { RecallRepository } from "@monolith/db/recall";
import { resetIndexAttempts } from "@monolith/db/note-index";
import { NoteRecall } from "@monolith/db/note-recall";
export interface IntelligenceServices {
  model: OwnerModel | null;
  processing: ProcessingRepository | null;
  recall: RecallRepository;
  /** Present only when note answers are enabled. */
  noteRecall?: NoteRecall | null;
  queueHealth(owner: string): Promise<QueueHealth>;
  /** Lets the note indexer try a capture it gave up on again. */
  retryIndex?(owner: string, capture: string): Promise<void>;
}
/** Assemble shared owner-scoped services while preserving disabled-mode inspection and retrieval. */
export function createIntelligence(
  pool: Pool,
  env: Record<string, string | undefined>,
): IntelligenceServices {
  const model = createOwnerModel(pool, env);
  const githubApproved =
    env.GITHUB_IMPORT_APPROVED === "true" || model?.mode === "fixture";
  return {
    model,
    processing: model
      ? new ProcessingRepository(pool, model, undefined, githubApproved)
      : null,
    recall: new RecallRepository(pool, model, undefined, { githubApproved }),
    noteRecall: model?.answerFromNotes
      ? new NoteRecall(pool, model, { githubApproved })
      : null,
    queueHealth: (owner) => queueHealth(pool, owner),
    retryIndex: (owner, capture) => resetIndexAttempts(pool, owner, capture),
  };
}
