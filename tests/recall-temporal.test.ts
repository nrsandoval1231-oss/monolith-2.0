import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { expect, test } from "vitest";
import { RecallRepository } from "../packages/db/src/recall";

function row(
  text: string,
  subject: string,
  predicate: string,
  capturedAt: string,
  temporal = "current",
  originalText = text,
) {
  const start = originalText.indexOf(text);
  if (start < 0) throw new Error("test_quote_missing_from_source");
  const spanStart = Array.from(originalText.slice(0, start)).length;
  return {
    id: randomUUID(),
    capture_id: randomUUID(),
    source_kind: "capture",
    original_text: originalText,
    text,
    span_start: spanStart,
    span_end: spanStart + Array.from(text).length,
    source_sha256: createHash("sha256").update(originalText).digest("hex"),
    subject,
    predicate,
    value: text,
    entities: [subject],
    memory_type: "fact",
    temporal_state: temporal,
    attribution: "owner",
    confidence: 1,
    review_state: "unreviewed",
    source_revision: 0,
    captured_at: capturedAt,
    created_at: capturedAt,
    keyword: 1,
    semantic: 0,
    semantic_own: 0,
    no_embedding: true,
  };
}

/** Exercise the real recall/provenance path with source-valid rows and no provider. */
function repository(rows: ReturnType<typeof row>[]) {
  const client = {
    async query(sql: string) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
      if (sql === "SET LOCAL enable_nestloop=off; SET LOCAL jit=off")
        return { rows: [] };
      if (sql.includes("phraseto_tsquery")) return { rows: [] };
      if (sql.includes("FROM memories m")) return { rows };
      if (sql.includes("FROM memory_connection_projection"))
        return { rows: [] };
      throw new Error("unexpected_mock_query");
    },
    release() {},
  };
  const pool = {
    async query() {
      return { rows: [{ present: 1 }], rowCount: rows.length };
    },
    async connect() {
      return client;
    },
  } as unknown as Pool;
  return new RecallRepository(pool, null);
}

test("a later historical capture cannot suppress a current fact of the same facet", async () => {
  const current = row(
    "Orchid launch date is December 12, 2026.",
    "Orchid",
    "launch date",
    "2026-11-10T12:00:00Z",
  );
  const historical = row(
    "Historical note: Orchid launch date was December 1, 2026 before it moved.",
    "Orchid",
    "launch date",
    "2026-11-11T12:00:00Z",
    "historical",
  );
  const result = await repository([historical, current]).recall(
    "owner",
    "What is the current Orchid launch date?",
  );
  expect(new Set(result.evidence.map((item) => item.id))).toEqual(
    new Set([current.id, historical.id]),
  );
  expect(result.answer.indexOf(current.text)).toBeLessThan(
    result.answer.indexOf(historical.text),
  );
  expect(result.answer).toContain("Historical source");
  expect(result.uncertainties.join(" ")).toContain(
    "capture time alone does not establish supersession",
  );
});

test("role lookup abstains for an unknown subject instead of returning another project's leader", async () => {
  const lead = row(
    "Cobalt project lead is Dara Bell.",
    "Cobalt",
    "lead",
    "2026-11-10T12:00:00Z",
  );
  const repo = repository([lead]);
  for (const question of [
    "Who leads Orchid?",
    "who leads orchid?",
    "Who supervises Orchid?",
  ]) {
    const result = await repo.recall("owner", question);
    expect(result.evidence).toEqual([]);
    expect(result.missingEvidence).toBe(true);
  }
  const known = await repo.recall("owner", "Who leads Cobalt?");
  expect(known.evidence.map((item) => item.id)).toEqual([lead.id]);
  expect(known.missingEvidence).toBe(false);
});

test("typed slots retain unknown possessive and of/for subjects with positive controls", async () => {
  const contact = row(
    "Cobalt phone: +1-202-555-0187; email dara@example.invalid; website https://cobalt.example.invalid.",
    "Cobalt",
    "contact",
    "2026-11-10T12:00:00Z",
  );
  const launch = row(
    "Cobalt launch date is December 12, 2026.",
    "Cobalt",
    "launch date",
    "2026-11-10T12:00:00Z",
  );
  const repo = repository([contact, launch]);
  for (const question of [
    "What is Orchid's phone number?",
    "What email address is listed for Orchid?",
    "What is the website of orchid?",
    "What is the launch date for Orchid?",
  ]) {
    const result = await repo.recall("owner", question);
    expect(result.evidence).toEqual([]);
    expect(result.missingEvidence).toBe(true);
    const known = await repo.recall(
      "owner",
      question.replace(/orchid/gi, "Cobalt"),
    );
    expect(known.evidence.length).toBeGreaterThan(0);
    expect(known.missingEvidence).toBe(false);
  }
});

test("a possessive count question preserves its subject after How did", async () => {
  const count = row(
    "Cobalt launch count changed from two to three.",
    "Cobalt",
    "launch count",
    "2026-11-10T12:00:00Z",
  );
  const repo = repository([count]);
  const known = await repo.recall(
    "owner",
    "How did Cobalt's launch count change?",
  );
  expect(known.evidence.map((item) => item.id)).toEqual([count.id]);
  const unknown = await repo.recall(
    "owner",
    "How did Orchid's launch count change?",
  );
  expect(unknown.evidence).toEqual([]);
  expect(unknown.missingEvidence).toBe(true);
});

test("retrieval paraphrases match actual extraction metadata without relying on a database predicate", async () => {
  const search = row(
    "Harbor decision: PostgreSQL with pgvector will power server-side hybrid keyword and vector search.",
    "Harbor",
    "will use",
    "2026-11-10T12:00:00Z",
  );
  search.memory_type = "decision";
  search.entities = ["Harbor", "PostgreSQL", "pgvector"];
  const backup = row(
    "Harbor decision: PostgreSQL will store nightly backups.",
    "Harbor",
    "will use",
    "2026-11-10T12:00:00Z",
  );
  backup.memory_type = "decision";
  const otherProject = row(
    "Cobalt uses hybrid keyword and vector search.",
    "Cobalt",
    "will use",
    "2026-11-10T12:00:00Z",
  );
  otherProject.memory_type = "decision";
  const result = await repository([backup, otherProject, search]).recall(
    "owner",
    "Which database supports Harbor semantic retrieval?",
  );
  expect(result.evidence.map((item) => item.id)).toEqual([search.id]);
  expect(result.evidence[0]?.quote).toBe(search.text);
  expect(result.missingEvidence).toBe(false);
});

test("a source-valid person-subject role survives person, relationship and fact classification", async () => {
  const description =
    "Atlas is a synthetic field-notes project for park volunteers.";
  const quote =
    "Mira Chen is its project lead at fictional Lantern Cooperative.";
  const original = `${description} ${quote}`;
  const project = row(
    description,
    "Atlas",
    "is",
    "2026-11-10T12:00:00Z",
    "current",
    original,
  );
  project.memory_type = "project";
  project.attribution = "third_party";
  const otherProject = row(
    "Harbor is a documentation search project.",
    "Harbor",
    "is",
    "2026-11-10T12:00:00Z",
  );
  otherProject.memory_type = "project";
  const otherLead = row(
    "Omar Vale leads Harbor.",
    "Omar Vale",
    "leads",
    "2026-11-10T12:00:00Z",
  );
  otherLead.entities = ["Harbor", "Omar Vale"];
  for (const kind of ["person", "relationship", "fact"]) {
    const lead = row(
      quote,
      "Mira Chen",
      "leads",
      "2026-11-10T12:00:00Z",
      "current",
      original,
    );
    lead.memory_type = kind;
    lead.attribution = "third_party";
    lead.capture_id = project.capture_id;
    lead.entities = ["Mira Chen", "Atlas", "Lantern Cooperative"];
    const repo = repository([otherProject, otherLead, project, lead]);
    const answer = await repo.recall("owner", "Who leads Atlas?");
    expect(answer.evidence.map((item) => item.id)).toEqual([lead.id]);
    expect(answer.missingEvidence).toBe(false);
    const unrelated = await repo.recall("owner", "Who leads Orchid?");
    expect(unrelated.evidence).toEqual([]);
    expect(unrelated.missingEvidence).toBe(true);
  }
});

test("an explicit role quotation does not require a separately classified project memory", async () => {
  const original =
    "Larch Grove is fictional. Mira Chen leads Larch Grove. Its volunteer orientation is scheduled for November 25, 2026.";
  for (const kind of ["relationship", "person", "fact"]) {
    const lead = row(
      "Mira Chen leads Larch Grove.",
      "Mira Chen",
      "leads",
      "2026-11-17T12:00:00Z",
      "current",
      original,
    );
    lead.memory_type = kind;
    lead.entities = ["Mira Chen", "Larch Grove"];
    const repo = repository([lead]);
    for (const question of [
      "Who leads Larch Grove?",
      "who leads larch grove?",
      "Who manages Larch Grove?",
    ]) {
      const answer = await repo.recall("owner", question);
      expect(answer.evidence.map((item) => item.id)).toEqual([lead.id]);
      expect(answer.missingEvidence).toBe(false);
    }
    const unknown = await repo.recall("owner", "Who leads Orchid?");
    expect(unknown.evidence).toEqual([]);
  }
  for (const text of [
    "Mira Chen leads Cedar. Larch Grove is independent of Cedar.",
    "Mira Chen does not lead Larch Grove.",
    "Mira Chen might lead Larch Grove.",
  ]) {
    const unsupported = row(text, "Mira Chen", "leads", "2026-11-17T12:00:00Z");
    unsupported.memory_type = "relationship";
    unsupported.entities = [
      "Mira Chen",
      "Larch Grove",
      ...(text.includes("Cedar") ? ["Cedar"] : []),
    ];
    const answer = await repository([unsupported]).recall(
      "owner",
      "Who leads Larch Grove?",
    );
    expect(answer.evidence).toEqual([]);
    expect(answer.missingEvidence).toBe(true);
  }
});

test("split third-party budget reports do not establish a confirmed amount", async () => {
  const estimate = row(
    "Mira reports the Atlas pilot budget is 400 dollars. This is her estimate, not a confirmed budget.",
    "Atlas pilot budget",
    "is estimated by Mira at",
    "2026-11-10T12:00:00Z",
  );
  estimate.entities = ["Mira", "Atlas"];
  estimate.attribution = "third_party";
  estimate.memory_type = "project";
  const claim = "Omar reports the Atlas pilot budget is 650 dollars.";
  const discrepancy = "The discrepancy with Mira has not been resolved.";
  const original = `${claim} ${discrepancy}`;
  const reported = row(
    claim,
    "Atlas pilot budget",
    "reported by Omar as",
    "2026-11-11T12:00:00Z",
    "current",
    original,
  );
  reported.entities = ["Omar", "Atlas"];
  reported.attribution = "third_party";
  reported.memory_type = "project";
  const unresolved = row(
    discrepancy,
    "",
    "status",
    "2026-11-11T12:00:00Z",
    "current",
    original,
  );
  unresolved.capture_id = reported.capture_id;
  unresolved.entities = ["Atlas", "Mira"];
  unresolved.memory_type = "project";
  const result = await repository([estimate, reported, unresolved]).recall(
    "owner",
    "What is the confirmed Atlas budget?",
  );
  expect(result.evidence.map((item) => item.id)).toEqual(
    expect.arrayContaining([estimate.id, reported.id]),
  );
  expect(result.missingEvidence).toBe(true);
  expect(result.answer).toContain("do not establish a confirmed value");
});

test("confirmation requires an affirmative current owner statement about the requested facet", async () => {
  for (const text of [
    "The Atlas budget is not confirmed at 500 dollars.",
    "The Atlas budget will be confirmed at 500 dollars.",
    "The Atlas meeting is confirmed. The Atlas budget is 500 dollars.",
  ]) {
    const unsupported = row(text, "Atlas", "budget", "2026-11-10T12:00:00Z");
    const result = await repository([unsupported]).recall(
      "owner",
      "What is the confirmed Atlas budget?",
    );
    expect(result.missingEvidence).toBe(true);
  }
  const confirmed = row(
    "I confirmed the Atlas budget at 500 dollars.",
    "Atlas",
    "budget",
    "2026-11-11T12:00:00Z",
  );
  const result = await repository([confirmed]).recall(
    "owner",
    "What is the confirmed Atlas budget?",
  );
  expect(result.evidence.map((item) => item.id)).toEqual([confirmed.id]);
  expect(result.missingEvidence).toBe(false);
  expect(result.answer).not.toContain("do not establish a confirmed value");
  const historical = { ...confirmed, temporal_state: "historical" };
  expect(
    (
      await repository([historical]).recall(
        "owner",
        "What is the confirmed Atlas budget?",
      )
    ).missingEvidence,
  ).toBe(true);
  const thirdParty = { ...confirmed, attribution: "third_party" };
  expect(
    (
      await repository([thirdParty]).recall(
        "owner",
        "What is the confirmed Atlas budget?",
      )
    ).missingEvidence,
  ).toBe(true);
});

test("current date recall distinguishes withdrawal and an event's documentation", async () => {
  const planned = row(
    "Quail deployment is scheduled for April 8, 2027.",
    "Quail",
    "deployment date",
    "2027-02-10T12:00:00Z",
  );
  const withdrawal = row(
    "Quail deployment has been canceled.",
    "Quail",
    "deployment date",
    "2027-02-11T12:00:00Z",
  );
  const checklist = row(
    "Quail deployment checklist was written on April 9, 2027.",
    "Quail",
    "deployment date",
    "2027-02-12T12:00:00Z",
  );
  const response = await repository([planned, withdrawal, checklist]).recall(
    "owner",
    "What is the current Quail deployment date?",
  );
  expect(response.missingEvidence).toBe(true);
  expect(response.evidence.map(({ id }) => id)).toEqual([
    withdrawal.id,
    planned.id,
  ]);
  expect(response.answer).toContain("Schedule withdrawal");
  expect(response.answer).not.toContain(checklist.text);
});

test("exact identifier navigation retains a verified source with an unknown answer", async () => {
  const exact = row(
    "Inventory tag VX-481 belongs to the Quill release.",
    "Quill",
    "release identifier",
    "2027-02-10T12:00:00Z",
  );
  const decoy = row(
    "Inventory tag VX-481A is assigned to the Night release.",
    "Night",
    "release identifier",
    "2027-02-11T12:00:00Z",
  );
  const response = await repository([exact, decoy]).recall(
    "owner",
    "What is the email address for VX-481?",
  );
  expect(response.missingEvidence).toBe(true);
  expect(response.evidence.map(({ id }) => id)).toEqual([exact.id]);
  expect(response.parts).toEqual([
    expect.objectContaining({ supported: false, citations: [1] }),
  ]);
});

test("identifier status requires a current state for every requested reference", async () => {
  const checked = row(
    "PX-521 is closed. PX-522 was mentioned in the docket.",
    "Quill",
    "incident status",
    "2027-02-10T12:00:00Z",
  );
  const outdated = row(
    "PX-522 was open.",
    "Quill",
    "incident status",
    "2027-02-09T12:00:00Z",
    "superseded",
  );
  const response = await repository([checked, outdated]).recall(
    "owner",
    "What are the current statuses of PX-521 and PX-522?",
  );
  expect(response.missingEvidence).toBe(true);
  expect(response.evidence.map(({ id }) => id)).toEqual([checked.id]);
  expect(response.parts?.at(-1)?.text).toContain("px-522");
});

test("independent conflicting identifier status claims remain unresolved", async () => {
  const closed = row(
    "PX-521 is closed.",
    "Quill",
    "incident status",
    "2027-02-10T12:00:00Z",
  );
  const open = row(
    "PX-521 is open.",
    "Quill",
    "incident status",
    "2027-02-11T12:00:00Z",
  );
  const response = await repository([closed, open]).recall(
    "owner",
    "What is the current status of PX-521?",
  );
  expect(response.missingEvidence).toBe(true);
  expect(response.evidence).toHaveLength(2);
  expect(response.parts?.at(-1)).toMatchObject({
    supported: false,
    kind: "unknown",
  });
});

test("a postponement clue can retrieve a dated event described as slipping", async () => {
  const source = row(
    "Quill deployment slipped because the installation permit is pending.",
    "Quill",
    "deployment update",
    "2027-02-10T12:00:00Z",
  );
  const decoy = row(
    "Quill design review was moved to April 18, 2027.",
    "Quill",
    "review update",
    "2027-02-11T12:00:00Z",
  );
  const response = await repository([source, decoy]).recall(
    "owner",
    "Why was Quill deployment postponed?",
  );
  expect(response.missingEvidence).toBe(false);
  expect(response.evidence.map(({ id }) => id)).toEqual([source.id]);
});
