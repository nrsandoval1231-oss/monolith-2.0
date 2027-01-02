import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

export const dataset = {
  repository: "xiaowu0162/longmemeval-cleaned",
  revision: "98d7416c24c778c2fee6e6f3006e7a073259d48f",
  file: "longmemeval_s_cleaned.json",
  sha256: "d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442",
  bytes: 277383467,
} as const;

export const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");

export type Turn = { role: "user" | "assistant"; content: string };
type DatasetTurn = Turn & { has_answer?: boolean };
type Row = {
  question_id: string;
  question_type: string;
  question: string;
  question_date: string;
  answer: string | number;
  haystack_dates: string[];
  haystack_session_ids: string[];
  haystack_sessions: DatasetTurn[][];
  answer_session_ids: string[];
};
export type History = { capturedAt: string; turns: Turn[] }[];
export type Reference = {
  questionId: string;
  kind: string;
  answer: string;
  abstention: boolean;
  sessions: Set<number>;
  turns: Array<{ session: number; turn: number }>;
};

export function inside(directory: string, target: string) {
  const path = relative(directory, target);
  return (
    path === "" ||
    (!path.startsWith("../") && path !== ".." && !isAbsolute(path))
  );
}

/** Retain corpus text and inferred answers only outside version control or in the ignored .tmp tree. */
export async function privatePath(root: string, path: string) {
  const target = resolve(path);
  if (inside(root, target) && !inside(resolve(root, ".tmp"), target))
    throw new Error(
      "Use a path outside the worktree or in its ignored .tmp directory",
    );
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const actual = await realpath(target).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return realpath(dirname(target)).then((dir) =>
        resolve(dir, relative(dirname(target), target)),
      );
    },
  );
  if (inside(root, actual) && !inside(resolve(root, ".tmp"), actual))
    throw new Error(
      "A private path resolves to a tracked part of the worktree",
    );
  return actual;
}

async function verify(path: string) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  if (bytes !== dataset.bytes || hash.digest("hex") !== dataset.sha256)
    throw new Error("Dataset failed the pinned byte count or SHA-256 check");
}

export async function loadCorpus(
  path: string,
  download: boolean,
): Promise<Row[]> {
  try {
    await verify(path);
  } catch (error) {
    if (!download || (error as NodeJS.ErrnoException).code !== "ENOENT")
      throw error;
    const url = `https://huggingface.co/datasets/${dataset.repository}/resolve/${dataset.revision}/${dataset.file}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok || !response.body)
      throw new Error(`Dataset download failed with HTTP ${response.status}`);
    const destination = `${path}.download-${process.pid}`;
    try {
      const reader = response.body.getReader();
      async function* chunks() {
        try {
          for (;;) {
            const result = await reader.read();
            if (result.done) return;
            yield result.value;
          }
        } finally {
          await reader.cancel();
        }
      }
      await pipeline(
        chunks(),
        createWriteStream(destination, { flags: "wx", mode: 0o600 }),
      );
      await verify(destination);
      await rename(destination, path);
    } finally {
      await rm(destination, { force: true });
    }
  }
  const bytes = await readFile(path);
  if (sha256(bytes) !== dataset.sha256)
    throw new Error("Dataset changed after verification");
  const rows = JSON.parse(bytes.toString("utf8")) as Row[];
  if (
    rows.length !== 500 ||
    new Set(rows.map((row) => row.question_id)).size !== 500 ||
    rows.filter((row) => row.question_id.endsWith("_abs")).length !== 30
  )
    throw new Error(
      "Dataset does not contain the expected 500 unique questions and 30 abstentions",
    );
  return rows;
}

export async function writeJson(path: string, value: unknown) {
  const pending = `${path}.new-${process.pid}`;
  await writeFile(pending, JSON.stringify(value, null, 2) + "\n", {
    mode: 0o600,
  });
  await rename(pending, path);
}

function sessionDate(raw: string) {
  const match = /^(\d{4})\/(\d\d)\/(\d\d) \([A-Za-z]{3}\) (\d\d:\d\d)$/.exec(
    raw,
  );
  if (!match) throw new Error("Unexpected LongMemEval timestamp");
  return new Date(
    `${match[1]}-${match[2]}-${match[3]}T${match[4]}:00.000Z`,
  ).toISOString();
}

/** The runtime receives only dates, speaker roles, source text and the separately submitted question. */
export function history(row: Row): History {
  if (
    row.haystack_sessions.length !== row.haystack_dates.length ||
    row.haystack_sessions.length !== row.haystack_session_ids.length
  )
    throw new Error("Session and timestamp counts differ");
  return row.haystack_sessions.map((turns, session) => ({
    capturedAt: sessionDate(row.haystack_dates[session]!),
    turns: turns.map(({ role, content }) => {
      if (
        !["user", "assistant"].includes(role) ||
        typeof content !== "string" ||
        content.includes("\0")
      )
        throw new Error("Unexpected LongMemEval message");
      return { role, content };
    }),
  }));
}

/** This is called only for scoring after the application has produced a response. */
export function reference(row: Row): Reference {
  const abstention = row.question_id.endsWith("_abs");
  const sessions = new Set<number>();
  const turns: Reference["turns"] = [];
  const expected = new Set(row.answer_session_ids);
  row.haystack_session_ids.forEach((id, session) => {
    if (expected.has(id)) sessions.add(session);
    row.haystack_sessions[session]!.forEach(({ has_answer }, turn) => {
      if (has_answer === true) turns.push({ session, turn });
    });
  });
  if (!abstention && (!sessions.size || !turns.length))
    throw new Error("Answerable question has no evaluable evidence");
  return {
    questionId: row.question_id,
    kind: abstention ? "abstention" : row.question_type,
    answer: String(row.answer),
    abstention,
    sessions,
    turns,
  };
}

export type SourceSpan = { start: number; end: number };
export type Capture = {
  id: string;
  session: number;
  capturedAt: string;
  text: string;
  turns: Array<SourceSpan & { turn: number; complete: boolean }>;
};

const prefix = "ChatGPT · Imported chat";
const captureLimit = 10_000;
function captureId(caseIndex: number, session: number, part: number) {
  const raw = sha256(`longmemeval-s:${caseIndex}:${session}:${part}`);
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

/** Use the existing imported-chat layout, with split notes when the application capture limit requires it. */
export function captures(input: History, caseIndex: number): Capture[] {
  return input.flatMap(({ capturedAt, turns }, session) => {
    const result: Capture[] = [];
    const blank = (part: number): Capture => ({
      id: captureId(caseIndex, session, part),
      session,
      capturedAt,
      text: prefix,
      turns: [],
    });
    let capture = blank(0);
    const flush = () => {
      if (!capture.turns.length) return;
      result.push(capture);
      capture = blank(result.length);
    };
    for (const [turn, { role, content }] of turns.entries()) {
      const label = role === "user" ? "\n\nYou: " : "\n\nChatGPT: ";
      const capacity = captureLimit - prefix.length - label.length;
      const append = (text: string, complete: boolean) => {
        if (capture.text.length + label.length + text.length > captureLimit)
          flush();
        const start = Array.from(capture.text + label).length;
        capture.text += label + text;
        capture.turns.push({
          turn,
          start,
          end: start + Array.from(text).length,
          complete,
        });
      };
      if (content.length <= capacity) {
        append(content, true);
      } else {
        // Split oversized distractors without dropping characters or dividing a Unicode code point.
        flush();
        let fragment = "";
        for (const point of content) {
          if (fragment.length + point.length > capacity) {
            append(fragment, false);
            flush();
            fragment = "";
          }
          fragment += point;
        }
        if (fragment) append(fragment, false);
      }
    }
    flush();
    return result;
  });
}
