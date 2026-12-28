import type { DirectRecallPassage, RecallResponse } from "@monolith/contracts";

/** Sources listed: each cited memory, and each matching note that no cited memory comes from. */
export function sourceCount(
  result: Pick<RecallResponse, "evidence" | "directPassages">,
) {
  const cited = new Set(result.evidence.map((item) => item.captureId));
  return (
    result.evidence.length +
    new Set(
      (result.directPassages ?? [])
        .map((passage) => passage.captureId)
        .filter((id) => !cited.has(id)),
    ).size
  );
}

export const passageOrigin = (passage: DirectRecallPassage) =>
  passage.correctionId
    ? "Your correction"
    : passage.github
      ? "GitHub document"
      : passage.noteVersion
        ? "Note revision"
        : "Original capture";
