import type { EvidenceRecord } from "@monolith/contracts";

/** Read only delivered turn markers. A gap invalidates the previous voice. */
export function multiInput(
  record: EvidenceRecord,
  structured: boolean,
  delivered?: (
    line: EvidenceRecord["items"][number]["passage"][number],
  ) => void,
  includeTurns = false,
) {
  const items: number[] = [];
  const lines: Array<{
    text: string;
    date: string;
    speaker: "user" | "assistant";
    turn?: number;
  }> = [];
  let omitted = 0;
  let nextTurn = 0;
  for (const item of record.items) {
    let speaker: "user" | "assistant" | undefined;
    let turn: number | undefined;
    let incomplete = false;
    for (const line of item.passage) {
      if (line.separated) {
        speaker = undefined;
        turn = undefined;
      }
      let text = line.text;
      if (structured) {
        if (
          text === "Recorded speaker = user." ||
          text === "Recorded speaker = assistant."
        ) {
          speaker = text === "Recorded speaker = user." ? "user" : "assistant";
          turn = nextTurn++;
          continue;
        }
      } else {
        if (text === "ChatGPT · Imported chat") {
          speaker = undefined;
          turn = undefined;
          continue;
        }
        const prefix = /^(You|ChatGPT):[ \t]*/u.exec(text);
        if (prefix) {
          speaker = prefix[1] === "You" ? "user" : "assistant";
          turn = nextTurn++;
          text = text.slice(prefix[0].length);
        }
      }
      if (!text.trim()) continue;
      if (!speaker) {
        incomplete = true;
        continue;
      }
      delivered?.(line);
      items.push(item.n);
      lines.push({
        text,
        speaker,
        date: item.savedDay ?? item.savedAt.slice(0, 10),
        ...(includeTurns ? { turn: turn! } : {}),
      });
    }
    if (incomplete || !item.passage.length) omitted++;
  }
  return {
    lines,
    items,
    omitted,
    payload: { question: record.question, lines },
  };
}
