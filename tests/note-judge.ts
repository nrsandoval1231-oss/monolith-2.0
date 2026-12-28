/** The check's verdict split as its tests read it: sentences shown clean and sentences shown with a warning. */
import {
  judgeNoteAnswer,
  type JudgedClaim,
} from "../packages/memory/src/index.js";

const flagged = (claim: JudgedClaim) =>
  claim.unverified.length > 0 || claim.warnings.length > 0;

export function checkNote(...input: Parameters<typeof judgeNoteAnswer>) {
  const result = judgeNoteAnswer(...input);
  return {
    ...result,
    all: result.claims,
    claims: result.claims.filter((claim) => !flagged(claim)),
    warned: result.claims.filter(flagged),
  };
}
