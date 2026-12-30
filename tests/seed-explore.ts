// Local-only, disposable field journal. Run once against an empty preview DB.
// Copy .env.example to .env.explore.local and set the database name to
// monolith_explore_preview and DEV_USER_ID to explore-preview.
// node --env-file=.env.explore.local --import tsx tests/seed-explore.ts
// Use this same environment when starting the local API.
// The app's own publisher must find support in both passages for every link.
import assert from "node:assert/strict";
import { Pool } from "pg";
import { migrate } from "@monolith/db/migrate";
import { GraphRepository } from "@monolith/db/graph";
import { publishNoteRelationships } from "@monolith/db/note-relationships";
import { sourceHash } from "@monolith/memory";

const sites = [
  "Riverside",
  "Alder Creek",
  "Copper Hill",
  "Cypress Bend",
  "Moss Landing",
  "North Pier",
  "Heron Point",
  "Lantern Bay",
  "Willow Marsh",
  "Salt Island",
  "Mill Crossing",
  "Wildflower Meadow",
  "Juniper Ridge",
  "Fox Hollow",
  "Orchard Lane",
  "Cedar Grove",
];
const topics = [
  ["sound map", "the bell at dusk", "record a minute of silence between calls"],
  [
    "walking trail",
    "the fork by the old oak",
    "measure the gradient at the bend",
  ],
  [
    "photo essay",
    "the first light on wet stone",
    "bring the wide lens and a fresh roll of film",
  ],
  [
    "oral history",
    "the arrival of the first bus",
    "compare the two accounts in the archive",
  ],
  [
    "bird count",
    "a pair of swallows",
    "count the nests again before the weather turns",
  ],
  [
    "garden sketch",
    "the patch of pale poppies",
    "mark the shade line in pencil",
  ],
  [
    "community atlas",
    "the gate behind the market",
    "trace the old boundary on a clear sheet",
  ],
  [
    "night walk",
    "the glow of the last streetlamp",
    "check the route with a lantern",
  ],
] as const;
const names = [
  "Mira",
  "June",
  "Leo",
  "Sam",
  "Nora",
  "Tess",
  "Iris",
  "Ada",
  "Arthur",
];
const fieldNotes = [
  "The light changed quickly. In the morning the far side was almost invisible, but by four I could see all the way across. I stopped at the same place twice to make sure I could find it again.",
  "I had a paper copy with me. People were more willing to draw on it than I expected, especially once I folded it small enough to hold in one hand. The best corrections were in the margins.",
  "There is a worn line of gravel where people cut across to the main road. It does not appear on the survey. We followed it as far as the fence and pencilled in the last few steps.",
  "For the second pass I left the camera in my bag. It helped to listen first. I could tell where the road rose because the sound of tyres on the stones disappeared for a moment.",
  "Someone had tied a yellow ribbon to the nearest post. It looked new, with the ends still neatly cut. I took a compass reading from there rather than relying on a marker that might be gone tomorrow.",
  "We came back through the village to ask about dates. Two different years came up, and neither person was entirely sure. I am leaving that line blank until I have seen the original register.",
  "I spread the pages on the kitchen floor after dinner. One corner had been folded under the whole time. It explains why the numbers on the back seemed to skip a day.",
  "Next time, take the early train and leave an hour for the return walk. The evening service only stops on request. The covered bench beside the crossing is a good place to wait out the rain.",
  "Keep the working copy separate from the one we show on Saturday. I still need to check which of the names people are happy to have printed. For now I have just written initials in the margin.",
  "The notebook is almost full. Before starting a new one I want to make a small index of dates, places and people, especially the conversations that spilled onto the next page.",
  "One thing to remember when we exhibit this work in the library is how little space there is between the shelves. A pair of small prints at eye level would work better than a single long panel.",
  "For the next visit, pack a waterproof cover, two pencils, an eraser and the spare battery. The wind picked up on the way back and a couple of the loose sheets ended up in a puddle.",
];
// Fictional design studies for exercising long notes, direct search and travel.
const studies = [
  [
    "Orloom",
    "print proofs",
    "Leave a wider margin around the leaf studies. The first colour sample dried darker than expected.",
  ],
  [
    "Obelisk",
    "type specimen",
    "Try the small capitals at book size before choosing a weight. Print a second copy on uncoated paper.",
  ],
  [
    "Bridge power",
    "site drawings",
    "Mark the temporary supply in pencil until the survey is complete. The new drawing goes in the field binder.",
  ],
  [
    "Foxglove",
    "plant labels",
    "Leave room for the common name above the planting date. Use the longer stakes along the path.",
  ],
  [
    "Athena",
    "library catalog",
    "File the recorded interviews with the books. Include a transcript when the speaker has approved it.",
  ],
  [
    "GridLens",
    "design rules",
    "Group projects by company. Keep permit data off the main card.",
  ],
] as const;
const reviewNotes = [
  "Start by walking through the last draft with someone who has never seen it. Hand over the page before explaining it. Ask what they would look at first, where they would go next, and which parts they would set aside for later.",
  "In the first round people liked the shorter labels, but the volunteers asked us to spell out a few unfamiliar terms. Keep a record of those words in the margin. We should use the same language in the instructions and in the printed example.",
  "Put the most recent copy at the front of the folder and date it clearly. The pencil marks on the tracing paper belong to the earlier version. Keep them for the review, particularly the two alternatives at the bottom of the page.",
  "We have an hour in the studio on Thursday morning. The long table by the window should be free. Bring the original notes and a blank sheet so everyone has space to sketch a different arrangement before we compare ideas.",
  "For the second pass, invite someone who usually works away from a desk. The last set of comments came from people looking at the proof under good light with plenty of time. I want to know what is still legible in a hurry.",
  "The questions at the end were more useful than the votes. One person asked if we could keep both versions. Another wanted to see the pencil sketch that started the conversation. It would be worth bringing a small selection next time.",
  "Keep the remaining work modest. We can finish the labels, check the measurements and get a proof back by Friday. Any change to the order of the pages will need another review and a little more time at the printer.",
  "Leave the working notes in the shared folder for the people who could not attend. The signed copy belongs in the archive. Photograph the marked-up sheets before returning them to the studio, including the backs where the dates are written.",
  "On the next visit, follow up with the two volunteers who stayed behind to help pack. They noticed that the page numbers were in the wrong order and had a simple suggestion for keeping the loose sheets together.",
  "One last check before calling it finished. Read the instructions aloud, then ask a second person to work through them without prompting. Record any hesitation alongside the relevant line and keep that copy with the original brief.",
];
const originals = [
  "Buy lemons",
  "Call the piano tuner",
  "🌿 Basil on the windowsill",
  "Save the blue envelope",
  "New library card",
  "Bring back the bicycle pump",
  "Postcard for May",
  "Check the sourdough starter",
];

function id(kind: string, index: number) {
  return `00000000-0000-4000-800${kind}-${String(index).padStart(12, "0")}`;
}
function collection(kind: string, label: string) {
  return {
    kind,
    label,
    id: kind + ":" + label.toLowerCase().replaceAll(" ", "-"),
  };
}

const owner = "explore-preview";
const url = new URL(process.env.DATABASE_URL ?? "");
assert(
  ["localhost", "127.0.0.1"].includes(url.hostname) &&
    !url.search &&
    url.pathname === "/monolith_explore_preview" &&
    process.env.NODE_ENV === "development" &&
    process.env.DEV_USER_ID === owner &&
    process.env.AUTH_MODE === "development" &&
    process.env.MEMORY_MODE === "disabled",
  "Use a dedicated local monolith_explore_preview database and the explore-preview development identity with processing disabled.",
);
const pool = new Pool({ connectionString: url.href });
try {
  await migrate(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL jit = off");
    await client.query("INSERT INTO users(id) VALUES ($1)", [owner]);
    async function save(
      index: number,
      text: string,
      date: Date,
      processed: boolean,
    ) {
      await client.query(
        `INSERT INTO captures(id,owner_id,type,original_text,captured_at,created_at,idempotency_key,state)
         VALUES($1,$2,'text',$3,$4,$4,$5,$6)`,
        [
          id("1", index),
          owner,
          text,
          date,
          id("2", index),
          processed ? "ready" : "stored",
        ],
      );
    }
    let index = 0;
    const seriesOpeners: string[] = [];
    async function publish(
      project: string,
      topic: string,
      kind: string,
      subject: string,
      quote: string,
      text: string,
      date: Date,
    ) {
      const capture = id("1", index),
        job = id("3", index);
      await save(index, text, date, true);
      await client.query(
        `INSERT INTO processing_jobs(id,owner_id,capture_id,processor_version,status)
            VALUES ($1,$2,$3,'explore-fixture','completed')`,
        [job, owner, capture],
      );
      await client.query(
        `INSERT INTO note_organization(owner_id,capture_id,note_version,source_revision,job_id,title,tags,collections)
            VALUES ($1,$2,0,0,$3,$4,$5,$6)`,
        [
          owner,
          capture,
          job,
          subject,
          [topic],
          JSON.stringify([
            collection("project", project),
            collection("topic", topic),
          ]),
        ],
      );
      await client.query(
        `INSERT INTO memories(id,owner_id,capture_id,kind,text,evidence_kind,span_start,span_end,source_sha256,model,prompt_version,version,confidence,review_state,memory_type,subject,attribution,processing_version,job_id,is_current)
            VALUES ($1,$2,$3,'claim',$4,'quotation',0,$5,$6,'fixture','1',1,1,'unreviewed',$7,$8,'owner','explore-fixture',$9,true)`,
        [
          id("4", index),
          owner,
          capture,
          quote,
          Array.from(quote).length,
          await sourceHash(text),
          kind,
          subject,
          job,
        ],
      );
      await publishNoteRelationships(client, owner, capture, job);
      index++;
    }
    for (const [s, project] of sites.entries()) {
      for (const [t, [topic, detail, task]] of topics.entries()) {
        const name = names[(s + t) % names.length];
        const title = `${project} ${topic}`;
        const entries = [
          ["project", "First impressions", `${title} begins with ${detail}.`],
          [
            "person",
            `A walk with ${name}`,
            `${name} is helping me with the ${title}. We talked about ${detail}.`,
          ],
          [
            "commitment",
            "Next visit",
            `I promised ${name} I would ${task} for the ${title}.`,
          ],
          [
            "event",
            "Field journal",
            `We met at dawn for the ${title} and documented ${detail}.`,
          ],
          [
            "fact",
            "In the archive",
            `The oldest page of the ${title} mentions ${detail}.`,
          ],
          [
            "goal",
            "Before winter",
            `My goal for the ${title} is to ${task} before winter.`,
          ],
          [
            "preference",
            "A quieter opening",
            `I prefer the version of the ${title} that opens with ${detail}.`,
          ],
          [
            "decision",
            "Final edit",
            `We decided to keep ${detail} in the final edition of the ${title}.`,
          ],
        ] as const;
        seriesOpeners.push(id("1", index));
        for (let phase = 0; phase < 4; phase++) {
          const [kind, subtitle, quote] =
            entries[2 * phase + ((s + t + phase) % 2)];
          const subject = `${title} · ${subtitle}`;
          const date = new Date(Date.UTC(2025, 0, 1 + index, 10 + (s % 8)));
          const extra = [0, 0, 0, 0, 0, 1, 1, 2, 4, 6, 12][(index * 7) % 11];
          const text = [
            quote,
            ...Array.from(
              { length: extra },
              (_, i) => fieldNotes[(index + i) % fieldNotes.length],
            ),
          ].join("\n\n");
          await publish(project, topic, kind, subject, quote, text, date);
        }
      }
    }
    for (const [day, text] of originals.entries()) {
      await save(index, text, new Date(Date.UTC(2024, 1, day + 1)), false);
      index++;
    }

    for (const [i, [project, topic, brief]] of studies.entries()) {
      const heading = project + " " + topic;
      const drafts = [
        ["project", project, heading + ". " + brief],
        [
          "decision",
          heading,
          "We approved the " + heading + " after the second proof. " + brief,
        ],
        [
          "commitment",
          project + " review",
          "I will bring the " + heading + " to the studio for a final review.",
        ],
        [
          "goal",
          project + " handoff",
          "Prepare a clean copy of the " + heading + " for the archive.",
        ],
      ] as const;
      seriesOpeners.push(id("1", index));
      for (const [phase, [kind, subject, quote]] of drafts.entries()) {
        const paragraphs =
          phase === 0
            ? [...reviewNotes.slice(i), ...reviewNotes.slice(0, i)]
            : [];
        await publish(
          project,
          topic,
          kind,
          subject,
          quote,
          [quote, ...paragraphs].join("\n\n"),
          new Date(Date.UTC(2026, 5, 1 + i * 4 + phase)),
        );
      }
    }
    // A synthetic owner confirms links to the opening passage of each series.
    // Select only existing, publisher-supported pairs. Leave the remainder suggested.
    await client.query(
      `INSERT INTO note_relationship_reviews(owner_id,relationship_id,version,operation_id,capture_id,note_version,requested_basis,decision,status,basis)
       SELECT owner_id,id,1,gen_random_uuid(),capture_low_id,0,basis,'confirm','accepted',basis
       FROM note_relationships WHERE owner_id=$1 AND capture_low_id=ANY($2::uuid[])`,
      [owner, seriesOpeners],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const graph = await new GraphRepository(pool).projection(owner, {
    scope: "universe",
  });
  assert(
    graph &&
      !graph.bounds.truncated &&
      graph.nodes.length === 536 &&
      graph.captures.length === originals.length,
  );
  assert(
    graph.edges.length > 500 &&
      graph.edges.some((e) => e.status === "accepted") &&
      graph.edges.some((e) => e.status === "suggested") &&
      graph.edges.every((e) => e.grounded && e.evidence.length === 2),
  );
  console.log({
    memories: graph.nodes.length,
    originals: graph.captures.length,
    clusters: graph.clusters.length,
    links: graph.edges.length,
    accepted: graph.edges.filter((e) => e.status === "accepted").length,
  });
} finally {
  await pool.end();
}
