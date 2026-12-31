import type { Note } from "./reader";
export const seed = 290317;
const bank = {
  train: [
    "Atlas Briar Cloud Delta Eagle Falcon Grove Harbor Iris Jet Kite Lark",
    "Anya Bella Caleb Daria Erin Fiona Gale Hugh Irene Jana Kate Leon",
    "Alpine Brooklyn Cairo Dublin Essen Fife Geneva Hanoi Incheon Jersey Kyoto Lima",
  ],
  dev: [
    "Muse North Ocean Pulse Quest Rose Star Tower Unity Vivid Wave Zinc",
    "Maria Noor Otto Petra Quinn Ravi Salma Toby Uma Vera Will Zane",
    "Madrid Nantes Oslo Paris Quebec Rome Seoul Tokyo Utrecht Venice Warsaw Zurich",
  ],
};
export type Example = {
  question: string;
  notes: Note[];
  expected: string | null;
  supports: number[];
  kind: string;
};
const categories = [
  "entity",
  "earliest",
  "update",
  "money",
  "hour",
  "bridge",
  "missing",
  "uncertain",
];
export function generate(split: keyof typeof bank, count: number) {
  const dev = split === "dev";
  let state = seed + Number(dev);
  const rand = (n: number) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state * n) / 4294967296);
  };
  const shuffle = <T>(values: T[]) => {
    for (let i = values.length - 1; i > 0; --i) {
      const j = rand(i + 1);
      [values[i], values[j]] = [values[j], values[i]];
    }
    return values;
  };
  const rows: Example[] = [];
  for (let i = 0; i < count; i++) {
    const kind = categories[i % categories.length];
    const [[p, r, s], [a, b, c], [u, v, w, z]] = bank[split].map((t) =>
      shuffle(t.split(" ")),
    );
    const records: Omit<Note, "id">[] = [];
    const day = Date.UTC(2017 + rand(8), rand(12), 1 + rand(10));
    function add(offset: number, body: string) {
      const preface = dev
        ? ["You: I checked the email. ", "", "You: 📝 ", "You: "]
        : ["", "You: Reminder. ", "You: "];
      const prefix = body.startsWith("ChatGPT:")
        ? ""
        : preface[rand(preface.length)];
      const record = {
        day: new Date(day + offset * 86400000).toISOString().slice(0, 10),
        text:
          prefix + body + (rand(3) ? "" : "\nI saved the details for later."),
      };
      records.push(record);
      return record;
    }
    const lead = (project: string, name: string) =>
      dev
        ? name + " coordinates " + project + "."
        : project + " is managed by " + name + ".";
    const site = (project: string, city: string) =>
      dev
        ? project + " meets in " + city + "."
        : project + " will be held in " + city + ".";
    const home = (name: string, city: string) =>
      dev
        ? name + " lives in " + city + "."
        : name + " is based in " + city + ".";
    const manager = add(4, lead(p, a));
    add(1, lead(p, b));
    add(6, lead(r, c));
    add(5, lead(s, b));
    add(7, "ChatGPT: " + lead(p, c));
    add(8, "Maybe " + lead(p, b));
    const address = add(3, home(a, w));
    add(8, home(c, u));
    add(5, home(b, z));
    const original = add(0, site(p, u));
    const latest = add(
      6,
      dev && rand(5) === 0 ? p + " relocated to " + v + "." : site(p, v),
    );
    add(7, site(s, z));
    add(9, "ChatGPT: " + site(p, w));
    const amount = "$" + (25 + rand(1000));
    const fee = add(
      5,
      dev
        ? "I paid " + amount + " for " + p + "."
        : p + " had a fee of " + amount + ".",
    );
    add(7, r + " cost $" + (1500 + rand(700)) + ".");
    const time = 10 + rand(10) + ":" + ["00", "15", "30", "45"][rand(4)];
    const start = add(
      2,
      dev ? p + " begins at " + time + "." : p + " starts at " + time + ".",
    );
    add(6, r + " starts at 08:15.");
    add(10, "Tentative venue for " + r + " is " + v + ".");
    // The answer key follows construction, never the candidate parser.
    const cases: Record<string, [string, string | null, typeof records]> = {
      entity: [
        dev ? "Who currently runs " + p + "?" : "Who manages " + p + "?",
        a,
        [manager],
      ],
      earliest: [
        dev
          ? "What was the initial venue for " + p + "?"
          : "Where was " + p + " first held?",
        u,
        [original],
      ],
      update: [
        dev
          ? "Where does " + p + " take place now?"
          : "What is the current venue for " + p + "?",
        v,
        [latest],
      ],
      money: [
        dev
          ? "What was the price for " + p + "?"
          : "How much did " + p + " cost?",
        amount,
        [fee],
      ],
      hour: [
        dev ? "What time does " + p + " start?" : "When does " + p + " begin?",
        time,
        [start],
      ],
      bridge: [
        dev
          ? "Where does the coordinator of " + p + " live?"
          : "Where is the manager of " + p + " based?",
        w,
        [manager, address],
      ],
      missing: [
        dev
          ? "What did I pay for " + s + "?"
          : "What is the fee for " + s + "?",
        null,
        [],
      ],
      uncertain: [
        dev ? "Where is " + r + " held?" : "What is the venue for " + r + "?",
        null,
        [],
      ],
    };
    const [question, expected, sources] = cases[kind];
    shuffle(records);
    rows.push({
      kind,
      question,
      expected,
      supports: sources.map((x) => records.indexOf(x)),
      notes: records.map((x, id) => ({ ...x, id })),
    });
  }
  return rows;
}
