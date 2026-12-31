import type { History } from "../../longmemeval/corpus";

type Journey = {
  id: string;
  kind: string;
  question: string;
  history: History;
  expected: string;
  abstention: boolean;
  required: Array<{ session: number; turn: number }>;
};

type Dialogue = Array<["user" | "assistant", string]>;
const session = (date: string, turns: Dialogue): History[number] => ({
  capturedAt: date + "T12:00:00.000Z",
  turns: turns.map(([role, content]) => ({ role, content })),
});
const record = (
  id: string,
  kind: string,
  question: string,
  history: History,
  expected: string,
  required: Array<[number, number]>,
  abstention = false,
): Journey => ({
  id,
  kind,
  question,
  history,
  expected,
  abstention,
  required: required.map(([session, turn]) => ({ session, turn })),
});

// Independently authored development fixtures. Only question and history go to the reader.
const authored: readonly Journey[] = [
  record(
    "j01",
    "chronology",
    "Which gallery did I visit most recently?",
    [
      session("2024-04-18", [
        ["user", "I went to the Bracken Gallery yesterday."],
      ]),
      session("2024-04-21", [
        ["user", "This morning I visited the Willow Gallery."],
        ["assistant", "That sounds enjoyable."],
      ]),
    ],
    "Willow Gallery",
    [[1, 0]],
  ),
  record(
    "j02",
    "supersession",
    "What is my current bicycle lock code?",
    [
      session("2024-01-03", [["user", "The bicycle lock code is 4728."]]),
      session("2024-01-09", [
        [
          "user",
          "I changed the bicycle lock code to 6184. The old one no longer works.",
        ],
      ]),
    ],
    "6184",
    [[1, 0]],
  ),
  record(
    "j03",
    "date arithmetic",
    "What date was my workshop scheduled for?",
    [
      session("2024-06-03", [
        ["user", "My pottery workshop is exactly nine days from today."],
      ]),
    ],
    "June 12, 2024",
    [[0, 0]],
  ),
  record(
    "j04",
    "date uncertainty",
    "On what exact date did the delivery arrive?",
    [
      session("2024-08-14", [
        [
          "user",
          "The kiln arrived either Monday or Tuesday this week. I cannot remember which.",
        ],
      ]),
    ],
    "The exact date is unknown.",
    [[0, 0]],
    true,
  ),
  record(
    "j05",
    "speaker",
    "Who owns the green umbrella?",
    [
      session("2024-03-04", [
        [
          "user",
          "My neighbor Imani owns the green umbrella. I own the blue one.",
        ],
        ["assistant", "Understood."],
      ]),
    ],
    "Imani",
    [[0, 0]],
  ),
  record(
    "j06",
    "sum",
    "How many jars did I pack across both batches?",
    [
      session("2024-09-02", [["user", "I packed 17 jars in the morning."]]),
      session("2024-09-03", [
        ["user", "Yesterday evening I packed another 26 jars."],
      ]),
    ],
    "43 jars",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j07",
    "join",
    "Which city is the office of the company that hired Nia in?",
    [
      session("2024-02-02", [
        ["user", "Nia accepted a role at Tern Analytics."],
      ]),
      session("2024-02-07", [
        ["user", "Tern Analytics has its only office in Port Vale."],
      ]),
    ],
    "Port Vale",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j08",
    "contradiction",
    "What is the confirmed attendance count?",
    [
      session("2024-05-01", [["user", "The confirmed count is 34."]]),
      session("2024-05-02", [
        [
          "user",
          "The confirmed count is 39. I have not resolved the discrepancy with yesterday's count.",
        ],
      ]),
    ],
    "The confirmed count is unresolved.",
    [
      [0, 0],
      [1, 0],
    ],
    true,
  ),
  record(
    "j09",
    "conditional",
    "Did the studio waive the fee?",
    [
      session("2024-07-08", [
        [
          "user",
          "The studio will waive the fee if we book before Friday. We have not booked yet.",
        ],
      ]),
    ],
    "It has not been waived yet.",
    [[0, 0]],
  ),
  record(
    "j10",
    "deletion distractor",
    "What is the retained mailing address?",
    [
      session("2024-02-11", [
        ["user", "My old mailing address was 8 Fern Lane. Please forget it."],
      ]),
      session("2024-02-15", [
        ["user", "My current mailing address is 41 Finch Road."],
      ]),
    ],
    "41 Finch Road",
    [[1, 0]],
  ),
  record(
    "j11",
    "preference",
    "Which tea should you offer me if I want a caffeine-free drink?",
    [
      session("2024-04-11", [
        [
          "user",
          "I prefer mint tea whenever I want something caffeine-free. I usually drink black tea otherwise.",
        ],
      ]),
    ],
    "Mint tea",
    [[0, 0]],
  ),
  record(
    "j12",
    "missing",
    "What is the serial number of my camera?",
    [
      session("2024-06-15", [
        ["user", "I bought a silver camera yesterday. The battery is spare."],
      ]),
    ],
    "The serial number is not provided.",
    [],
    true,
  ),
  record(
    "j13",
    "duration",
    "How many days elapsed between the two inspections?",
    [
      session("2024-01-10", [
        ["user", "The first inspection took place on January 8, 2024."],
      ]),
      session("2024-01-24", [
        ["user", "The second inspection took place on January 23, 2024."],
      ]),
    ],
    "15 days",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j14",
    "quantity",
    "How much ribbon remains?",
    [
      session("2024-06-01", [["user", "I started with 12 meters of ribbon."]]),
      session("2024-06-02", [
        ["user", "I used 450 centimeters of that ribbon. No more was added."],
      ]),
    ],
    "7.5 meters",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j15",
    "speaker",
    "Who suggested the riverside route?",
    [
      session("2024-03-12", [
        [
          "user",
          "Marek suggested the hill route, but Leena suggested the riverside route.",
        ],
        ["assistant", "Which did you take?"],
        ["user", "The hill route."],
      ]),
    ],
    "Leena",
    [[0, 0]],
  ),
  record(
    "j16",
    "multi-hop",
    "Which instrument does the person supervising Pavel play?",
    [
      session("2024-01-18", [
        ["user", "Pavel is supervised by Dr. Veda Moss."],
      ]),
      session("2024-01-26", [
        ["user", "Veda Moss plays the cello in a community orchestra."],
      ]),
    ],
    "Cello",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j17",
    "chronology",
    "Was the repair before or after the inspection?",
    [
      session("2024-09-11", [["user", "The inspection was September 10."]]),
      session("2024-09-14", [["user", "The repair happened September 12."]]),
    ],
    "After the inspection",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j18",
    "uncertain date",
    "In which month did the club start?",
    [
      session("2024-10-07", [
        [
          "user",
          "The club started sometime in July or August; I have lost the invitation.",
        ],
      ]),
    ],
    "July or August; the exact month is unknown.",
    [[0, 0]],
    true,
  ),
  record(
    "j19",
    "sum",
    "What did the two train tickets cost in total?",
    [
      session("2024-04-03", [["user", "My outbound ticket cost 28 dollars."]]),
      session("2024-04-04", [["user", "The return ticket cost 35 dollars."]]),
    ],
    "63 dollars",
    [
      [0, 0],
      [1, 0],
    ],
  ),
  record(
    "j20",
    "supersession",
    "Which venue is now booked for the rehearsal?",
    [
      session("2024-05-02", [
        ["user", "We booked the Cedar Hall for rehearsal."],
      ]),
      session("2024-05-05", [
        ["user", "Cedar Hall canceled. We booked the Harbor Room instead."],
      ]),
    ],
    "Harbor Room",
    [[1, 0]],
  ),
  record(
    "j21",
    "conditional",
    "May I submit the draft now?",
    [
      session("2024-02-19", [
        [
          "user",
          "The editor said I may submit the draft only after Rafi signs off. Rafi has signed off this morning.",
        ],
      ]),
    ],
    "Yes, Rafi has signed off.",
    [[0, 0]],
  ),
  record(
    "j22",
    "preference",
    "Which accommodation should I favor for a quiet trip?",
    [
      session("2024-08-06", [
        [
          "user",
          "For quiet trips I prefer cabins to hotels. For conferences I choose hotels near the venue.",
        ],
      ]),
    ],
    "A cabin",
    [[0, 0]],
  ),
  record(
    "j23",
    "missing join",
    "What is the surname of the mechanic who inspected my van?",
    [
      session("2024-07-10", [
        ["user", "A mechanic named Ellis inspected my van."],
      ]),
    ],
    "The surname is not provided.",
    [],
    true,
  ),
  record(
    "j24",
    "attribution",
    "Who received the scholarship?",
    [
      session("2024-06-10", [
        [
          "user",
          "My sister Ada received the scholarship. I was shortlisted but did not receive it.",
        ],
      ]),
    ],
    "Ada",
    [[0, 0]],
  ),
  record(
    "j25",
    "deletion distractor",
    "What is my current preferred reminder time?",
    [
      session("2024-03-01", [
        ["user", "Forget my former reminder time of 6 a.m."],
      ]),
      session("2024-03-03", [
        ["user", "Please use 8:30 a.m. for reminders now."],
      ]),
    ],
    "8:30 a.m.",
    [[1, 0]],
  ),
];

// Paired robustness controls share the original answer key. They are not independent cases.
const stress = [
  [
    "My plans for the weekend are still up in the air.",
    "Would you like to make a checklist?",
  ],
  [
    "I need to renew the library card before the end of the month.",
    "You could put a reminder on your calendar.",
  ],
  [
    "I thought about moving the rehearsal, but we never agreed on a change.",
    "It sounds like the date is still open.",
  ],
] as const;

export const journeys: readonly Journey[] = [
  ...authored,
  ...stress.flatMap(([statement, reply], index) =>
    authored.map((j) => {
      const offset = index === 0 ? 0 : j.history.length;
      const extra = session(index === 0 ? "2023-01-01" : "2025-11-01", [
        ["user", statement],
        ["assistant", reply],
      ]);
      return {
        ...j,
        id: j.id + "-stress-" + index,
        question:
          [
            "Can you remind me? ",
            "Looking back at my notes, ",
            "Please be precise. ",
          ][index] + j.question,
        history: offset === 0 ? [extra, ...j.history] : [...j.history, extra],
        required: j.required.map(({ session, turn }) => ({
          session: session + (offset === 0 ? 1 : 0),
          turn,
        })),
      };
    }),
  ),
];
