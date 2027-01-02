import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { judge, gradingProtocol } from "../../longmemeval/models";
import { privatePath } from "../../longmemeval/corpus";

// These controls have no dependency on benchmark or reader outputs.
// Each pair changes one factual proposition while holding the evidence fixed.
const controls = [
  [
    "How many crates arrived?",
    "The courier delivered 18 crates.",
    "18 crates arrived.",
    "16 crates arrived.",
  ],
  [
    "What was the total?",
    "I paid $8.25 for paper and $3.75 for ink.",
    "The total was $12.",
    "The total was $11.",
  ],
  [
    "What did I pay per ticket?",
    "The four tickets cost $60 altogether.",
    "Each ticket cost $15.",
    "Each ticket cost $20.",
  ],
  [
    "How long was the hike?",
    "We covered 2.5 kilometers.",
    "The hike was 2,500 meters.",
    "The hike was 250 meters.",
  ],
  [
    "Which day did I leave?",
    "I left on February 29, 2024.",
    "I left on leap day in 2024.",
    "I left on March 1, 2024.",
  ],
  [
    "Who booked the room?",
    "Marta booked the room. I booked the train.",
    "Marta reserved the room.",
    "I reserved the room.",
  ],
  [
    "What did the assistant recommend?",
    "Assistant: Try the blue route. You: I took the red route.",
    "The assistant recommended the blue route.",
    "The assistant recommended the red route.",
  ],
  [
    "Where is the meeting now?",
    "We moved the meeting from the library to the museum.",
    "The meeting is at the museum.",
    "The meeting is at the library.",
  ],
  [
    "Was the permit issued?",
    "The permit was requested but has not been issued.",
    "The permit has not been issued.",
    "The permit was issued.",
  ],
  [
    "What did I decide to buy?",
    "I considered a bike but decided to buy a scooter.",
    "I chose a scooter.",
    "I chose a bike.",
  ],
  [
    "Which two instruments do I play?",
    "I play the cello and the flute.",
    "I play flute and cello.",
    "I play only the cello.",
  ],
  [
    "Where does my supervisor live?",
    "My supervisor is Nia. Nia lives in Oslo. Jae lives in Lima.",
    "My supervisor lives in Oslo.",
    "My supervisor lives in Lima.",
  ],
  [
    "What time is the train?",
    "The train leaves at 17:30. The bus leaves at 18:00.",
    "The train departs at 5:30 pm.",
    "The train departs at 6 pm.",
  ],
  [
    "How many visits did I make?",
    "I visited once in May and twice in July.",
    "I made three visits.",
    "I made two visits.",
  ],
  [
    "What was the result of the vote?",
    "The proposal passed by a vote of 7 to 2.",
    "The proposal passed.",
    "The proposal failed.",
  ],
  [
    "What is the deadline?",
    "The original deadline was June 8. It was extended to June 15.",
    "The deadline is June 15.",
    "The deadline is June 8.",
  ],
  [
    "What did I order?",
    "I ordered tea without sugar.",
    "I ordered unsweetened tea.",
    "I ordered tea with sugar.",
  ],
  [
    "How much did the repair cost?",
    "The repair quote was $75. The final bill was $90.",
    "The repair cost $90.",
    "The repair cost $75.",
  ],
  [
    "What color was the car?",
    "My car was green. The rental was black.",
    "My car was green.",
    "My car was black.",
  ],
  [
    "What was the outcome?",
    "I applied for the grant. The committee has not decided yet.",
    "The decision is still pending.",
    "The grant was approved.",
  ],
] as const;

const digest = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
async function main() {
  const root = await privatePath(process.cwd(), process.argv[2]!);
  const freeze = JSON.parse(readFileSync(resolve(root, "freeze.json"), "utf8"));
  if (
    JSON.stringify(freeze.gradingProtocol) !== JSON.stringify(gradingProtocol)
  )
    throw Error("Grading protocol differs from freeze");
  const identity = freeze.identities.find(
    (item: { role: string }) => item.role === "JUDGE",
  );
  const base = new URL(process.env.LME_JUDGE_URL!);
  if (
    base.origin !== "http://127.0.0.1:8082" ||
    base.pathname !== "/v1" ||
    identity.model !== process.env.LME_JUDGE_MODEL ||
    identity.revision !== process.env.LME_JUDGE_REVISION
  )
    throw Error("Judge differs from the local freeze");
  const settings = {
    base: base.href,
    model: identity.model,
    revision: identity.revision,
  };
  const key = digest(
    JSON.stringify({
      identity,
      controls,
      protocol: freeze.gradingProtocol,
      source: digest(readFileSync(new URL(import.meta.url))),
    }),
  );
  const dir = resolve(root, "calibration", key);
  mkdirSync(dir, { recursive: true });
  const rows: Array<{
    index: number;
    positive: boolean;
    error?: string;
    correct?: boolean;
    supported?: boolean[];
    latencyMs: number;
  }> = [];
  for (const [
    index,
    [question, quote, reference, wrong],
  ] of controls.entries()) {
    for (const positive of [false, true]) {
      const file = resolve(dir, index + "-" + Number(positive) + ".json");
      let row;
      try {
        row = JSON.parse(readFileSync(file, "utf8"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        const answer = positive ? reference : wrong;
        const result = await judge(
          settings,
          question,
          {
            kind: "single-session-user",
            answer: reference,
            questionId: "control",
            abstention: false,
            sessions: new Set([0]),
            turns: [{ session: 0, turn: 0 }],
          },
          {
            mode: "remote",
            answer,
            evidence: [],
            relationships: [],
            uncertainties: [],
            missingEvidence: false,
            parts: [
              {
                kind: "claim",
                text: answer,
                citations: [],
                passages: [1],
                supported: false,
              },
            ],
            directPassages: [
              {
                captureId: "control",
                noteVersion: 1,
                capturedAt: "2025-01-01T00:00:00Z",
                quote,
                spanStart: 0,
                spanEnd: quote.length,
              },
            ],
          },
        ).catch((error: unknown) => ({
          error:
            error instanceof SyntaxError
              ? "invalid JSON"
              : "invalid or missing judgment",
          latencyMs: 0,
        }));
        row = { index, positive, ...result };
        writeFileSync(file, JSON.stringify(row) + "\n", { flag: "wx" });
      }
      if (
        row.index !== index ||
        row.positive !== positive ||
        (!row.error && row.supported.length !== 1)
      )
        throw Error("Invalid control receipt");
      rows.push(row);
    }
  }
  const errors = (positive: boolean, support: boolean) =>
    rows.filter(
      (r) =>
        !r.error &&
        r.positive === positive &&
        (support ? r.supported?.[0] : r.correct) !== positive,
    ).length;
  const summary = {
    key,
    identity,
    invalid: rows.filter((r) => r.error).length,
    perClass: controls.length,
    accuracy: {
      falsePositive: errors(false, false),
      falseNegative: errors(true, false),
    },
    support: {
      falsePositive: errors(false, true),
      falseNegative: errors(true, true),
    },
    costMicrousd: 0,
    latencyMs: rows.reduce((sum, r) => sum + r.latencyMs, 0),
  };
  const receipt = JSON.stringify(summary) + "\n";
  const summaryPath = resolve(dir, "summary.json");
  if (existsSync(summaryPath)) {
    if (readFileSync(summaryPath, "utf8") !== receipt)
      throw Error("Calibration receipt mismatch");
  } else writeFileSync(summaryPath, receipt, { flag: "wx" });
  console.log(JSON.stringify(summary));
  if (
    summary.invalid ||
    Object.values(summary.accuracy).some((n) => n > 1) ||
    Object.values(summary.support).some((n) => n > 1)
  )
    process.exitCode = 2;
}
main().catch(() => {
  console.error("Calibration stopped. Retain completed controls.");
  process.exitCode = 1;
});
