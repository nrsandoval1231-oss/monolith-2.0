/**
 * A second, short call that asks the model whether the notes really say what one claim says. The wording
 * guards decide what may never be released; this decides the claims that wording cannot.
 */
import type { ClaimCheckInput, NoteAnswerInput } from "@monolith/contracts";

export const CLAIM_CHECK_PROMPT = `You check one statement against a person's own notes. "I" in a note is the person; the statement may call them "you", "I" or "the user". Reply "yes" only if the notes say every part of the statement. Reply "no" if any part is wrong or not said. Judge the statement as a careful friend would who has read all these notes together. Look for these faults: the fact belongs to another person or thing; the number, amount or date is about something else; the notes say the opposite; a plan, offer or possibility is told as done; a year, reason or detail the notes do not give. Short, incomplete notes are normal: what a sentence is about may come from the sentence or title before it. A note describes the day it was saved unless it says otherwise: what it reports as done, decided, confirmed or true "as of today" has that date, and a day without a year has the year that fits the saved date. A thing may be renamed in one note and called by either name in the others. Relative days (today, next Friday) count from the date the note was saved. Different wording for the same meaning is fine, and so is a correct sum, difference or share of numbers in the notes.`;

export const CLAIM_CHECK_SCHEMA = {
  type: "object",
  properties: { supported: { type: "string", enum: ["yes", "no"] } },
  required: ["supported"],
  additionalProperties: false,
};

/** Notes sent with a claim besides the ones it cites. */
const OTHER_NOTES = 8;

/**
 * The notes one claim is checked against: those it cites, then the best ranked others, oldest first.
 * `ranked` is the positions in `input.notes` from best to worst.
 */
export function claimCheckInput(
  input: NoteAnswerInput,
  claim: { text: string; calc: string; lines: number[] },
  ranked: number[] = input.notes.map((_, i) => i),
): ClaimCheckInput {
  const wanted = new Set(claim.lines);
  const cited = ranked.filter((i) =>
    input.notes[i]!.lines.some((line) => wanted.has(line.n)),
  );
  const chosen = [
    ...cited,
    ...ranked.filter((i) => !cited.includes(i)).slice(0, OTHER_NOTES),
  ].sort((a, b) => a - b);
  return {
    notes: chosen.map((i) => {
      const note = input.notes[i]!;
      return {
        savedDay: note.savedDay ?? note.savedAt.slice(0, 10),
        lines: note.lines.map(({ text, label }) => ({
          text,
          ...(label ? { label } : {}),
        })),
      };
    }),
    claim: claim.text,
    calc: claim.calc,
  };
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  timeZone: "UTC",
});

/** The notes come first so a server can reuse its prompt cache for the next claim. */
export function claimCheckMessage(input: ClaimCheckInput): string {
  const notes = input.notes.map((note) => {
    const lines = note.lines.map((line) =>
      line.label ? `(${line.label}) ${line.text}` : line.text,
    );
    // A first line without closing punctuation is the note's title.
    const first = note.lines[0];
    const title =
      lines.length > 1 &&
      first &&
      !first.label &&
      !/[.!?]$/u.test(first.text) &&
      first.text.length <= 80
        ? lines.shift()
        : undefined;
    const day = WEEKDAY.format(new Date(`${note.savedDay}T12:00:00Z`));
    return `Note saved ${note.savedDay} (${day})${title ? ` — ${title}` : ""}\n${lines.join(" ")}`;
  });
  return (
    `${notes.join("\n\n")}\n\nStatement: ${input.claim}` +
    (input.calc ? `\nCalculation given: ${input.calc}` : "")
  );
}

type Token = { token: string; logprob: number };

/**
 * The probability of "yes" from the reply and, when the server returns them, its token probabilities.
 * Null when the reply is neither yes nor no.
 */
export function claimProbability(
  output: unknown,
  logprobs?: unknown,
): number | null {
  const answer = (output as { supported?: unknown } | null)?.supported;
  if (answer !== "yes" && answer !== "no") return null;
  const bare = (token: string) => token.trim().replaceAll('"', "");
  const content = (
    logprobs as { content?: Array<Token & { top_logprobs?: Token[] }> } | null
  )?.content;
  const at = Array.isArray(content)
    ? [...content]
        .reverse()
        .find((t) => /^"?(?:yes|no)"?$/u.test(String(t.token).trim()))
    : undefined;
  const mass = (word: string) =>
    (at?.top_logprobs ?? [])
      .filter((t) => bare(String(t.token)) === word)
      .reduce((total, t) => total + Math.exp(t.logprob), 0);
  const yes = mass("yes");
  const total = yes + mass("no");
  return total > 0 ? yes / total : answer === "yes" ? 1 : 0;
}
