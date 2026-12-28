import type { DirectRecallPassage } from "@monolith/contracts";

export const passageOrigin = (passage: DirectRecallPassage) =>
  passage.correctionId
    ? "Your correction"
    : passage.github
      ? "GitHub document"
      : passage.noteVersion
        ? "Note revision"
        : "Original capture";
