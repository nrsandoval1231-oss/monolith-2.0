import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { proposals, respond, type Line } from "./span";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const digest = (v: unknown) => sha(JSON.stringify(v));
function conversations(dev: boolean) {
  const topics = dev
    ? [
        "ceramics",
        "design",
        "music",
        "knitting",
        "football",
        "sailing",
        "writing",
        "fishing",
        "coding",
        "woodworking",
        "baking",
      ]
    : [
        "history",
        "dancing",
        "cinema",
        "cycling",
        "biology",
        "gardening",
        "painting",
        "running",
        "climbing",
        "karate",
        "skiing",
      ];
  const values = dev
    ? [
        "Seattle",
        "Tampa",
        "Prague",
        "Leeds",
        "Perth",
        "Malaga",
        "New York",
        "Dover",
      ]
    : [
        "Phoenix",
        "Toronto",
        "Athens",
        "Austin",
        "Manchester",
        "Lima",
        "Delhi",
        "Cork",
      ];
  let seed = dev ? 5462 : 991;
  const rand = (limit: number) =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % limit;
  return Array.from({ length: dev ? 350 : 700 }, (_, i) => {
    const topic = topics[i % topics.length],
      other = topics[(i + 1) % topics.length];
    const [city, wrong] = [values[rand(4)], values[4 + rand(4)]];
    const price = "$" + (40 + rand(100)),
      n = String(10 + rand(90));
    const rows: [string, string, string | null, string, boolean][] = [
      [
        "place",
        dev
          ? "Where did I take the " + topic + " course?"
          : "Where was my " + topic + " class?",
        city,
        dev
          ? "My " + topic + " course took place in " + city + "."
          : "I attended the " + topic + " class in " + city + ".",
        false,
      ],
      [
        "quantity",
        dev
          ? "How many " + topic + " lessons did I attend?"
          : "How many " + topic + " classes have I taken?",
        n,
        dev
          ? "So far I have attended " + n + " " + topic + " lessons."
          : "I took " + n + " classes in " + topic + ".",
        false,
      ],
      [
        "fee",
        dev
          ? "How much did I pay for my " + topic + " course?"
          : "What was the cost of my " + topic + " lessons?",
        price,
        dev
          ? "I paid " + price + " for my " + topic + " course."
          : "My " + topic + " lessons cost " + price + ".",
        false,
      ],
      [
        "advice",
        dev
          ? "Which destination did you suggest for " + topic + "?"
          : "What city did you recommend for " + topic + "?",
        city,
        dev
          ? "For your " + topic + " destination, I suggest " + city + "."
          : "For a " + topic + " city I recommend " + city + ".",
        true,
      ],
      [
        "name",
        dev
          ? "What is my " + topic + " group's name?"
          : "What was my " + topic + " team called?",
        city + " Club",
        dev
          ? "My " + topic + " group is called " + city + " Club."
          : "My " + topic + " team was " + city + " Club.",
        false,
      ],
      [
        "uncertain",
        dev
          ? "Where is the " + topic + " meetup?"
          : "Where is the " + topic + " workshop?",
        null,
        "Maybe the " +
          topic +
          " " +
          (dev ? "meetup" : "workshop") +
          " is in " +
          wrong +
          ".",
        false,
      ],
      [
        "absent",
        dev
          ? "How many " + topic + " magazines do I own?"
          : "How many " + topic + " manuals did I buy?",
        null,
        "I just started " + topic + ".",
        false,
      ],
    ];
    const [kind, question, expected, statement, assistant] =
      rows[i % rows.length];
    const notes: Line[] = [];
    const add = (text: string, assistant: boolean, day: number) => {
      const line = {
        id: notes.length,
        day: "2025-05-" + String(day).padStart(2, "0"),
        assistant,
        text: (assistant ? "ChatGPT: " : "You: ") + text,
      };
      notes.push(line);
      return line;
    };
    add(statement.replaceAll(topic, other), assistant, 15);
    add(
      statement
        .replaceAll(city, wrong)
        .replace(price, "$302")
        .replace(/\b\d+\b/gu, "250"),
      !assistant,
      21,
    );
    add(
      "I might sign up for the " + topic + " course in " + wrong + ".",
      false,
      22,
    );
    add("Would you like to try " + topic + "?", true, 16);
    add(
      "I picked up " + (3 + rand(250)) + " " + other + " magazines.",
      false,
      2 + rand(20),
    );
    add("I joined a " + topic + " discussion yesterday.", false, 12);
    const support = add(statement, assistant, 3 + rand(21));
    for (let j = notes.length - 1; j > 0; j--) {
      const k = rand(j + 1);
      [notes[k], notes[j]] = [notes[j], notes[k]];
    }
    notes.forEach((v, id) => (v.id = id));
    return {
      kind,
      question,
      expected,
      support: expected === null ? null : support.id,
      notes,
    };
  });
}

const train = conversations(false),
  dev = conversations(true);
const prompts = new Set(train.map((e) => e.question));
assert(dev.every((e) => !prompts.has(e.question)));
assert.equal(
  new Set([...train, ...dev].map((e) => digest(e.notes))).size,
  train.length + dev.length,
);
const patterns = train.flatMap((ex) =>
  proposals(ex.question, ex.notes).map(({ features, result }) => ({
    x: features,
    y: Number(ex.support === result.citations[0].id),
  })),
);
const weights = patterns[0].x.map(() => 0);
for (let epoch = 0; epoch < 16; epoch++)
  for (const { x, y } of patterns) {
    const z = x.reduce((sum, v, j) => sum + v * weights[j], 0);
    const err = 1 / (1 + Math.exp(-z)) - y;
    x.forEach((v, j) => (weights[j] -= 0.04 * (err * v + 0.0001 * weights[j])));
  }
let champion = "none",
  best = dev.map(() => false);
const trials = [];
for (const mode of ["lexical", "guarded", "learned", "typed"] as const) {
  const results = dev.map((e) => respond(e.question, e.notes, mode, weights));
  const errors: Record<string, number> = {};
  const bits = dev.map((e, i) => {
    const r = results[i];
    if (r.answer !== null)
      assert(
        r.citations.length === 1 &&
          r.citations[0].quote === e.notes[r.citations[0].id].text &&
          r.citations[0].quote.includes(r.answer),
      );
    const ok =
      r.answer === e.expected && (r.citations[0]?.id ?? null) === e.support;
    if (!ok) errors[e.kind] = (errors[e.kind] ?? 0) + 1;
    return ok;
  });
  const gains = bits.filter((b, i) => b && !best[i]).length,
    losses = bits.filter((b, i) => !b && best[i]).length;
  trials.push({
    mode,
    against: champion,
    grounded: bits.filter(Boolean).length,
    gains,
    losses,
    errors,
    predictions: digest(results),
  });
  if (gains > losses) {
    champion = mode;
    best = bits;
  }
}
const source = Object.fromEntries(
  ["conversation.ts", "span.ts"].map((f) => [
    f,
    sha(readFileSync(new URL(f, import.meta.url), "utf8")),
  ]),
);
writeFileSync(
  new URL("conversation.json", import.meta.url),
  JSON.stringify(
    {
      source,
      train: digest(train),
      development: digest(dev),
      weights,
      trials,
      champion,
    },
    null,
    2,
  ) + "\n",
);
console.table(
  trials.map(({ mode, grounded, gains, losses }) => ({
    mode,
    grounded,
    gains,
    losses,
  })),
);
