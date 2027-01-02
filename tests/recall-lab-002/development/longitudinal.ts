import type { Example } from "./cases";

// Independently constructed keys. Dates straddle month/year boundaries and leap day.
export function accounts(): Example[] {
  const suite: Example[] = [];
  const topics = [
    "cat food",
    "gardening supplies",
    "groceries",
    "piano lessons",
    "train tickets",
    "bicycle parts",
    "camping gear",
    "coffee",
    "film",
    "printer ink",
    "diesel",
    "parking",
    "paint",
    "books",
    "medicine",
    "postage",
    "lunch",
  ];
  for (let i = 0; i < 240; i++) {
    const topic = topics[i % topics.length]!;
    const day = Date.UTC(2019 + (i % 6), (i * 7) % 12, 25);
    const iso = (offset: number) =>
      new Date(day + offset * 86400000).toISOString().slice(0, 10);
    const gap = 4 + (i % 29);
    const a = 134 + i * 17,
      b = 3145 + i,
      c = 5023 - i * 7;
    const price = (n: number) => "$" + (n / 100).toFixed(2);
    const first =
      "You: On " + iso(0) + ", I spent " + price(a) + " on " + topic + ".";
    const texts = [
      "You: " + iso(gap) + ": I paid " + price(c) + " for " + topic + ".",
      "ChatGPT: On " + iso(-3) + ", I spent $800 on " + topic + ".",
      first,
      "You: On " + iso(2) + ", I paid " + price(b) + " for " + topic + ".",
      "You: On " +
        iso(1) +
        ", I spent $12 on " +
        topics[(i + 1) % topics.length] +
        ".",
      "You: Maybe I should spend $75 on " + topic + ".",
      first,
    ];
    const cases: [string, string, string | null, number[]][] = [
      ["oldest", "How much did I first pay for ", price(a), [2]],
      ["newest", "How much did I last spend on ", price(c), [0]],
      [
        "interval",
        "How many days between my first and last payments for ",
        String(gap),
        [2, 0],
      ],
      ["sum", "How much did I spend in total on ", price(a + b + c), [2, 3, 0]],
      ["count", "On how many dates did I pay for ", "3", [2, 3, 0]],
      ["conflict", "How much did I pay in total for ", null, []],
    ];
    const [kind, prefix, expected, supports] = cases[i % 6]!;
    if (kind === "conflict")
      texts.push("You: On " + iso(2) + ", I paid $222 for " + topic + ".");
    suite.push({
      kind,
      question: prefix + topic + "?",
      expected,
      supports,
      notes: texts.map((text, id) => ({ text, id, day: iso(80 - id) })),
    });
  }
  return suite;
}

// Paired development perturbations. Same histories, not additional independent examples.
export function perturbations() {
  const paraphrases = [
    "What was my earliest payment for ",
    "What was my most recent expense for ",
    "How many days elapsed from the earliest to the latest purchase of ",
    "What was my overall spending on ",
    "How many distinct days did I buy ",
    "How much did I spend altogether on ",
  ];
  return accounts().map((row, i) => ({
    ...row,
    kind: "variation",
    question: paraphrases[i % 6] + row.question.split(/ (?:on|for) /u).at(-1)!,
    notes: row.notes.map((n) => ({
      ...n,
      text: n.text.replace(
        /On ([\d-]+), I spent (\$[.\d]+) on (.+)\.$/u,
        "I spent $2 on $3 on $1.",
      ),
    })),
  }));
}
