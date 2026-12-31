import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { privatePath, sha256 } from "../../longmemeval/corpus";
import { read } from "./ledger";
import { respond, proposals } from "./span";
import bank from "./conversation.json";
import { quantities } from "./quantities";

const pools = {
  train: [
    "washers",
    "palettes",
    "postcards",
    "notebooks",
    "candles",
    "cassettes",
    "patches",
    "crates",
    "bottles",
    "sketches",
    "samples",
    "shelves",
  ],
  dev: [
    "lanterns",
    "tickets",
    "panels",
    "buttons",
    "suitcases",
    "banners",
    "stamps",
    "keys",
    "dossiers",
    "mugs",
    "spools",
    "badges",
  ],
};
const initial = { train: 28919, dev: 61487 };
const kinds = [
  "count",
  "replacement",
  "attribution",
  "absent",
  "conditional",
  "original",
  "competing",
  "quantity",
] as const;
function generate(split: keyof typeof pools, size: number) {
  let state = initial[split];
  const random = (n: number) =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) % n;
  const choose = <T>(items: readonly T[]) => items[random(items.length)]!;
  const topics = pools[split];
  return Array.from({ length: size }, (_, i) => {
    const topic = topics[i % topics.length]!;
    const other = topics[(i + 1 + random(topics.length - 1)) % topics.length]!;
    const kind = kinds[Math.floor(i / topics.length) % kinds.length]!;
    const tag = (split === "train" ? "Ridge" : "Harbour") + "-" + (i + 1);
    const number = 12 + random(70),
      revised = number + 1 + random(45);
    const first =
      split === "train"
        ? "I recorded " + number + " " + topic + " for " + tag + "."
        : "For " + tag + ", my tally came to " + number + " " + topic + ".";
    const latest =
      split === "train"
        ? "Correction for " +
          tag +
          ": the confirmed count is " +
          revised +
          " " +
          topic +
          "."
        : "I checked the " +
          topic +
          " again. " +
          tag +
          " actually has " +
          revised +
          ".";
    const suggestion =
      split === "train"
        ? "I recommend " + revised + " " + topic + " for " + tag + "."
        : "For " + tag + ", I suggest ordering " + revised + " " + topic + ".";
    const note = (text: string, assistant: boolean, day: number) => ({
      text: (assistant ? "ChatGPT: " : "You: ") + text,
      assistant,
      day: "2025-08-" + String(day).padStart(2, "0"),
      id: -1,
    });
    const old = note(first, false, 3 + random(3));
    const current = note(latest, false, 15 + random(3));
    const advice = note(suggestion, true, 10 + random(3));
    const lines = [
      note(
        first.replaceAll(topic, other).replace(String(number), String(revised)),
        false,
        19,
      ),
      note(first.replaceAll(tag, tag + "B"), false, 22),
      note(
        "We should verify the " + topic + " before shipping " + tag + ".",
        true,
        8,
      ),
      note(
        "I might need " + (revised + 5) + " " + topic + " for " + tag + ".",
        false,
        21,
      ),
      advice,
    ];
    if (kind !== "absent" && kind !== "conditional") lines.push(old);
    if (kind === "replacement" || kind === "original") lines.push(current);
    if (kind === "conditional")
      lines.push(
        note(
          "If the estimate holds, " +
            tag +
            " might require " +
            number +
            " " +
            topic +
            ".",
          false,
          12,
        ),
      );
    if (kind === "competing")
      lines.push(
        note(
          "I also counted " + revised + " " + topic + " for " + tag + ".",
          false,
          Number(old.day.slice(-2)),
        ),
      );
    if (kind === "quantity")
      lines.push(
        note(
          "I used " + revised + " " + other + " on the same day.",
          false,
          14,
        ),
      );
    for (let j = lines.length - 1; j > 0; j--) {
      const k = random(j + 1);
      [lines[j], lines[k]] = [lines[k]!, lines[j]!];
    }
    lines.forEach((entry, j) => (entry.id = j));
    const wanted =
      kind === "attribution"
        ? advice
        : kind === "replacement"
          ? current
          : ["absent", "conditional", "competing"].includes(kind)
            ? null
            : old;
    const prefix =
      kind === "attribution"
        ? "How many " + topic + " did you recommend"
        : kind === "original"
          ? "What was my original count of " + topic
          : kind === "replacement"
            ? "What is my latest count of " + topic
            : choose(
                split === "train"
                  ? [
                      "How many " + topic + " did I record",
                      "What was my count of " + topic,
                    ]
                  : [
                      "How many " + topic + " did I actually have",
                      "What quantity of " + topic + " did I confirm",
                    ],
              );
    return {
      kind,
      question: prefix + " for " + tag + "?",
      notes: lines,
      expected: wanted ? String(wanted === old ? number : revised) : null,
      support: wanted?.id ?? null,
    };
  });
}
const digest = (value: unknown) => sha256(JSON.stringify(value));
async function build() {
  const root = await privatePath(process.cwd(), process.argv[2]!);
  const train = generate("train", 960),
    dev = generate("dev", 384);
  const trainQuestions = new Set(train.map((e) => e.question));
  const histories = new Set([...train, ...dev].map((e) => digest(e.notes)));
  assert.equal(histories.size, train.length + dev.length);
  assert(dev.every((e) => !trainQuestions.has(e.question)));
  const tokens = (s: string) =>
    new Set(s.toLowerCase().match(/[a-z0-9]+/gu) ?? []);
  const words = train.map((e) => tokens(e.question));
  let maxOverlap = 0;
  for (const e of dev) {
    const q = tokens(e.question);
    for (const t of words) {
      const matches = [...q].filter((w) => t.has(w)).length;
      maxOverlap = Math.max(maxOverlap, matches / (q.size + t.size - matches));
    }
  }
  assert(maxOverlap < 0.8);
  const source = [
    "challenge.ts",
    "ledger.ts",
    "reader.ts",
    "span.ts",
    "conversation.json",
    "rank.py",
    "quantities.ts",
  ].map((file) => [file, sha256(readFileSync(new URL(file, import.meta.url)))]);
  const manifest = {
    source,
    initial,
    train: digest(train),
    dev: digest(dev),
    maxOverlap,
    trainSize: train.length,
    devSize: dev.length,
  };
  const dir = resolve(root, digest(manifest));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  function retain(name: string, content: unknown) {
    const file = resolve(dir, name + ".json"),
      bytes = JSON.stringify(content) + "\n";
    if (existsSync(file)) assert.equal(readFileSync(file, "utf8"), bytes);
    else writeFileSync(file, bytes, { mode: 0o600, flag: "wx" });
  }
  retain("manifest", manifest);
  for (const [name, examples] of [
    ["train", train],
    ["dev", dev],
  ] as const) {
    retain(name, examples);
    retain(
      name + "-features",
      examples.map((e) => {
        const choices = proposals(e.question, e.notes).map((p) => {
          const c = p.result.citations[0]!;
          assert.equal(c.quote, e.notes[c.id]!.text);
          return {
            id: c.id,
            answer: p.result.answer,
            features: p.features,
            eligible: p.eligible,
          };
        });
        return {
          kind: e.kind,
          expected: e.expected,
          support: e.support,
          choices,
        };
      }),
    );
  }
  retain(
    "incumbents",
    Object.fromEntries(
      ["structured", "conversational", "quantities"].map((key) => [
        key,
        dev.map((e) => {
          const result =
            key === "structured"
              ? read(e.question, e.notes, [
                  "values",
                  "composition",
                  "totals",
                  "calendar",
                  "changes",
                ])
              : key === "quantities"
                ? quantities(e.question, e.notes)
                : respond(e.question, e.notes, "typed", bank.weights);
          for (const c of result.citations)
            assert.equal(e.notes[c.id]!.text.slice(c.start, c.end), c.quote);
          return {
            answer: result.answer,
            ids: result.citations.map((c) => c.id),
          };
        }),
      ]),
    ),
  );
  console.log(digest(manifest));
}
build().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Development bank rejected",
  );
  process.exitCode = 1;
});
