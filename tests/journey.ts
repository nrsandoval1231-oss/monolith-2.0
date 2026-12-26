/**
 * The whole owner journey against the real running app: web, API and worker as separate processes, real local
 * models, no mocked routes, synthetic notes only. Run once per viewport (desktop 1440x900, phone 390x844 touch).
 * Every step is asserted and written to a receipt with its time and the git SHA; screenshots sit beside it.
 * Nothing is retried until it passes: a wrong model answer is a failed step, with the answer text.
 *
 *   TEST_DATABASE_URL=postgresql://u:p@127.0.0.1:55472/monolith_test \
 *     npm run test:journey -- [--out DIR] [--viewport desktop|phone|both]
 *
 * Needs the two local model servers (infra/local-models/README.md), a PostgreSQL superuser with pgvector, and for
 * the backup step bash, pg_dump/pg_restore/psql of the server's major version, age and age-keygen on PATH.
 * JOURNEY_CHAT_URL, JOURNEY_EMBEDDING_URL and JOURNEY_BASH override the defaults. It creates and drops only the
 * databases journey_test and journey_restore_test, and stops only the processes it started.
 */
import {
  chromium,
  expect,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { Pool } from "pg";
import { migrate } from "../packages/db/src/migrate";
import { testDatabaseUrl } from "./db";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const option = (name: string) => {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
};
const startedAt = new Date();
const out = resolve(
  option("--out") ??
    join(
      tmpdir(),
      "monolith-journey",
      startedAt.toISOString().replace(/[:.]/g, "-"),
    ),
);
const chosen = option("--viewport") ?? "both";
if (!["desktop", "phone", "both"].includes(chosen))
  throw new Error("--viewport is desktop, phone or both");
const chatUrl = process.env.JOURNEY_CHAT_URL ?? "http://127.0.0.1:55914/v1";
const embeddingUrl =
  process.env.JOURNEY_EMBEDDING_URL ?? "http://127.0.0.1:55915/v1";
// Port 5432 is where a personal database server usually listens. This script drops databases.
if (
  !process.env.TEST_DATABASE_URL ||
  ["", "5432"].includes(new URL(process.env.TEST_DATABASE_URL).port)
)
  throw new Error("Set TEST_DATABASE_URL to a test server that is not on 5432");
const owner = "journey";
const sourceDb = "journey_test";
const restoreDb = "journey_restore_test";
const mark = "created by tests/journey.ts";
const urlFor = (database: string) => {
  const url = new URL(testDatabaseUrl);
  url.pathname = "/" + database;
  return url.toString();
};
const git = (...args: string[]) =>
  spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout.trim();
const sha = git("rev-parse", "HEAD");
const dirty = git("status", "--porcelain")
  .split("\n")
  .filter(Boolean)
  .map((line) => line.trim());

// ---------------------------------------------------------------- notes
const prd = {
  call: {
    text: "Riverside call with Jo. Utility service slipped. May need 5–10 MW of temporary power by June. No commitment.",
    at: "2026-03-03T15:00:00.000Z",
  },
  update: {
    text: "Riverside update. Jo says utility service is now expected in August. Temporary power is still an option.",
    at: "2026-03-18T15:00:00.000Z",
  },
  garden: {
    text: "Jo at the neighborhood garden wants five volunteers for Saturday.",
    at: "2026-04-02T15:00:00.000Z",
  },
};
const edited = prd.update.text.replace("August", "September");
const everyday = [
  "boiler man came.. serial on the unit is VX-4471-QD, warranty runs out next spring apparently",
  "the green shed is the potting studio now (we renamed it). key still on the blue hook",
  "Sam from accounts wants the invoice by friday",
  "sam next door lending us the long ladder, drop it back after",
  "Auntie Ro's way with squeaky stairs - puff of talc in the gap then walk on it a few times. she swears by it",
  "dentist MOVED, was tue 14th, now thurs 16th at 3.40pm. tell mum",
  "bathroom tap still dripping.. needs a new ceramic cartridge 40mm. plumbing place on Mill Lane stocks them",
  "milk, bin bags, the good coffee",
  "car passed MOT, advisory on rear left tyre",
  "guest wifi is on the fridge card not the router sticker",
];
const imprecise = "where can I get a part to fix a leaking faucet";
const delayed = "What happened with that delayed utility job?";
const correction =
  "Correction, Jo rang back: Riverside utility service is now expected in November, not September.";
const offlineDraft =
  "compost bin lid is cracked, order a new one before the frost";
const reloadDraft = "spare fuse for the iron is in the drawer under the kettle";
const keyboardNote =
  "bike lock combination is 7302, changed it after the last one stuck";

// ---------------------------------------------------------------- receipt
type Result = {
  viewport: string;
  step: string;
  title: string;
  status: "pass" | "fail";
  ms: number;
  checks: { name: string; pass: boolean }[];
  detail: Record<string, unknown>;
  error?: string;
  screenshots: string[];
};
const results: Result[] = [];
const pageErrors: string[] = [];

function writeReceipt() {
  const head = {
    gitSha: sha,
    uncommitted: dirty,
    startedAt: startedAt.toISOString(),
    chatUrl,
    embeddingUrl,
    totalMs: Date.now() - startedAt.getTime(),
    pageErrors,
  };
  writeFileSync(
    join(out, "receipt.json"),
    JSON.stringify({ ...head, results }, null, 2),
  );
  const md = [
    "# Journey receipt",
    "",
    `git ${sha}${dirty.length ? ` with ${dirty.length} uncommitted file(s)` : ""}; started ${head.startedAt}; ${Math.round(head.totalMs / 1000)} s`,
    `${results.filter((r) => r.status === "pass").length}/${results.length} steps passed`,
    "",
    "| viewport | step | result | seconds | failed checks or error |",
    "| --- | --- | --- | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.viewport} | ${r.step} ${r.title} | ${r.status.toUpperCase()} | ${(r.ms / 1000).toFixed(1)} | ${[
          ...r.checks.filter((c) => !c.pass).map((c) => c.name),
          r.error?.split("\n")[0] ?? "",
        ]
          .filter(Boolean)
          .join("; ")
          .replaceAll("|", "/")} |`,
    ),
    "",
    "## Answers",
    "",
    ...results
      .filter((r) => r.detail.answer)
      .map((r) => `- ${r.viewport} ${r.step}: ${String(r.detail.answer)}`),
    "",
    `Page errors: ${pageErrors.length ? pageErrors.join("; ") : "none"}`,
  ];
  writeFileSync(join(out, "receipt.md"), md.join("\n") + "\n");
}

// ---------------------------------------------------------------- processes
const running = new Map<
  string,
  { child: ChildProcess; exited: Promise<void> }
>();
const forbidden = new Set([
  5432, 5175, 5373, 5473, 5573, 8787, 8788, 8941, 8942, 8943,
]);
async function freePort(): Promise<number> {
  for (;;) {
    const port = await new Promise<number>((done, fail) => {
      const server = createServer();
      server.on("error", fail);
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as { port: number };
        server.close(() => done(port));
      });
    });
    if (!forbidden.has(port)) return port;
  }
}
let webPort = 0;
let apiPort = 0;
let closedPort = 0;
const origin = () => `http://localhost:${webPort}`;

/** Only what the app needs: nothing from this shell can point it at a paid provider or another database. */
function appEnv(database: string, extra: Record<string, string> = {}) {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (
      /^(path|pathext|systemroot|windir|comspec|temp|tmp|home|userprofile|appdata|localappdata)$/i.test(
        key,
      )
    )
      env[key] = value!;
  return {
    ...env,
    NODE_ENV: "development",
    AUTH_MODE: "development",
    DEV_USER_ID: owner,
    APP_ORIGIN: origin(),
    DATABASE_URL: urlFor(database),
    API_PORT: String(apiPort),
    WEB_PORT: String(webPort),
    MEMORY_MODE: "remote",
    MODEL_LOCAL: "true",
    RECALL_NOTE_ANSWERS: "true",
    MODEL_BASE_URL: chatUrl,
    EMBEDDING_BASE_URL: embeddingUrl,
    EXTRACTION_MODEL: "qwen3-8b-q4",
    EMBEDDING_MODEL: "nomic-embed-text-v1.5",
    EMBEDDING_DIMENSIONS: "768",
    EMBEDDING_QUERY_PREFIX: "search_query: ",
    EMBEDDING_DOCUMENT_PREFIX: "search_document: ",
    MODEL_REASONING_EFFORT: "omit",
    MODEL_TIMEOUT_MS: "120000",
    MODEL_MAX_OUTPUT_TOKENS: "4096",
    MODEL_DAILY_TOKENS: "10000000",
    MODEL_DAILY_COST_MICROUSD: "1",
    MODEL_INPUT_MICROUSD_PER_MILLION: "0",
    MODEL_CACHE_WRITE_MICROUSD_PER_MILLION: "0",
    MODEL_OUTPUT_MICROUSD_PER_MILLION: "0",
    MODEL_EMBEDDING_MICROUSD_PER_MILLION: "0",
    ...extra,
  };
}
function start(
  name: "api" | "worker" | "web",
  database: string,
  extra: Record<string, string> = {},
) {
  const require = createRequire(import.meta.url);
  const args = {
    api: ["--import", "tsx", "apps/api/src/dev.ts"],
    worker: ["--import", "tsx", "apps/worker/src/cli.ts"],
    web: [
      join(dirname(require.resolve("vite/package.json")), "bin/vite.js"),
      "--host",
      "127.0.0.1",
    ],
  }[name];
  const child = spawn(process.execPath, args, {
    cwd: name === "web" ? join(root, "apps/web") : root,
    env: appEnv(database, extra),
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log = join(out, "logs", `${name}.log`);
  appendFileSync(log, `--- start pid ${child.pid} database ${database}\n`);
  child.stdout!.on("data", (data) => appendFileSync(log, data));
  child.stderr!.on("data", (data) => appendFileSync(log, data));
  const exited = new Promise<void>((done) => child.once("exit", () => done()));
  running.set(name, { child, exited });
  return child.pid!;
}
async function stop(name: string) {
  const found = running.get(name);
  if (!found) return;
  running.delete(name);
  const { child, exited } = found;
  if (child.exitCode !== null) return;
  if (process.platform === "win32")
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else process.kill(-child.pid!, "SIGKILL");
  await exited;
}
async function reachable(url: string) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(
  what: string,
  probe: () => Promise<boolean>,
  timeout = 60_000,
) {
  const end = Date.now() + timeout;
  while (!(await probe())) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(500);
  }
}
async function startApi(database: string, extra: Record<string, string> = {}) {
  const pid = start("api", database, extra);
  await until("the API", () =>
    reachable(`http://127.0.0.1:${apiPort}/api/session`),
  );
  return pid;
}
async function startWorker(database: string) {
  const log = join(out, "logs", "worker.log");
  const starts = () =>
    existsSync(log)
      ? readFileSync(log, "utf8").split("memory_worker_started").length - 1
      : 0;
  const before = starts();
  const pid = start("worker", database);
  await until("the worker", async () => starts() > before);
  return pid;
}

// ---------------------------------------------------------------- API and database
type Note = {
  id: string;
  originalText: string;
  currentText?: string;
  noteVersion?: number;
  capturedAt: string;
};
async function call(path: string, init: RequestInit = {}) {
  const response = await fetch(`http://127.0.0.1:${apiPort}/api${path}`, {
    ...init,
    headers: { Origin: origin(), "Content-Type": "application/json" },
  });
  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as any,
  };
}
const textOf = (note: Note) => note.currentText ?? note.originalText;
async function allNotes(): Promise<Note[]> {
  const { status, body } = await call("/captures?q=");
  if (status !== 200) throw new Error(`Listing notes failed with ${status}`);
  if (body.nextCursor) throw new Error("More than one page of notes");
  return body.captures;
}
async function noteWith(part: string) {
  const found = (await allNotes()).filter((n) => textOf(n).includes(part));
  if (found.length !== 1)
    throw new Error(`Expected one note with "${part}", found ${found.length}`);
  return found[0]!;
}
let admin: Pool;
async function createDatabase(name: string) {
  const found = await admin.query(
    "SELECT shobj_description(oid,'pg_database') AS comment FROM pg_database WHERE datname=$1",
    [name],
  );
  if (found.rowCount && found.rows[0].comment !== mark)
    throw new Error(
      `Database ${name} exists and was not created by this script; refusing to drop it`,
    );
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.query(`COMMENT ON DATABASE ${name} IS '${mark}'`);
}
/** Wait until every current note is indexed and no extraction job is waiting or running. */
async function processed(db: Pool) {
  await until(
    "indexing and extraction",
    async () => {
      const { rows } = await db.query(
        `SELECT (SELECT count(*)::int FROM captures c WHERE NOT EXISTS(
            SELECT 1 FROM note_passages p WHERE p.capture_id=c.id AND p.note_version=c.note_version
              AND p.correction_version=COALESCE((SELECT max(x.version) FROM corrections x
                WHERE x.capture_id=c.id AND x.note_version=c.note_version),0))) AS unindexed,
          (SELECT count(*)::int FROM processing_jobs WHERE status IN ('pending','running')
            OR (status='failed' AND finished_at IS NULL)) AS jobs`,
      );
      return rows[0].unindexed === 0 && rows[0].jobs === 0;
    },
    900_000,
  );
  return (
    await db.query(
      "SELECT status,COALESCE(error_code,'') AS error,count(*)::int n FROM processing_jobs GROUP BY 1,2 ORDER BY 1,2",
    )
  ).rows;
}
/** Rows that belong to one capture, table by table. A table this build does not have is reported as absent. */
async function derivedRows(db: Pool, id: string, memoryIds: string[]) {
  const tables = new Set(
    (
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public'",
      )
    ).rows.map((row) => row.tablename as string),
  );
  const byCapture = "capture_id=$1 AND $2::uuid[] IS NOT NULL";
  const where: Record<string, string> = {
    memories: byCapture,
    memory_embeddings: "memory_id=ANY($2::uuid[]) AND $1::uuid IS NOT NULL",
    note_passages: byCapture,
    note_index_attempts: byCapture,
    memory_relationships:
      "(from_memory_id=ANY($2::uuid[]) OR to_memory_id=ANY($2::uuid[])) AND $1::uuid IS NOT NULL",
    note_relationships:
      "$1 IN (capture_low_id,capture_high_id) AND $2::uuid[] IS NOT NULL",
    note_relationship_reviews: byCapture,
    memory_reviews: "memory_id=ANY($2::uuid[]) AND $1::uuid IS NOT NULL",
    processing_jobs: byCapture,
    corrections: byCapture,
    note_revisions: byCapture,
    note_organization: byCapture,
    note_organization_overrides: byCapture,
  };
  const counts: Record<string, number | "table absent"> = {};
  for (const [table, filter] of Object.entries(where))
    counts[table] = tables.has(table)
      ? (
          await db.query(
            `SELECT count(*)::int n FROM ${table} WHERE ${filter}`,
            [id, memoryIds],
          )
        ).rows[0].n
      : "table absent";
  return counts;
}
/** One current passage memory of a note, which a seeded row can hang from. */
async function passageMemory(db: Pool, capture: string) {
  const { rows } = await db.query(
    `SELECT m.id,m.text AS quote FROM memories m
       JOIN current_note_organization o ON (o.owner_id,o.capture_id,o.job_id)=(m.owner_id,m.capture_id,m.job_id)
     WHERE m.owner_id=$1 AND m.capture_id=$2 AND m.is_current AND m.source_kind='capture'
       AND m.review_state<>'rejected' ORDER BY m.span_start,m.id LIMIT 1`,
    [owner, capture],
  );
  if (!rows.length) throw new Error("The note has no current passage memory");
  return rows[0] as { id: string; quote: string };
}

/** Every public table searched as text, so content cannot hide in a column nobody listed. */
async function tablesContaining(db: Pool, pattern: string) {
  const found: Record<string, number> = {};
  const tables = await db.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1",
  );
  for (const { tablename } of tables.rows) {
    const n = (
      await db.query(
        `SELECT count(*)::int n FROM public."${tablename}" t WHERE t::text ~* $1`,
        [pattern],
      )
    ).rows[0].n;
    if (n) found[tablename] = n;
  }
  return found;
}

// ---------------------------------------------------------------- one viewport
async function journey(viewport: "desktop" | "phone") {
  const phone = viewport === "phone";
  const shots = join(out, "screenshots");
  await createDatabase(sourceDb);
  const db = new Pool({ connectionString: urlFor(sourceDb) });
  db.on("error", () => {});
  await migrate(db);
  await startApi(sourceDb);
  await startWorker(sourceDb);
  start("web", sourceDb);
  await until("the web app", () => reachable(`${origin()}/api/session`));

  const browser = await chromium.launch();
  const options = {
    ...(phone
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
          deviceScaleFactor: 2,
        }
      : { viewport: { width: 1440, height: 900 } }),
    baseURL: origin(),
    acceptDownloads: true,
    timezoneId: "UTC",
    locale: "en-US",
  };
  const context: BrowserContext = await browser.newContext(options);
  context.setDefaultTimeout(15_000);
  context.on("page", (p) =>
    p.on("pageerror", (e) => pageErrors.push(`${viewport}: ${e.message}`)),
  );

  let page: Page;
  let current: Result;
  const check = (name: string, pass: boolean) => {
    current.checks.push({ name, pass });
  };
  const note = (key: string, value: unknown) => {
    current.detail[key] = value;
  };
  async function shot(name: string, target = page, fullPage = false) {
    const file = `${viewport}-${name}.png`;
    await target.screenshot({
      path: join(shots, file),
      fullPage,
      animations: "disabled",
    });
    current.screenshots.push(file);
    const overflow = await target.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    if (overflow > 0) check(`no horizontal overflow (${name})`, false);
  }
  async function step(id: string, title: string, run: () => Promise<void>) {
    current = {
      viewport,
      step: id,
      title,
      status: "pass",
      ms: 0,
      checks: [],
      detail: {},
      screenshots: [],
    };
    const from = Date.now();
    try {
      await run();
    } catch (error) {
      current.error = (error as Error).message.replace(/\u001b\[[\d;]*m/g, "");
      await shot(`${id}-failure`).catch(() => {});
    }
    current.ms = Date.now() - from;
    if (current.error || current.checks.some((c) => !c.pass))
      current.status = "fail";
    results.push(current);
    writeReceipt();
    console.log(
      `${current.status.toUpperCase()} ${viewport} ${id} ${title} (${(current.ms / 1000).toFixed(1)} s)` +
        (current.status === "fail"
          ? `\n     ${[...current.checks.filter((c) => !c.pass).map((c) => c.name), current.error?.split("\n")[0]].filter(Boolean).join("; ")}`
          : ""),
    );
    // A dialog left open by a failed step must not fail the next one.
    await context.setOffline(false);
  }
  const press = (target: Locator) => (phone ? target.tap() : target.click());
  const button = (name: string, scope: Page | Locator = page) =>
    scope
      .getByRole("button", { name, exact: true })
      .filter({ visible: true })
      .first();
  async function open() {
    await page?.close();
    page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("#new-note")).toBeVisible();
  }
  const status = (scope: Page = page) =>
    scope.locator(".notebook-actions [role=status]").filter({ visible: true });
  async function writeNote(target: Page, text: string) {
    await target.locator("#new-note").fill(text);
    await expect(status(target)).toHaveText("Saved");
    await press(target.getByRole("button", { name: /^New note/ }));
    await expect(target.locator("#new-note")).toHaveValue("");
  }
  async function allNotesView(query?: string) {
    await press(button("All notes"));
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("textbox", { name: "Search notes" }),
    ).toBeVisible();
    if (query !== undefined) {
      await dialog.getByRole("textbox", { name: "Search notes" }).fill(query);
      await dialog
        .getByRole("textbox", { name: "Search notes" })
        .press("Enter");
    }
    await expect(dialog.getByText("Opening your thoughts…")).toBeHidden();
    return dialog;
  }
  async function openNote(part: string) {
    const dialog = await allNotesView();
    await press(dialog.locator(".capture-list button", { hasText: part }));
    await expect(dialog.getByText("Captured", { exact: true })).toBeVisible();
    return dialog;
  }
  type Passage = {
    captureId: string;
    noteVersion?: number;
    quote: string;
    spanStart: number;
    spanEnd: number;
    correctionId?: string;
  };
  type Asked = {
    response: any;
    passages: Passage[];
    cited: string[];
    text: string;
  };
  /** Press Enter in a question box and read the real recall response and what the page shows. */
  async function submit(
    box: Locator,
    question: string,
    whilePending?: () => Promise<void>,
  ): Promise<Asked> {
    await box.fill(question);
    const reply = page.waitForResponse((r) => r.url().endsWith("/api/recall"), {
      timeout: 150_000,
    });
    reply.catch(() => {});
    await box.press("Enter");
    await whilePending?.();
    const response = await (await reply).json();
    await expect(page.getByTestId("recall-answer")).toBeVisible();
    const passages: Passage[] = response.directPassages ?? [];
    // What the owner reads, without the citation numbers.
    const text = (
      (response.parts?.length
        ? response.parts.map((part: { text: string }) => part.text)
        : [response.answer]) as string[]
    ).join(" ");
    const numbers: number[] = (response.parts ?? []).flatMap(
      (part: { passages?: number[] }) => part.passages ?? [],
    );
    const cited = [...new Set(numbers)]
      .map((n) => passages[n - 1]?.captureId)
      .filter(Boolean) as string[];
    note("question", question);
    note("answer", text);
    note("disposition", response.disposition);
    note("answerSource", response.answerSource);
    note(
      "passages",
      passages.map((p) => p.quote),
    );
    if (response.fallback) note("fallback", response.fallback);
    return { response, passages, cited, text };
  }
  const questionBox = () =>
    page.getByRole("textbox", { name: "Your memory question" });
  async function remember() {
    await open();
    await press(button("Remember"));
    await expect(questionBox()).toBeVisible();
  }
  const written = (asked: Asked) =>
    check(
      "a written answer from notes (not the passage fallback)",
      asked.response.answerSource === "notes" && !asked.response.fallback,
    );

  const ids: Record<string, string> = {};
  let asked: Asked | undefined;
  try {
    await step("01", "open the app, empty state", async () => {
      await open();
      await expect(page.getByText("No recent notes yet.")).toBeVisible();
      if (!phone) await expect(page.locator("#new-note")).toBeFocused();
      await shot("01-home-empty");
      const dialog = await allNotesView();
      await expect(dialog.getByText("No notes yet.")).toBeVisible();
      await shot("01-all-notes-empty");
      await press(button("Close"));
      await press(button("Remember"));
      await expect(questionBox()).toBeVisible();
      await shot("01-remember-empty");
      await press(button("Explore"));
      await expect(
        page.getByRole("button", { name: /List view|3D view/ }),
      ).toBeVisible();
      await page.waitForLoadState("networkidle");
      await shot("01-explore-empty");
    });

    await step("02", "write thirteen untitled notes", async () => {
      // The PRD dates: the app stamps a note with the browser's clock, so set that clock.
      for (const [name, item] of Object.entries(prd)) {
        // A context of its own: the fixed clock would otherwise apply to every later page.
        const clocked = await browser.newContext(options);
        const dated = await clocked.newPage();
        await dated.clock.setFixedTime(new Date(item.at));
        await dated.goto("/");
        await writeNote(dated, item.text);
        await clocked.close();
        const saved = await noteWith(item.text);
        ids[name] = saved.id;
        check(`${name} note keeps its date`, saved.capturedAt === item.at);
      }
      await open();
      for (const text of everyday) await writeNote(page, text);
      const notes = await allNotes();
      check(
        "every note saved once, exactly as typed",
        notes.length === 3 + everyday.length &&
          [...everyday, ...Object.values(prd).map((p) => p.text)].every(
            (text) => notes.filter((n) => textOf(n) === text).length === 1,
          ),
      );
      note("notes", notes.length);
      await open();
      await shot("02-home-with-notes");
      const from = Date.now();
      note("jobs", await processed(db));
      note("processingSeconds", Math.round((Date.now() - from) / 1000));
    });

    await step("03", "edit a note; first version unchanged", async () => {
      await open();
      const dialog = await openNote("expected in August");
      await dialog.locator("#existing-note").fill(edited);
      await until(
        "the revision",
        async () =>
          (await call(`/captures/${ids.update}`)).body.capture.noteVersion ===
          1,
      );
      await press(dialog.getByText("Note history", { exact: true }));
      await press(dialog.locator("summary", { hasText: "First version" }));
      await expect(dialog.getByTestId("original-text")).toHaveText(
        prd.update.text,
      );
      await dialog.getByTestId("original-text").scrollIntoViewIfNeeded();
      await shot("03-history");
      const first = await call(`/captures/${ids.update}/revisions/0`);
      check(
        "revision 0 is the original text",
        first.body.revision.text === prd.update.text,
      );
      const now = (await call(`/captures/${ids.update}`)).body.capture as Note;
      check("current text is the edit", textOf(now) === edited);
      check(
        "original text column unchanged",
        now.originalText === prd.update.text,
      );
      check("earlier date kept", now.capturedAt === prd.update.at);
      check(
        "still one note per thought",
        (await allNotes()).length === 3 + everyday.length,
      );
      await processed(db);
    });

    await step(
      "04",
      "restart API and worker; everything is there",
      async () => {
        const before = await allNotes();
        const pids = [
          running.get("api")!.child.pid,
          running.get("worker")!.child.pid,
        ];
        await stop("api");
        await stop("worker");
        check(
          "API is really down",
          !(await reachable(`http://127.0.0.1:${apiPort}/api/session`)),
        );
        const after = [await startApi(sourceDb), await startWorker(sourceDb)];
        note("pids", { before: pids, after });
        const now = await allNotes();
        check(
          "same notes, text and versions",
          JSON.stringify(now.map((n) => [n.id, textOf(n), n.noteVersion])) ===
            JSON.stringify(before.map((n) => [n.id, textOf(n), n.noteVersion])),
        );
        await open();
        const dialog = await allNotesView();
        await expect(dialog.locator(".capture-list li")).toHaveCount(
          before.length,
        );
        await shot("04-after-restart");
      },
    );

    await step(
      "05",
      "recover drafts after lost network and after reload; offline state",
      async () => {
        const lost = async (text: string) =>
          (await allNotes()).filter((n) => textOf(n) === text).length;
        await open();
        await context.setOffline(true);
        await page
          .locator("#new-note")
          .pressSequentially(offlineDraft, { delay: 5 });
        await expect(status()).toHaveText(
          "Save needs retry. Your changes are still here.",
        );
        await shot("05-offline-draft");
        await press(button("Remember"));
        await questionBox().fill("what needs ordering?");
        await questionBox().press("Enter");
        await expect(page.getByRole("alert")).toContainText(
          "Could not retrieve your memories",
        );
        await shot("05-offline-remember");
        check(
          "not on the server while offline",
          (await lost(offlineDraft)) === 0,
        );
        await page.close();
        await context.setOffline(false);
        await open();
        const drafts = page.getByRole("region", { name: "Recover drafts" });
        await expect(drafts).toContainText("compost bin lid");
        await drafts.scrollIntoViewIfNeeded();
        await shot("05-recover-offered");
        await press(
          drafts.getByRole("button", { name: /compost bin lid/ }).first(),
        );
        await expect(page.locator("#new-note")).toHaveValue(offlineDraft);
        await expect(status()).toHaveText("Saved");
        check(
          "recovered offline draft saved exactly once",
          (await lost(offlineDraft)) === 1,
        );

        await press(page.getByRole("button", { name: /^New note/ }));
        // No pause: typing can beat the new draft's lock, and must still leave one entry.
        await page.locator("#new-note").fill(reloadDraft);
        await page.reload();
        check(
          "reload happened before the save",
          (await lost(reloadDraft)) === 0,
        );
        await press(drafts.getByRole("button", { name: /spare fuse/ }).first());
        await expect(page.locator("#new-note")).toHaveValue(reloadDraft);
        await expect(status()).toHaveText("Saved");
        await shot("05-recovered");
        check(
          "recovered reload draft saved exactly once",
          (await lost(reloadDraft)) === 1,
        );
        // A new tab: the earlier locator belongs to the closed page.
        await open();
        await expect(page.locator("#new-note")).toHaveValue("");
        const offered = page.getByRole("region", { name: "Recover drafts" });
        check(
          "the saved draft is not offered again",
          (await offered.getByText(/spare fuse/).count()) === 0,
        );
        await processed(db);
      },
    );

    await step(
      "06",
      "find a note from a description with no shared words; loading state",
      async () => {
        const target = await noteWith("Mill Lane");
        const common = new Set([
          "a",
          "i",
          "the",
          "to",
          "on",
          "where",
          "can",
          "get",
        ]);
        const words = (text: string): string[] =>
          text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
        const shared = words(imprecise).filter(
          (w) => !common.has(w) && words(textOf(target)).includes(w),
        );
        check(
          `description shares no key words (${shared.join(",")})`,
          !shared.length,
        );
        const keyword = await call(
          "/captures?q=" + encodeURIComponent("leaking faucet"),
        );
        check(
          "keyword search alone does not find it",
          keyword.body.captures.length === 0,
        );
        await remember();
        const found = await submit(questionBox(), imprecise, async () => {
          await expect(
            page.getByText("Looking for supporting notes…"),
          ).toBeVisible();
          await shot("06-loading");
        });
        await shot("06-found", page, true);
        written(found);
        check(
          "cites the dripping tap note",
          found.passages.some((p) => p.captureId === target.id),
        );
        check("answer names Mill Lane", /mill lane/i.test(found.text));
      },
    );

    await step("07", "a question that needs two notes", async () => {
      await remember();
      asked = await submit(questionBox(), delayed);
      await shot("07-two-notes", page, true);
      written(asked);
      check("answer says September", /september/i.test(asked.text));
      check(
        "answer says 5–10 MW",
        /5\s*(–|-|—|to)\s*10\s*MW/i.test(asked.text),
      );
      check("superseded August is not stated", !/august/i.test(asked.text));
      const today = new Date();
      check(
        "no note is dated by the day it was edited",
        ![
          today.toISOString().slice(0, 10),
          today.toLocaleDateString("en-US", {
            dateStyle: "long",
            timeZone: "UTC",
          }),
        ].some((day) => asked!.text.includes(day)),
      );
      check("cites the March 3 note", asked.cited.includes(ids.call!));
      check(
        "cites the edited March 18 note",
        asked.cited.includes(ids.update!),
      );
      check(
        "does not cite the garden note",
        !asked.cited.includes(ids.garden!),
      );
    });

    await step(
      "08",
      "follow each citation to the supporting passage and version",
      async () => {
        if (!asked?.passages.length)
          throw new Error("Step 07 produced no citations");
        const citations = page.getByTestId("recall-answer").getByRole("button");
        const count = await citations.count();
        check("the answer has citations", count > 0);
        const seen: unknown[] = [];
        for (let i = 0; i < count; i++) {
          const citation = citations.nth(i);
          const label = (await citation.getAttribute("aria-label"))!;
          const passage =
            asked.passages[Number(/passage (\d+)/.exec(label)![1]) - 1]!;
          await press(citation);
          const region = page.getByRole("region", { name: "Cited passage" });
          await expect(region).toBeVisible();
          const highlighted = await region.locator("mark").textContent();
          const heading = await region.getByRole("heading").textContent();
          const now = (await call(`/captures/${passage.captureId}`)).body
            .capture as Note;
          const version = now.noteVersion ?? 0;
          check(
            `${label}: highlight is the cited quote`,
            highlighted === passage.quote,
          );
          check(
            `${label}: current version of the note`,
            (passage.noteVersion ?? 0) === version &&
              heading ===
                (version ? `Cited revision ${version}` : "First version"),
          );
          const source = (
            await call(`/captures/${passage.captureId}/revisions/${version}`)
          ).body.revision.text as string;
          check(
            `${label}: quote is at those offsets in that version`,
            [...source].slice(passage.spanStart, passage.spanEnd).join("") ===
              passage.quote,
          );
          seen.push({ label, heading, highlighted });
          await shot(`08-citation-${i + 1}`);
          await press(button("Close"));
          await expect(page.getByTestId("recall-answer")).toBeVisible();
        }
        note("citations", seen);
        const quoted = asked.passages.map((p) => p.quote).join(" ");
        check(
          "highlighted passages support September",
          /september/i.test(quoted),
        );
        check("highlighted passages support 5–10 MW", /5.10 MW/.test(quoted));
      },
    );

    await step("09", "contextual follow-up: and when was that?", async () => {
      if (!asked) throw new Error("Step 07 produced no answer to follow");
      const sent = page.waitForRequest((r) => r.url().endsWith("/api/recall"));
      sent.catch(() => {});
      const follow = await submit(
        page.getByRole("textbox", { name: "Your follow-up question" }),
        "and when was that?",
      );
      check(
        "the earlier question was sent as context",
        (await sent).postDataJSON().context === delayed,
      );
      await shot("09-follow-up", page, true);
      written(follow);
      check(
        "answer gives September or a March call date",
        /september|march (3|18)|(3|18) march|mar (3|18)|2026-03-(03|18)/i.test(
          follow.text,
        ),
      );
      check(
        "stays on Riverside",
        follow.cited.length > 0 &&
          follow.cited.every((id) => id === ids.call || id === ids.update),
      );
    });

    await step("10", "owner correction; original intact", async () => {
      await open();
      const dialog = await openNote("expected in September");
      const box = dialog.getByRole("textbox", { name: "Your interpretation" });
      await box.fill(correction);
      await press(button("Save interpretation", dialog));
      await expect(dialog.getByText("Interpretation saved.")).toBeVisible();
      await box.scrollIntoViewIfNeeded();
      await shot("10-correction");
      const now = (await call(`/captures/${ids.update}`)).body.capture as Note;
      check("original text unchanged", now.originalText === prd.update.text);
      check(
        "current note text unchanged",
        textOf(now) === edited && now.noteVersion === 1,
      );
      const history = (await call(`/captures/${ids.update}/corrections`)).body
        .corrections;
      check(
        "correction recorded separately",
        history.length === 1 && history[0].text === correction,
      );
      note("jobs", await processed(db));
    });

    await step("11", "the answer changes with the correction", async () => {
      await remember();
      const next = await submit(questionBox(), delayed);
      await shot("11-corrected-answer", page, true);
      written(next);
      check("answer says November", /november/i.test(next.text));
      check(
        "September is not stated as current",
        next.text
          .split(/(?<=[.!?])\s+/)
          .every(
            (s) =>
              !/september/i.test(s) ||
              /november|not |earlier|previous|originally|was |instead|correct/i.test(
                s,
              ),
          ),
      );
      const corrected = next.passages.findIndex((p) => p.correctionId);
      check("cites the owner correction", corrected >= 0);
      if (corrected >= 0) {
        await press(
          page
            .getByRole("list", { name: "Cited note passages" })
            .getByRole("button")
            .nth(corrected),
        );
        const region = page.getByRole("region", { name: "Cited passage" });
        await expect(region.getByRole("heading")).toHaveText("Your correction");
        await expect(region.locator("mark")).toHaveText(
          next.passages[corrected]!.quote,
        );
        await shot("11-cited-correction");
        await press(button("Close"));
      }
    });

    await step(
      "K",
      "keyboard only: write, ask, open citation, return",
      async () => {
        await open();
        const tabTo = async (target: Locator) => {
          for (let i = 0; i < 80; i++) {
            if (
              await target.evaluate(
                (el) => el === document.activeElement,
                undefined,
                { timeout: 2000 },
              )
            )
              return;
            await page.keyboard.press("Tab");
          }
          throw new Error(`Tab never reached ${target}`);
        };
        await tabTo(page.locator("#new-note"));
        await page.keyboard.type(keyboardNote);
        await expect(status()).toHaveText("Saved");
        await processed(db);
        await tabTo(button("Remember"));
        await page.keyboard.press("Enter");
        await tabTo(questionBox());
        await page.keyboard.type("what is the code for the bike lock?");
        const reply = page.waitForResponse(
          (r) => r.url().endsWith("/api/recall"),
          { timeout: 150_000 },
        );
        reply.catch(() => {});
        await page.keyboard.press("Enter");
        const response = await (await reply).json();
        note(
          "answer",
          (response.parts ?? []).map((p: any) => p.text).join(" ") ||
            response.answer,
        );
        const citation = page
          .getByTestId("recall-answer")
          .getByRole("button")
          .first();
        await expect(citation).toBeVisible();
        check("answer gives 7302", /7302/.test(String(current.detail.answer)));
        await tabTo(citation);
        await shot("K-citation-focused");
        await page.keyboard.press("Enter");
        const region = page.getByRole("region", { name: "Cited passage" });
        await expect(region).toBeFocused();
        await expect(region.locator("mark")).toContainText("7302");
        await shot("K-cited-passage");
        await page.keyboard.press("Escape");
        await expect(citation).toBeFocused();
        await shot("K-returned");
      },
    );

    await step(
      "U",
      "model server unreachable (app pointed at a closed port)",
      async () => {
        const dead = `http://127.0.0.1:${closedPort}/v1`;
        await stop("api");
        await startApi(sourceDb, {
          MODEL_BASE_URL: dead,
          EMBEDDING_BASE_URL: dead,
        });
        try {
          await remember();
          const down = await submit(
            questionBox(),
            "what did the boiler man leave me?",
          );
          check(
            "reported as unavailable",
            down.response.fallback === "unavailable",
          );
          await expect(
            page.getByText(/Written answers are unavailable right now/),
          ).toBeVisible();
          await shot("U-unavailable", page, true);
          const keyword = await call("/captures?q=boiler");
          check(
            "keyword search still works",
            keyword.body.captures.length === 1,
          );
        } finally {
          await stop("api");
          await startApi(sourceDb);
        }
      },
    );

    await step(
      "5R",
      "reject a suggested connection, then undo (PRD step 5)",
      async () => {
        await processed(db);
        const pair = [ids.update!, ids.call!];
        const existing = await db.query(
          `SELECT id,rationale,from_memory_id,to_memory_id FROM current_note_relationships WHERE owner_id=$1
             AND capture_low_id=least($2::uuid,$3::uuid) AND capture_high_id=greatest($2::uuid,$3::uuid)`,
          [owner, ...pair],
        );
        // Explore opens the passage the connection hangs from: the app's own, when it suggested one.
        const to = await passageMemory(db, ids.call!);
        const from = existing.rowCount
          ? (
              await db.query<{ id: string; quote: string }>(
                "SELECT id,text AS quote FROM memories WHERE capture_id=$1 AND id IN ($2,$3)",
                [
                  ids.update!,
                  existing.rows[0].from_memory_id,
                  existing.rows[0].to_memory_id,
                ],
              )
            ).rows[0]!
          : await passageMemory(db, ids.update!);
        // Recorded either way: whether the app had suggested this connection by itself.
        note("suggestedByTheApp", Boolean(existing.rowCount));
        if (!existing.rowCount)
          note(
            "passages without a connection",
            (
              await db.query(
                "SELECT text FROM memories WHERE capture_id=ANY($1::uuid[]) AND is_current",
                [pair],
              )
            ).rows.map((memory) => memory.text),
          );
        const hidden = await db.query(
          `SELECT id FROM note_relationships WHERE owner_id=$1
             AND capture_low_id=least($2::uuid,$3::uuid) AND capture_high_id=greatest($2::uuid,$3::uuid)`,
          [owner, ...pair],
        );
        const link = existing.rows[0] ?? {
          id: hidden.rows[0]?.id ?? randomUUID(),
          rationale:
            "Synthetic seeded connection: both notes are about the Riverside utility service.",
        };
        if (!existing.rowCount)
          await db.query(
            `INSERT INTO note_relationships(id,owner_id,capture_low_id,capture_high_id,from_memory_id,to_memory_id,type,rationale,confidence,basis)
             VALUES($1,$2,least($3::uuid,$4::uuid),greatest($3::uuid,$4::uuid),$5,$6,'shared_project',$7,0.9,$8)
             ON CONFLICT (id) DO UPDATE SET from_memory_id=excluded.from_memory_id,to_memory_id=excluded.to_memory_id,
               type=excluded.type,rationale=excluded.rationale,confidence=excluded.confidence,basis=excluded.basis`,
            [
              link.id,
              owner,
              ...pair,
              from.id,
              to.id,
              link.rationale,
              randomBytes(32).toString("hex"),
            ],
          );
        const row = () => page.locator(`[data-relationship-row="${link.id}"]`);
        const panel = async () => {
          await open();
          const dialog = await openNote("expected in September");
          const related = dialog.getByRole("region", {
            name: "Related notes",
            exact: true,
          });
          await press(related.getByText("Related notes", { exact: true }));
          await expect(
            related.getByText("Loading related notes…"),
          ).toBeHidden();
          return related;
        };
        const inGraph = async () =>
          ((await call("/graph")).body.edges as { id: string }[]).some(
            (edge) => edge.id === link.id,
          );
        const inExplore = async () => {
          await open();
          await press(button("Explore"));
          await press(page.getByRole("button", { name: "List view" }));
          await page.waitForLoadState("networkidle");
          await press(
            page
              .getByRole("group", { name: "Memories in this projection" })
              .getByRole("button")
              .filter({ hasText: from.quote })
              .first(),
          );
          const reading = page.getByRole("complementary", {
            name: "Reading panel",
          });
          await expect(reading.getByRole("heading").first()).toBeVisible();
          // The heading shows while the note is still loading, and connections only after it.
          await expect(reading.getByText("Loading note…")).toBeHidden();
          await expect(reading).toContainText(from.quote);
          return (await reading.textContent())!.includes(link.rationale);
        };
        const inRemember = async (when: string) => {
          await remember();
          const answer = await submit(questionBox(), delayed);
          note(`citedNotes ${when}`, answer.cited.length);
          await press(page.getByRole("tab", { name: "Related" }));
          const shown = await page.getByRole("tabpanel").textContent();
          return {
            returned: (answer.response.relationships ?? []).some(
              (r: { id: string }) => r.id === link.id,
            ),
            shown: Boolean(shown?.includes(link.rationale)),
          };
        };

        await panel();
        await expect(row()).toBeVisible();
        await shot("5R-suggested");
        check("Explore shows the connection first", await inExplore());
        const first = await inRemember("before");
        check(
          "Remember shows the connection first",
          first.returned && first.shown,
        );

        await panel();
        await press(row().getByRole("button", { name: "Reject relationship" }));
        await expect(page.getByText("Relationship rejected.")).toBeVisible();
        await expect(row()).toHaveCount(0);
        await shot("5R-rejected");
        const again = await panel();
        await expect(row()).toHaveCount(0);
        check(
          "gone from the note's suggestions",
          !(await again.textContent())!.includes(link.rationale),
        );
        check("gone from the graph", !(await inGraph()));
        check("gone from Explore", !(await inExplore()));
        const second = await inRemember("after");
        check("gone from Remember", !second.returned && !second.shown);
        const found = (await call("/captures?q=Riverside")).body
          .captures as Note[];
        check(
          "both notes still searchable on their own",
          pair.every((id) => found.some((n) => n.id === id)),
        );

        const back = await panel();
        await press(back.getByText("Rejected relationships", { exact: true }));
        await press(
          row().getByRole("button", { name: "Undo relationship review" }),
        );
        await expect(
          page.getByText("Relationship review undone."),
        ).toBeVisible();
        const restored = await panel();
        await expect(row()).toBeVisible();
        check(
          "back in the note after undo",
          (await restored.textContent())!.includes(link.rationale),
        );
        check("back in the graph after undo", await inGraph());
        await shot("5R-undone");
      },
    );

    let deleted:
      | { id: string; key: string; memoryIds: string[]; capturedAt: string }
      | undefined;
    const gone = "september|november|august";
    await step("12", "delete a note", async () => {
      const id = ids.update!;
      const key = (
        await db.query("SELECT idempotency_key FROM captures WHERE id=$1", [id])
      ).rows[0].idempotency_key;
      const memoryIds = (
        await db.query("SELECT id FROM memories WHERE capture_id=$1", [id])
      ).rows.map((r) => r.id);
      // Rows the journey does not produce by itself, so that their absence later means something.
      const from = await passageMemory(db, id);
      const to = await passageMemory(db, ids.call!);
      await db.query(
        `INSERT INTO note_index_attempts(owner_id,capture_id,model,note_version,correction_version,attempts,retry_after)
         VALUES($1,$2,'journey-seed',0,0,1,now()+interval '1 day')`,
        [owner, id],
      );
      await db.query(
        `INSERT INTO memory_relationships(id,owner_id,from_memory_id,to_memory_id,type,rationale,confidence,status)
         VALUES($1,$2,$3,$4,'related','Synthetic seeded link between two Riverside passages.',0.5,'suggested')`,
        [randomUUID(), owner, from.id, to.id],
      );
      await db.query(
        `INSERT INTO memory_reviews(id,owner_id,memory_id,version,decision,idempotency_key,review_order)
         SELECT $1,$2,$3,1+COALESCE(max(version),0),'accepted',$4,
           (SELECT 1+COALESCE(max(review_order),0) FROM memory_reviews WHERE owner_id=$2)
         FROM memory_reviews WHERE memory_id=$3`,
        [randomUUID(), owner, from.id, randomUUID()],
      );
      const before = await derivedRows(db, id, memoryIds);
      note("rowsBefore", before);
      for (const table of [
        "note_index_attempts",
        "memory_relationships",
        "note_relationships",
        "note_relationship_reviews",
        "memory_reviews",
      ])
        check(`${table} has rows before deletion`, Number(before[table]) > 0);
      note("tablesWithItsWordsBefore", await tablesContaining(db, gone));
      await open();
      const dialog = await openNote("expected in September");
      await press(button("Delete thought", dialog));
      await dialog
        .getByRole("group", { name: "Confirm deletion" })
        .scrollIntoViewIfNeeded();
      await shot("12-confirm-delete");
      await press(button("Delete permanently", dialog));
      await expect(
        page.getByText("Thought deleted from active storage."),
      ).toBeVisible();
      await shot("12-deleted");
      deleted = { id, key, memoryIds, capturedAt: prd.update.at };
      check(
        "API no longer serves it",
        (await call(`/captures/${id}`)).status === 404,
      );
    });

    await step(
      "13",
      "gone from search, Remember, Explore, export and derived tables",
      async () => {
        if (!deleted) throw new Error("Step 12 did not delete");
        const words = new RegExp(gone, "i");
        await remember();
        for (const word of ["September", "November"]) {
          await questionBox().fill(word);
          await press(
            page.getByRole("button", { name: "Search text", exact: true }),
          );
          await expect(
            page.getByText("No matching notes.", { exact: false }),
          ).toBeVisible();
        }
        await shot("13-search-empty");
        const dialog = await allNotesView("September");
        await expect(dialog.getByText("No matching thoughts.")).toBeVisible();
        await press(button("Close"));

        await remember();
        const after = await submit(questionBox(), delayed);
        await shot("13-remember", page, true);
        check(
          "Remember does not cite the deleted note",
          after.passages.every((p) => p.captureId !== deleted!.id),
        );
        check(
          "no September, November or August in the answer or passages",
          !words.test(
            after.text + after.passages.map((p) => p.quote).join(" "),
          ),
        );

        const graph = await call("/graph");
        const graphText = JSON.stringify(graph.body);
        check(
          "graph has nothing from it",
          graph.status === 200 &&
            !graphText.includes(deleted.id) &&
            !words.test(graphText),
        );
        await press(button("Explore"));
        await press(page.getByRole("button", { name: "List view" }));
        await page.waitForLoadState("networkidle");
        check(
          "Explore list shows nothing from it",
          !words.test(await page.locator("main").innerText()),
        );
        await shot("13-explore", page, true);

        await open();
        const exporting = await allNotesView();
        const download = async (name: string) => {
          const wait = page.waitForEvent("download");
          wait.catch(() => {});
          await press(button(name, exporting));
          return readFileSync((await (await wait).path())!);
        };
        const json = JSON.parse(
          (await download("Export my memories")).toString("utf8"),
        );
        check(
          "JSON export has none of its words",
          !words.test(JSON.stringify(json)),
        );
        const sections = Object.entries(json)
          .filter(([, value]) => JSON.stringify(value)?.includes(deleted!.id))
          .map(([name]) => name);
        note("exportSectionsNamingItsId", sections);
        const zip = unzipSync(await download("Export Markdown"));
        const markdown = Object.entries(zip)
          .map(([name, data]) => name + "\n" + strFromU8(data))
          .join("\n");
        check(
          "Markdown export has none of its words or id",
          !words.test(markdown) && !markdown.includes(deleted.id),
        );
        await shot("13-export");

        const rows = await derivedRows(db, deleted.id, deleted.memoryIds);
        note("rowsAfter", rows);
        for (const [table, n] of Object.entries(rows))
          check(`${table} has no rows (${n})`, n === 0 || n === "table absent");
        const left = await tablesContaining(db, gone);
        check(
          `no table still holds its words (${JSON.stringify(left)})`,
          !Object.keys(left).length,
        );
        check(
          "no capture row",
          !(await db.query("SELECT 1 FROM captures WHERE id=$1", [deleted.id]))
            .rowCount,
        );
      },
    );

    const snapshot = async (pool: Pool) => ({
      captures: (
        await pool.query(
          "SELECT id,original_text,captured_at,note_version,idempotency_key FROM captures ORDER BY id",
        )
      ).rows,
      revisions: (
        await pool.query(
          "SELECT capture_id,version,text FROM note_revisions ORDER BY capture_id,version",
        )
      ).rows,
      corrections: (
        await pool.query(
          "SELECT capture_id,version,text FROM corrections ORDER BY capture_id,version",
        )
      ).rows,
      memories: (await pool.query("SELECT count(*)::int n FROM memories"))
        .rows[0].n,
      passages: (await pool.query("SELECT count(*)::int n FROM note_passages"))
        .rows[0].n,
      tombstones: (
        await pool.query(
          "SELECT capture_id FROM capture_tombstones ORDER BY capture_id",
        )
      ).rows,
    });
    let original: Awaited<ReturnType<typeof snapshot>> | undefined;
    let restored: Pool | undefined;
    await step(
      "14",
      "back up and restore into a separate empty database",
      async () => {
        const work = mkdtempSync(join(tmpdir(), "monolith-journey-backup-"));
        try {
          await processed(db);
          await stop("worker");
          original = await snapshot(db);
          const url = new URL(testDatabaseUrl);
          const dumps = join(work, "dumps").replaceAll("\\", "/");
          mkdirSync(dumps);
          const key = join(work, "age-key.txt");
          const run = (
            cmd: string,
            args: string[],
            env: Record<string, string> = {},
          ) => {
            const r = spawnSync(cmd, args, {
              cwd: root,
              env: { ...process.env, ...env },
              encoding: "utf8",
            });
            if (r.error) throw r.error;
            return r;
          };
          run("age-keygen", ["-o", key]);
          const recipient = run("age-keygen", ["-y", key]).stdout.trim();
          const bash =
            process.env.JOURNEY_BASH ??
            (process.platform === "win32"
              ? "C:/Program Files/Git/bin/bash.exe"
              : "bash");
          const backup = run(bash, ["infra/vps/backup.sh", "--once"], {
            BACKUP_DIR: dumps,
            BACKUP_PGHOST: url.hostname,
            BACKUP_PGPORT: url.port,
            BACKUP_PGUSER: decodeURIComponent(url.username),
            BACKUP_PGPASSWORD: decodeURIComponent(url.password),
            BACKUP_PGDATABASE: sourceDb,
            BACKUP_PGSSLMODE: "disable",
            BACKUP_AGE_RECIPIENT: recipient,
          });
          note("backup", (backup.stdout + backup.stderr).trim());
          const file = readdirSync(dumps).find((f) => f.endsWith(".dump.age"));
          check(
            "backup.sh wrote an encrypted dump",
            backup.status === 0 && !!file,
          );
          if (!file) return;
          // restore.ts requires a deletion record at least 60 s newer than the dump; wait rather than lower that.
          const m = /(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/.exec(file)!;
          const taken = Date.parse(
            `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`,
          );
          await sleep(Math.max(0, taken + 62_000 - Date.now()));
          await createDatabase(restoreDb);
          const restore = run(
            process.execPath,
            [
              "--import",
              "tsx",
              "infra/vps/restore.ts",
              "restore",
              "--dump",
              `${dumps}/${file}`,
              "--identity",
              key,
              "--live-from-env",
            ],
            {
              RESTORE_TARGET_URL: urlFor(restoreDb),
              RESTORE_LIVE_URL: urlFor(sourceDb),
              DATABASE_URL: "",
            },
          );
          note("restore", (restore.stdout + restore.stderr).trim());
          check(
            "restore.ts exits 0 and says SAFE TO USE",
            restore.status === 0 && restore.stdout.includes("SAFE TO USE"),
          );
        } finally {
          rmSync(work, { recursive: true, force: true });
        }
      },
    );

    await step(
      "15",
      "survivors intact after restore; deleted stays deleted, stale retry refused",
      async () => {
        if (!original || !deleted)
          throw new Error("No backup or deletion to verify");
        restored = new Pool({ connectionString: urlFor(restoreDb) });
        restored.on("error", () => {});
        const copy = await snapshot(restored);
        for (const part of Object.keys(original) as (keyof typeof original)[])
          check(
            `${part} identical`,
            JSON.stringify(copy[part]) === JSON.stringify(original[part]),
          );
        note("counts", {
          captures: copy.captures.length,
          memories: copy.memories,
          passages: copy.passages,
        });
        await stop("api");
        await startApi(restoreDb);
        const retry = await call("/captures", {
          method: "POST",
          body: JSON.stringify({
            originalText: prd.update.text,
            capturedAt: deleted.capturedAt,
            idempotencyKey: deleted.key,
          }),
        });
        note("staleCreate", retry);
        check(
          "stale create with the deleted key gets 410",
          retry.status === 410,
        );
        const edit = await call(`/captures/${deleted.id}/revisions`, {
          method: "POST",
          body: JSON.stringify({
            text: edited,
            expectedVersion: 1,
            operationId: crypto.randomUUID(),
          }),
        });
        note("staleEdit", edit);
        check(
          `stale edit refused (${edit.status})`,
          [404, 410].includes(edit.status),
        );
        check(
          "still absent after the retries",
          !(
            await restored.query(
              "SELECT 1 FROM captures WHERE id=$1 OR idempotency_key=$2",
              [deleted.id, deleted.key],
            )
          ).rowCount,
        );
        await open();
        const dialog = await allNotesView();
        await expect(dialog.locator(".capture-list li")).toHaveCount(
          original.captures.length,
        );
        check(
          "deleted text not shown",
          !/expected in (August|September)/.test(await dialog.innerText()),
        );
        await shot("15-restored");
      },
    );
    await restored?.end();
  } finally {
    await browser.close();
    for (const name of [...running.keys()]) await stop(name);
    await db.end();
  }
}

// ---------------------------------------------------------------- run
mkdirSync(join(out, "logs"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
for (const url of [chatUrl, embeddingUrl])
  if (!(await reachable(new URL("/health", url).href)))
    throw new Error(`Model server not reachable at ${url}`);
webPort = await freePort();
apiPort = await freePort();
closedPort = await freePort();
process.on("SIGINT", () => {
  void Promise.all([...running.keys()].map(stop)).then(() => process.exit(130));
});
admin = new Pool({ connectionString: urlFor("postgres") });
try {
  for (const viewport of ["desktop", "phone"] as const)
    if (chosen === "both" || chosen === viewport) await journey(viewport);
} finally {
  for (const name of [...running.keys()]) await stop(name);
  for (const name of [sourceDb, restoreDb]) {
    const ours = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname=$1 AND shobj_description(oid,'pg_database')=$2",
      [name, mark],
    );
    if (ours.rowCount) await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
  }
  await admin.end();
  writeReceipt();
}
const failed = results.filter((r) => r.status === "fail").length;
console.log(
  `\n${results.length - failed}/${results.length} steps passed; receipt and screenshots in ${out}`,
);
if (failed || !results.length) process.exitCode = 1;
