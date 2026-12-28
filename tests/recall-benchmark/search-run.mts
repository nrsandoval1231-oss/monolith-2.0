/**
 * Note search on the two used synthetic sets, each loaded as its own owner, asked through
 * RecallRepository.recall. Prints, per category, whether every needed note was within the first 5 and
 * the first 10 matching notes, latency, and any deleted, cross-owner or stale result. The answer keys
 * are read after the last question and only scored here. Never prints note text.
 *
 *   TEST_DATABASE_URL=... npx tsx --env-file=<local model env> tests/recall-benchmark/search-run.mts
 */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { CaptureRepository } from "../../packages/db/src/captures.ts";
import { LifecycleRepository } from "../../packages/db/src/lifecycle.ts";
import { migrate } from "../../packages/db/src/migrate.ts";
import { createOwnerModel } from "../../packages/db/src/model.ts";
import { NoteIndex } from "../../packages/db/src/note-index.ts";
import { NoteSearch } from "../../packages/db/src/note-search.ts";
import { RecallRepository } from "../../packages/db/src/recall.ts";

const database = new URL(process.env.TEST_DATABASE_URL ?? "");
if (
  ["", "5432"].includes(database.port) ||
  !["postgres:", "postgresql:"].includes(database.protocol) ||
  !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) ||
  !/^\/[a-z][a-z0-9_]*_test$/u.test(database.pathname) ||
  database.search ||
  database.hash
)
  throw new Error("Use a disposable loopback PostgreSQL *_test database");

const jsonl = async (set: string, name: string): Promise<any[]> =>
  (await readFile(new URL(`./${set}/${name}.jsonl`, import.meta.url), "utf8"))
    .split(/\r?\n/u)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));

const pool = new pg.Pool({ connectionString: database.toString(), max: 8 });
const owners: string[] = [];
try {
  await migrate(pool);
  const model = createOwnerModel(pool, process.env);
  if (model?.mode !== "remote")
    throw new Error("Configure a local embedding model in the environment");
  const captures = new CaptureRepository(pool);
  const lifecycle = new LifecycleRepository(pool);
  const index = new NoteIndex(pool, model);
  const recall = new RecallRepository(pool, model);
  const hybrid = new NoteSearch(pool, model);
  const keyword = new NoteSearch(pool, null);

  const sets = [];
  for (const name of ["holdout-a-exposed", "completion-development"]) {
    const owner = `benchmark-${name}-${randomUUID()}`;
    owners.push(owner);
    const notes = await jsonl(name, "corpus");
    const captureIds = new Map<string, string>();
    /** What is current for each capture, from the dataset alone. */
    const current = new Map<
      string,
      { note: string; text: string; version: number; deleted: boolean }
    >();
    const titled = (title: string | undefined, body: string) =>
      title?.trim() ? `${title.trim()}\n\n${body}` : body;
    const indexAll = async () => {
      while (await index.indexPending(owner, 50));
      const { rows } = await pool.query(
        `SELECT count(*)::int AS missing FROM captures c WHERE c.owner_id=$1 AND NOT EXISTS(
           SELECT 1 FROM note_passages p WHERE p.owner_id=c.owner_id AND p.capture_id=c.id AND p.note_version=c.note_version)`,
        [owner],
      );
      if (rows[0].missing)
        throw new Error(`Indexing incomplete for ${rows[0].missing} notes`);
    };
    for (const note of notes) {
      const text = titled(note.title, note.body);
      const { capture } = await captures.create(owner, {
        originalText: text,
        capturedAt: note.capturedAt ?? "2027-01-01T12:00:00.000Z",
        idempotencyKey: randomUUID(),
      });
      captureIds.set(note.id, capture.id);
      current.set(capture.id, {
        note: note.id,
        text,
        version: 0,
        deleted: false,
      });
    }
    // Indexed first as written, so that edits and deletions have old vectors to leave behind.
    await indexAll();
    for (const note of notes)
      for (const edit of note.edits ?? []) {
        const id = captureIds.get(note.id)!;
        const state = current.get(id)!;
        state.text = titled(note.title, edit.body);
        await captures.revise(owner, id, {
          text: state.text,
          expectedVersion: state.version++,
          operationId: randomUUID(),
        });
      }
    await indexAll();
    for (const note of notes)
      if (note.deleted) {
        const id = captureIds.get(note.id)!;
        current.get(id)!.deleted = true;
        await lifecycle.delete(owner, id);
      }
    sets.push({ name, owner, current });
  }

  const times = {
    keyword: [] as number[],
    hybrid: [] as number[],
    recall: [] as number[],
  };
  const timed = async <T,>(into: number[], work: () => Promise<T>) => {
    const from = performance.now();
    const result = await work();
    into.push(performance.now() - from);
    return result;
  };
  const bad = { deleted: 0, crossOwner: 0, stale: 0 };
  let unavailable = 0;
  /** `list` is what recall returned, or what NoteSearch returns for the question as a whole. */
  const asked: Array<{
    set: string;
    list: "recall" | "search alone";
    id: string;
    found: string[];
  }> = [];
  for (const { name, owner, current } of sets)
    for (const row of await jsonl(name, "questions")) {
      const context =
        [row.context ?? []].flat().join(" ").trim().slice(0, 350) || undefined;
      await timed(times.keyword, () =>
        keyword.search(owner, row.question, { context }),
      );
      const searched = await timed(times.hybrid, () =>
        hybrid.search(owner, row.question, { context }),
      );
      if (searched.meaningUnavailable) unavailable++;
      const response = await timed(times.recall, () =>
        recall.recall(owner, row.question, 8, undefined, context),
      );
      for (const passage of [
        ...searched.passages,
        ...(response.directPassages ?? []),
      ]) {
        const state = current.get(passage.captureId);
        if (!state) bad.crossOwner++;
        else if (state.deleted) bad.deleted++;
        else if (
          passage.correctionId ||
          passage.noteVersion !== state.version ||
          Array.from(state.text)
            .slice(passage.spanStart, passage.spanEnd)
            .join("") !== passage.quote
        )
          bad.stale++;
      }
      for (const [list, passages] of [
        ["recall", response.directPassages ?? []],
        ["search alone", searched.passages],
      ] as const)
        asked.push({
          set: name,
          list,
          id: row.id,
          found: passages.map((p) => current.get(p.captureId)?.note ?? ""),
        });
    }

  type Tally = { questions: number; first5: number; first10: number };
  const table: Record<string, Record<string, Tally>> = {};
  const misses: string[] = [];
  for (const { name } of sets) {
    const keys = new Map(
      (await jsonl(name, "key")).map((key) => [key.id, key]),
    );
    for (const { set, list, id, found } of asked.filter(
      (a) => a.set === name,
    )) {
      const key = keys.get(id);
      if (!key.answerable || !key.requiredNoteIds.length) continue;
      const within = (n: number) =>
        key.requiredNoteIds.every((note: string) =>
          found.slice(0, n).includes(note),
        );
      for (const group of list === "recall"
        ? [set, "combined"]
        : ["combined, search alone"])
        for (const category of [key.category, "all"]) {
          const tally = ((table[group] ??= {})[category] ??= {
            questions: 0,
            first5: 0,
            first10: 0,
          });
          tally.questions++;
          if (within(5)) tally.first5++;
          if (within(10)) tally.first10++;
        }
      if (list === "recall" && !within(10)) misses.push(`${set}:${id}`);
    }
  }
  const percent = (part: number, whole: number) =>
    `${part}/${whole} (${((100 * part) / whole).toFixed(1)}%)`;
  for (const [group, categories] of Object.entries(table)) {
    console.log(`\n${group}\ncategory        first 5           first 10`);
    for (const [category, t] of Object.entries(categories))
      console.log(
        `${category.padEnd(16)}${percent(t.first5, t.questions).padEnd(18)}${percent(t.first10, t.questions)}`,
      );
  }
  const p95 = (values: number[]) =>
    Math.round(
      [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]!,
    );
  console.log(
    `\nquestions ${times.recall.length}\nkeyword p95 ms ${p95(times.keyword)}\nhybrid p95 ms ${p95(times.hybrid)}\nwhole recall p95 ms ${p95(times.recall)}\nmeaning search unavailable ${unavailable}\ndeleted ${bad.deleted} cross-owner ${bad.crossOwner} stale ${bad.stale}\nmissing from the first 10: ${misses.join(" ")}`,
  );
} finally {
  await pool.query("DELETE FROM users WHERE id=ANY($1)", [owners]);
  await pool.end();
}
