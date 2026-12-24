import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(
  new URL("./sprint-004-full-context.mjs", import.meta.url),
);

test("full-context arms redact labels and check exact Unicode citation offsets", async () => {
  const seen = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    seen.push(body);
    const system = body.messages[0].content;
    const content = system.includes("Find evidence")
      ? {
          disposition: "answered",
          evidence: [{ id: "n1", quote: "The room prefers tea." }],
        }
      : system.includes("Answer the question using only the")
        ? {
            disposition: "answered",
            answer: "The room prefers tea.",
            evidence: [{ id: "n1", quote: "The room prefers tea." }],
          }
        : { disposition: "answered", answer: "The room prefers tea." };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify(content),
              reasoning_content: "separate reasoning",
            },
          },
        ],
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const directory = await mkdtemp(join(tmpdir(), "monolith-full-context-"));
  try {
    const notes = join(directory, "notes.jsonl");
    const questions = join(directory, "questions.jsonl");
    const output = join(directory, "results.json");
    const notesText =
      [
        { id: "n1", title: "Garden", body: "📌 The room prefers tea." },
        { id: "n2", title: "Other", body: "The room prefers coffee." },
      ]
        .map(JSON.stringify)
        .join("\n") + "\n";
    const questionsText =
      JSON.stringify({
        id: "q1",
        question: "What does the room prefer?",
        expected: "tea",
        relevantNoteIds: ["n1"],
      }) + "\n";
    await writeFile(notes, notesText);
    await writeFile(questions, questionsText);
    const child = spawn(
      process.execPath,
      [
        runner,
        "--notes",
        notes,
        "--questions",
        questions,
        "--endpoint",
        `http://127.0.0.1:${server.address().port}/v1/chat/completions`,
        "--output",
        output,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    const [code] = await once(child, "close");
    if (code !== 0)
      throw new Error(
        JSON.stringify({
          stdout: Buffer.concat(stdout).toString("utf8"),
          stderr: Buffer.concat(stderr).toString("utf8"),
        }),
      );
    const report = JSON.parse(await readFile(output, "utf8"));
    assert.equal(report.errors, 0);
    assert.equal(report.rows.length, 2);
    assert.equal(report.exact_citations, 2);
    assert.ok(report.rows.every((row) => row.evidence[0].start === 10));
    assert.equal(seen.length, 3);
    const serializedRequests = JSON.stringify(seen);
    assert.equal(serializedRequests.includes("relevantNoteIds"), false);
    assert.equal(serializedRequests.includes('"expected"'), false);
    assert.equal(serializedRequests.includes('"expected":"tea"'), false);
    assert.match(Buffer.concat(stdout).toString("utf8"), /"errors":0/u);

    const hash = (text) => createHash("sha256").update(text).digest("hex");
    const rankings = join(directory, "rankings.json");
    const rankedOutput = join(directory, "ranked.json");
    await writeFile(
      rankings,
      JSON.stringify({
        schema: "monolith.sprint-004.retrieval.v1",
        corpus: {
          notesSha256: hash(notesText),
          questionsSha256: hash(questionsText),
        },
        rows: [{ config: "dense", questionId: "q1", ranked: ["n2"] }],
      }),
    );
    const ranked = spawn(
      process.execPath,
      [
        runner,
        "--notes",
        notes,
        "--questions",
        questions,
        "--endpoint",
        `http://127.0.0.1:${server.address().port}/v1/chat/completions`,
        "--output",
        rankedOutput,
        "--arm",
        "direct",
        "--rankings",
        rankings,
        "--rank-arm",
        "dense",
        "--depth",
        "1",
        "--reasoning-effort",
        "low",
      ],
      { stdio: "ignore" },
    );
    assert.equal((await once(ranked, "close"))[0], 0);
    const rankedReport = JSON.parse(await readFile(rankedOutput, "utf8"));
    assert.equal(rankedReport.errors, 0);
    assert.equal(rankedReport.rows[0].invalid_span_count, 1);
    assert.equal(rankedReport.rows[0].input_note_count, 1);
    assert.equal(seen.at(-1).reasoning_effort, "low");
    assert.deepEqual(
      JSON.parse(seen.at(-1).messages[1].content).notes.map(({ id }) => id),
      ["n2"],
    );
  } finally {
    server.close();
    await once(server, "close");
    await rm(directory, { recursive: true, force: true });
  }
});
