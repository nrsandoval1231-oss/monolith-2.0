import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";

const project = "monolith-003a-baseline-" + randomBytes(6).toString("hex");
const password = randomBytes(24).toString("base64url");
const database = "monolith_003a_baseline_test";
const root = process.cwd();
const fixturePath = new URL("./universe-baseline.json", import.meta.url);
const resultPath = new URL("./universe-baseline-result.json", import.meta.url);
const proc = spawn("docker.exe", ["run", "--rm", "--name", project, "-e", `POSTGRES_PASSWORD=${password}`, "-e", "POSTGRES_USER=monolith", "-e", `POSTGRES_DB=${database}`, "-p", `127.0.0.1::5432`, "pgvector/pgvector:pg17"], { stdio: "ignore", windowsHide: true });
const ps = String.raw`$rows = docker.exe port ${project} 5432/tcp; if ($rows -notmatch '^127\.0\.0\.1:(\d+)$') { throw 'Disposable database listener did not bind loopback' }; [Console]::WriteLine($Matches[1])`;
let pool;
try {
  let port;
  for (let attempt=0; attempt<50; attempt++) {
    try {
      const result = execFileSync("powershell.exe", ["-NoProfile","-NonInteractive","-Command",ps], { encoding:"utf8" }).trim();
      port = Number(result); break;
    } catch { if (proc.exitCode !== null) throw new Error("Disposable PostgreSQL failed to start"); await new Promise(r=>setTimeout(r,400)); }
  }
  if (!port) throw new Error("Could not allocate disposable loopback mapping");
  const url = `postgresql://monolith:${password}@127.0.0.1:${port}/${database}`;
  pool = new Pool({connectionString:url,connectionTimeoutMillis:1000,max:5});
  let ready=false;
  for(let i=0;i<80;i++){try{await pool.query("select 1");ready=true;break}catch{await new Promise(r=>setTimeout(r,250))}}
  if(!ready) throw new Error("Disposable PostgreSQL failed health check");
  const { migrate } = await import("../packages/db/src/migrate.ts");
  const { CaptureRepository } = await import("../packages/db/src/captures.ts");
  const { ProcessingRepository } = await import("../packages/db/src/processing.ts");
  const { RecallRepository } = await import("../packages/db/src/recall.ts");
  const fixture = JSON.parse(await (await import("node:fs/promises")).readFile(fixturePath, "utf8"));
  await migrate(pool);
  const failedModel={mode:"fixture",model:"frozen-failure-v1",embeddingModel:"frozen-failure-v1",dimensions:32,version:"frozen-failure-v1",async embed(){throw new Error("unreachable")},async extract(){throw new Error("fixture_unknown_source")}};
  const model={mode:"fixture",model:"frozen-success-v1",embeddingModel:"frozen-success-v1",dimensions:32,version:"frozen-success-v1",async embed(_owner,texts){return {vectors:texts.map(()=>Array(32).fill(1/Math.sqrt(32))),usage:{inputTokens:0,outputTokens:0,embeddingTokens:0,costMicrousd:0}}},async extract(_owner,source){const quote=source.originalText.split("\n\n")[1];const subject=source.originalText.split("\n")[0].slice(2);const doc=docs.find(d=>d.id===subject);return {candidates:[{kind:"project",source:"capture",start:0,end:Array.from(quote).length,quote,subject,predicate:"responsibility",value:quote,entities:[subject],temporal:"current",attribution:"owner",confidence:0.9,durable:true}],organization:{title:subject,tags:[],collections:doc.collections??[{kind:"project",label:subject}]},usage:{inputTokens:0,outputTokens:0,embeddingTokens:0,costMicrousd:0}}}};
  const repo=new CaptureRepository(pool,{processingVersion:model.version});
  const owner="baseline-"+randomUUID();
  const docs=fixture.dataset;
  const captures=[];
  for(const d of docs) {
    const c=await repo.create(owner,{originalText:`# ${d.id}\n\n${d.body}\n\nREADME project responsibilities: ${d.body}`,capturedAt:d.capturedAt??new Date().toISOString(),idempotencyKey:randomUUID()});
    captures.push(c.capture);
  }
  const processor=new ProcessingRepository(pool,model,undefined,true,true);
  const failedRepo=new CaptureRepository(pool,{processingVersion:failedModel.version});
  const failedProcessor=new ProcessingRepository(pool,failedModel,undefined,true,true);
  const failureOwner=owner+"-failure";
  const failedCapture=(await failedRepo.create(failureOwner,{originalText:"A synthetic note whose extractor fails but whose text remains directly searchable.",capturedAt:new Date().toISOString(),idempotencyKey:randomUUID()})).capture;
  await failedProcessor.runBatch(failureOwner,1);
  const processed=await (async()=>{let n=0;for(let i=0;i<12;i++){const k=await processor.runBatch(owner,2);n+=k;if(!k)break;}return n;})();
  const queries=fixture.queries;
  const reports=[];
  for(const {name,question:q,expected} of queries) {
    const response=await new RecallRepository(pool,model).recall(owner,q,fixture.method.topK);
    const byText=new Map(captures.map(c=>[c.id,c.originalText.split("\n")[0].slice(2)]));
    const got=[...new Set(response.evidence.map(e=>byText.get(e.captureId)).filter(Boolean))];
    const validCitations=response.evidence.filter(e=>{const source=captures.find(c=>c.id===e.captureId);return source&&Array.from(source.originalText).slice(e.spanStart,e.spanEnd).join("")===e.quote}).length;
    reports.push({name,expected,got,expectedFound:expected.filter(x=>got.includes(x)).length,expectedDenominator:expected.length,unexpected:got.filter(x=>!expected.includes(x)),hit:expected.length?expected.every(x=>got.includes(x)):response.evidence.length===0,evidenceCount:response.evidence.length,validCitations,citationDenominator:response.evidence.length,citationsValid:validCitations===response.evidence.length});
  }
  const failedRecall=await new RecallRepository(pool,null).recall(failureOwner,"directly searchable synthetic note",5);
  const rel=await pool.query("SELECT count(*)::int n FROM note_relationships WHERE owner_id=$1",[owner]);
  const memories=await pool.query("SELECT count(*)::int n FROM memories WHERE owner_id=$1 AND is_current",[owner]);
  const failureSearchIncludesOriginal=failedRecall.evidence.some(e=>e.captureId===failedCapture.id);
  const errorCounts=(await pool.query("SELECT error_code,count(*)::int n FROM processing_jobs WHERE owner_id=$1 GROUP BY error_code",[failureOwner])).rows;
  const edges=await pool.query(`SELECT a.value from_value,b.value to_value,n.type,n.rationale FROM note_relationships n JOIN memories a ON (a.owner_id,a.id)=(n.owner_id,n.from_memory_id) JOIN memories b ON (b.owner_id,b.id)=(n.owner_id,n.to_memory_id) WHERE n.owner_id=$1 ORDER BY 1,2`,[owner]);
  const originalPersisted=(await pool.query("SELECT count(*)::int n FROM captures WHERE owner_id=$1 AND original_text ILIKE '%directly searchable%'",[failureOwner])).rows[0].n;
  const result={schemaVersion:1,fixture:"tests/universe-baseline.json",revision:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),finishedAt:new Date().toISOString(),counts:{documents:docs.length+1,currentMemories:memories.rows[0].n,relationships:rel.rows[0].n,failedExtraction:errorCounts,failedOriginalPersisted:originalPersisted,failureRecallEvidence:failedRecall.evidence.length},summary:{queries:reports.length,queryCasesPassing:reports.filter(r=>r.hit).length,expectedFactsFound:reports.reduce((n,r)=>n+r.expectedFound,0),expectedFactDenominator:reports.reduce((n,r)=>n+r.expectedDenominator,0),validCitations:reports.reduce((n,r)=>n+r.validCitations,0),citationDenominator:reports.reduce((n,r)=>n+r.citationDenominator,0)},results:reports,relationshipEvidence:edges.rows};
  await (await import("node:fs/promises")).writeFile(resultPath,JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result,null,2));
  await pool.query("DELETE FROM users WHERE id=ANY($1::text[])",[[owner,failureOwner]]);
} finally {
  if(pool) { try{await pool.end()}catch{} }
  try { execFileSync("docker.exe",["rm","--force","--volumes",project],{stdio:"ignore"}); } catch {}
}
