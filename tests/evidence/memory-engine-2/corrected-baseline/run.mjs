import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Pool } from "pg";

const project = "monolith-corrected-baseline-" + randomBytes(6).toString("hex");
const password = randomBytes(24).toString("base64url");
const database = "monolith_corrected_baseline";
const fixturePath = new URL("./fixture.json", import.meta.url);
const resultPath = new URL(process.argv[2] || "./run-result.json", import.meta.url);
const originalUuid = globalThis.crypto.randomUUID;
const portScript = String.raw`$rows = docker.exe port ${project} 5432/tcp; if ($rows -notmatch '^127\.0\.0\.1:(\d+)$') { throw 'Disposable database listener did not bind loopback' }; [Console]::WriteLine($Matches[1])`;
let pool;
let proc;
try {
  let connectionString = process.env.TEST_DATABASE_URL;
  if (connectionString) {
    const url = new URL(connectionString);
    if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
      !/^\/[a-z][a-z0-9_]*_test$/u.test(url.pathname) || url.search || url.hash)
      throw new Error("Use a disposable PostgreSQL *_test database on 127.0.0.1");
  } else {
    proc = spawn("docker.exe", ["run", "--rm", "--name", project, "-e", `POSTGRES_PASSWORD=${password}`, "-e", "POSTGRES_USER=monolith", "-e", `POSTGRES_DB=${database}`, "-p", "127.0.0.1::5432", "pgvector/pgvector:pg17"], { stdio: "ignore", windowsHide: true });
    let port;
    for (let attempt = 0; attempt < 50; attempt++) {
      try { port = Number(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", portScript], { encoding: "utf8" }).trim()); break; }
      catch { if (proc.exitCode !== null) throw new Error("Disposable PostgreSQL failed to start"); await new Promise(r => setTimeout(r, 400)); }
    }
    if (!port) throw new Error("Could not allocate disposable loopback mapping");
    connectionString = `postgresql://monolith:${password}@127.0.0.1:${port}/${database}`;
  }
  pool = new Pool({ connectionString, connectionTimeoutMillis: 1000, max: 5 });
  let ready = false;
  for (let i = 0; i < 80; i++) { try { await pool.query("select 1"); ready = true; break; } catch { await new Promise(r => setTimeout(r, 250)); } }
  if (!ready) throw new Error("Disposable PostgreSQL failed health check");
  // Repositories sort tied results by generated record IDs. Stable IDs and
  // serial ingestion are confined to this standalone disposable fixture.
  let sequence = 0;
  globalThis.crypto.randomUUID = () =>
    `00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12, "0")}`;
  const { migrate } = await import("../../../../packages/db/src/migrate.ts");
  const { CaptureRepository } = await import("../../../../packages/db/src/captures.ts");
  const { ProcessingRepository } = await import("../../../../packages/db/src/processing.ts");
  const { RecallRepository } = await import("../../../../packages/db/src/recall.ts");
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  const temporalDates = { "Temporal-plan": "2027-01-12", "Temporal-change": "2027-01-19", "Polaris-plan": "2027-02-03", "Polaris-change": "2027-02-10" };
  for (const [id, date] of Object.entries(temporalDates)) {
    const note = fixture.dataset.find(d => d.id === id);
    if (!note?.body.includes(date)) throw new Error(`Temporal fixture date missing from intended body: ${id}`);
  }
  await migrate(pool);
  const renamedIds = new Set(["Aster", "Borealis", "Cinder", "Polaris-plan", "Polaris-change"]);
  const sharedIds = new Set(["GitHub", "Unrelated", "Lookalike", "Ambiguous"]);
  const universes = {
    original: fixture.dataset.filter(d => !renamedIds.has(d.id)),
    renamed: fixture.dataset.filter(d => renamedIds.has(d.id) || sharedIds.has(d.id)),
  };
  const fixedNow = "2026-12-05T12:00:00.000Z";
  const owners = Object.fromEntries(Object.keys(universes).map(name => [name, `baseline-${name}-${randomUUID()}`]));
  const captureLabels = new Map();
  const docsByOwner = new Map();
  const failedModel = { mode: "fixture", model: "frozen-failure-v1", embeddingModel: "frozen-failure-v1", dimensions: 32, version: "frozen-failure-v1", async embed() { throw new Error("unreachable"); }, async extract() { throw new Error("fixture_unknown_source"); } };
  const vectorFor = text => {
    const vector = Array(32).fill(0);
    for (const token of text.toLocaleLowerCase("en-US").match(/[a-z0-9]+/g) ?? []) {
      let hash = 2166136261;
      for (const char of token) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
      const index = hash % vector.length;
      vector[index] += 1;
    }
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
    return vector.map(value => value / norm);
  };
  const model = {
    mode: "fixture", model: "frozen-success-v2", embeddingModel: "frozen-success-v2", dimensions: 32, version: "frozen-success-v2",
    async embed(_owner, texts) { return { vectors: texts.map(vectorFor), usage: { inputTokens: 0, outputTokens: 0, embeddingTokens: 0, costMicrousd: 0 } }; },
    async extract(_owner, source) {
      const id = source.originalText.split("\n")[0].slice(2);
      const doc = fixture.dataset.find(d => d.id === id);
      if (!doc) throw new Error(`fixture source not found: ${id}`);
      const bodyStartUtf16 = source.originalText.indexOf(doc.body);
      if (bodyStartUtf16 < 0) throw new Error(`fixture body not found: ${id}`);
      const start = Array.from(source.originalText.slice(0, bodyStartUtf16)).length;
      const quote = doc.body;
      return { candidates: [{ kind: "project", source: "capture", start, end: start + Array.from(quote).length, quote, subject: id, predicate: "responsibility", value: quote, entities: [id], temporal: "current", attribution: "owner", confidence: 0.9, durable: true }], organization: { title: id, tags: [], collections: doc.collections ?? [{ kind: "project", label: id }] }, usage: { inputTokens: 0, outputTokens: 0, embeddingTokens: 0, costMicrousd: 0 } };
    },
  };
  await pool.query("select 1");
  for (const [universe, docs] of Object.entries(universes)) {
    const repo = new CaptureRepository(pool, { processingVersion: model.version });
    const captures = [];
    for (const d of docs) {
      const originalText = `# ${d.id}\n\n${d.body}\n\nREADME project responsibilities: ${d.body}`;
      const c = await repo.create(owners[universe], { originalText, capturedAt: d.capturedAt ?? fixedNow, idempotencyKey: randomUUID() });
      captures.push(c.capture); captureLabels.set(c.capture.id, d.id);
    }
    docsByOwner.set(universe, docs);
    const processor = new ProcessingRepository(pool, model, undefined, true, true);
    for (let i = 0; i < 12; i++) { if (!(await processor.runBatch(owners[universe], 3))) break; }
    const current = await pool.query("select count(*)::int n from memories where owner_id=$1 and is_current", [owners[universe]]);
    if (current.rows[0].n !== docs.length) throw new Error(`${universe}: expected ${docs.length} current memories, got ${current.rows[0].n}`);
  }
  const reports = [];
  for (const query of fixture.queries) {
    const universe = query.universe ?? (query.name.startsWith("renamed") ? "renamed" : "original");
    const docs = docsByOwner.get(universe);
    const captures = (await pool.query("select id,original_text from captures where owner_id=$1 order by id", [owners[universe]])).rows;
    const response = await new RecallRepository(pool, model).recall(owners[universe], query.question, fixture.method.topK);
    const got = [...new Set(response.evidence.map(e => captureLabels.get(e.captureId)).filter(Boolean))].sort();
    const expected = [...query.expected].sort();
    const citationChecks = response.evidence.map(e => {
      const source = captures.find(c => c.id === e.captureId);
      const intended = docs.find(d => d.id === captureLabels.get(e.captureId));
      const sliced = source && Array.from(source.original_text).slice(e.spanStart, e.spanEnd).join("");
      return Boolean(source && intended && sliced === e.quote && e.quote === intended.body);
    });
    const unexpected = got.filter(x => !expected.includes(x));
    reports.push({ name: query.name, universe, question: query.question, expected, got, expectedFound: expected.filter(x => got.includes(x)).length, expectedDenominator: expected.length, unexpected, hit: expected.length ? expected.every(x => got.includes(x)) && unexpected.length === 0 : response.evidence.length === 0, evidenceCount: response.evidence.length, validCitations: citationChecks.filter(Boolean).length, citationDenominator: response.evidence.length, citationsValid: citationChecks.every(Boolean), reportedMissingEvidence: response.missingEvidence, answerParts: response.parts ?? null });
  }
  const failureOwner = `baseline-failure-${randomUUID()}`;
  const failedRepo = new CaptureRepository(pool, { processingVersion: failedModel.version });
  const failedCapture = (await failedRepo.create(failureOwner, { originalText: "A synthetic note whose extractor fails but whose text remains directly searchable.", capturedAt: fixedNow, idempotencyKey: randomUUID() })).capture;
  await new ProcessingRepository(pool, failedModel, undefined, true, true).runBatch(failureOwner, 1);
  const failedRecall = await new RecallRepository(pool, null).recall(failureOwner, "directly searchable synthetic note", 5);
  const err = await pool.query("select error_code,count(*)::int n from processing_jobs where owner_id=$1 group by error_code", [failureOwner]);
  const counts = await Promise.all(Object.entries(owners).map(async ([universe, owner]) => {
    const [memories, rels] = await Promise.all([pool.query("select count(*)::int n from memories where owner_id=$1 and is_current", [owner]), pool.query("select count(*)::int n from note_relationships where owner_id=$1", [owner])]);
    return { universe, currentMemories: memories.rows[0].n, relationships: rels.rows[0].n };
  }));
  let persistedQuotationChecks = 0;
  for (const [universe, owner] of Object.entries(owners)) {
    const rows = await pool.query("select m.text as quote,m.span_start,m.span_end,c.original_text,c.id from memories m join captures c on (c.owner_id,c.id)=(m.owner_id,m.capture_id) where m.owner_id=$1 and m.is_current order by c.id,m.span_start,m.id", [owner]);
    for (const row of rows.rows) {
      const expectedBody = docsByOwner.get(universe).find(d => d.id === captureLabels.get(row.id))?.body;
      const persistedSlice = Array.from(row.original_text).slice(row.span_start, row.span_end).join("");
      if (!expectedBody || row.quote !== expectedBody || persistedSlice !== row.quote) throw new Error(`Persisted quote failed intended-body assertion for ${universe}/${captureLabels.get(row.id)}`);
      persistedQuotationChecks++;
    }
  }
  const result = { schemaVersion: 2, fixture: "tests/evidence/memory-engine-2/corrected-baseline/fixture.json", revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), finishedAt: new Date().toISOString(), counts: { universes: counts, documents: counts.reduce((n, x) => n + x.currentMemories, 0) + 1, failedExtraction: err.rows, failedOriginalPersisted: Number((await pool.query("select count(*)::int n from captures where owner_id=$1 and original_text ilike '%directly searchable%'", [failureOwner])).rows[0].n), failureRecallEvidence: failedRecall.evidence.length, isolatedOwners: Object.keys(owners).length, persistedQuotationChecks }, summary: { queries: reports.length, queryCasesPassing: reports.filter(r => r.hit).length, expectedFactsFound: reports.reduce((n, r) => n + r.expectedFound, 0), expectedFactDenominator: reports.reduce((n, r) => n + r.expectedDenominator, 0), validCitations: reports.reduce((n, r) => n + r.validCitations, 0), citationDenominator: reports.reduce((n, r) => n + r.citationDenominator, 0), invalidCitationCases: reports.filter(r => !r.citationsValid).map(r => r.name) }, results: reports };
  await writeFile(resultPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(result, null, 2));
  await pool.query("delete from users where id=any($1::text[])", [[...Object.values(owners), failureOwner]]);
} finally {
  globalThis.crypto.randomUUID = originalUuid;
  if (pool) { try { await pool.end(); } catch {} }
  if (proc) {
    try { execFileSync("docker.exe", ["rm", "--force", "--volumes", project], { stdio: "ignore" }); } catch {}
  }
}
