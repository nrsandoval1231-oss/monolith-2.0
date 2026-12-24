import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const runner = fileURLToPath(
  new URL("./sprint-004-full-context.mjs", import.meta.url),
);

test("source scorer rejects omitted arms and counts unresolvable citations", async () => {
  const directory = await mkdtemp(join(tmpdir(), "monolith-context-score-"));
  try {
    const scorer = fileURLToPath(
      new URL("./sprint-004-full-context-score.mjs", import.meta.url),
    );
    const notes = join(directory, "notes.jsonl");
    const questions = join(directory, "questions.jsonl");
    const results = join(directory, "results.json");
    const note = JSON.stringify({ id: "n", title: "A", body: "Tea." });
    const question = JSON.stringify({ id: "q", relevantNoteIds: ["n"] });
    const hash = (text) => createHash("sha256").update(text).digest("hex");
    const report = {
      schema: "monolith.sprint-004.full-context.v1",
      hashes: { notes: hash(note), questions: hash(question) },
      notes: 1,
      questions: 1,
      runs: 1,
      methods: ["direct", "evidence-first"],
      rows: [
        {
          id: "q",
          arm: "direct",
          disposition: "answered",
          evidence: [
            { id: "n", quote: "Tea.", start: 3, end: 7 },
            { id: "absent", quote: "Copy.", start: 3, end: 8 },
          ],
          latency_ms: 1,
        },
      ],
    };
    const score = () =>
      spawnSync(
        process.execPath,
        [
          scorer,
          "--notes",
          notes,
          "--questions",
          questions,
          "--report",
          results,
        ],
        { encoding: "utf8" },
      );
    await writeFile(notes, note);
    await writeFile(questions, question);
    await writeFile(results, JSON.stringify(report));
    assert.match(score().stderr, /Missing or unexpected benchmark arm/u);
    report.methods.pop();
    await writeFile(results, JSON.stringify(report));
    const scored = score();
    assert.equal(scored.status, 0, scored.stderr);
    const metrics = JSON.parse(scored.stdout).arms.direct;
    assert.equal(metrics.source_precision, "1/2");
    assert.equal(metrics.exact_spans, "1/2");
    assert.equal("empty_gold_abstention" in metrics, false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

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

test("indexed claims reconstruct Unicode spans and reject malformed or out of scope citations", async () => {
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")).messages[1].content,
    );
    requests.push(payload);
    const first = payload.notes[0].sentences.find(({ text }) =>
      text.startsWith("The room"),
    ).id;
    const q = payload.question.question;
    const result =
      q === "valid"
        ? {
            claims: [{ text: "The room prefers tea.", cite_ids: [first] }],
            counterevidence_ids: [],
            disposition: "answered",
          }
        : q === "limit"
          ? { claims: [], counterevidence_ids: [first], disposition: "unknown" }
          : q === "scope"
            ? {
                claims: [{ text: "Coffee", cite_ids: ["n2@7:31"] }],
                counterevidence_ids: [],
                disposition: "answered",
              }
            : q === "uncited"
              ? {
                  claims: [{ text: "Tea", cite_ids: [] }],
                  counterevidence_ids: [],
                  disposition: "answered",
                }
              : {
                  claims: null,
                  counterevidence_ids: [],
                  disposition: "answered",
                };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(result) },
          },
        ],
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const dir = await mkdtemp(join(tmpdir(), "monolith-indexed-"));
  try {
    const notes = join(dir, "notes.jsonl");
    const questions = join(dir, "questions.jsonl");
    const rankings = join(dir, "rankings.json");
    const output = join(dir, "report.json");
    const notesText =
      [
        {
          id: "n1",
          title: "Garden",
          body: "📌\nThe room prefers tea. Then it rests.",
          capturedAt: "2027-01-01T00:00:00Z",
        },
        { id: "n2", title: "Other", body: "The room prefers coffee." },
      ]
        .map(JSON.stringify)
        .join("\n") + "\n";
    const ids = ["valid", "limit", "scope", "uncited", "malformed"];
    const questionsText =
      ids
        .map((id) =>
          JSON.stringify({
            id,
            question: id,
            expected: "secret label",
            relevantNoteIds: ["n1"],
          }),
        )
        .join("\n") + "\n";
    const hash = (text) => createHash("sha256").update(text).digest("hex");
    await writeFile(notes, notesText);
    await writeFile(questions, questionsText);
    await writeFile(
      rankings,
      JSON.stringify({
        schema: "monolith.sprint-004.retrieval.v1",
        corpus: {
          notesSha256: hash(notesText),
          questionsSha256: hash(questionsText),
        },
        rows: ids.map((questionId) => ({
          config: "dense",
          questionId,
          ranked: ["n1"],
        })),
      }),
    );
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
        "--arm",
        "indexed",
        "--rankings",
        rankings,
        "--rank-arm",
        "dense",
        "--depth",
        "1",
      ],
      { stdio: "ignore" },
    );
    assert.equal((await once(child, "close"))[0], 0);
    const report = JSON.parse(await readFile(output, "utf8"));
    assert.equal(report.errors, 3);
    assert.deepEqual(report.rows[0].evidence[0], {
      id: "n1",
      sentence_id: "n1@10:31",
      quote: "The room prefers tea.",
      start: 10,
      end: 31,
      valid: true,
    });
    assert.equal(report.rows[1].disposition, "unknown");
    assert.equal(report.rows[1].evidence[0].sentence_id, "n1@10:31");
    assert.match(report.rows[2].error, /out-of-scope/u);
    assert.match(report.rows[3].error, /out-of-scope/u);
    assert.match(report.rows[4].error, /Invalid indexed response/u);
    assert.ok(
      requests.every(({ notes }) => notes.length === 1 && notes[0].id === "n1"),
    );
    assert.equal(requests[0].notes[0].capturedAt, "2027-01-01T00:00:00Z");
    assert.equal(JSON.stringify(requests).includes("secret label"), false);
    const score = JSON.parse(
      execFileSync(
        process.execPath,
        [
          fileURLToPath(
            new URL("./sprint-004-full-context-score.mjs", import.meta.url),
          ),
          "--notes",
          notes,
          "--questions",
          questions,
          "--report",
          output,
        ],
        { encoding: "utf8" },
      ),
    );
    assert.deepEqual(score.arms.indexed.indexed_links, {
      claims: 1,
      claims_with_exact_links: 1,
      counterevidence_links: 1,
      invalid_counterevidence_links: 0,
    });
  } finally {
    server.close();
    await once(server, "close");
    await rm(dir, { recursive: true, force: true });
  }
});
