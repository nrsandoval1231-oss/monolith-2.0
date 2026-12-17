import type { PoolClient } from "pg";
import {
  eligibleSql,
  evidence,
  notRejectedSql,
  sourceFields,
  sourceJoin,
} from "./recall";
const endKey = (captureId: string, text: string) => captureId + "\n" + text;
const linkKey = (type: string, a: string, b: string) =>
  [type, ...[a, b].sort()].join("\u0000");
/** Called within the extraction completion transaction. New links are suggestions until the owner reviews them. */
export async function reconcile(
  client: PoolClient,
  owner: string,
  captureId: string,
): Promise<void> {
  // A short transaction-local owner lock keeps concurrent reconciliation order
  // deterministic without another queue or retaining any private text.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    owner + ":memory-reconcile",
  ]);
  // Remove stale generation/revision edges; never persist a derived current-state flag.
  const stale = (
    await client.query(
      `DELETE FROM memory_relationships r WHERE r.owner_id=$1 AND EXISTS (SELECT 1 FROM memories m WHERE m.owner_id=$1 AND m.id IN(r.from_memory_id,r.to_memory_id) AND NOT (${eligibleSql})) RETURNING r.type,r.status,r.from_memory_id,r.to_memory_id`,
      [owner],
    )
  ).rows.filter((r) => r.status !== "suggested");
  // Reprocessing gives interpretations new ids. Carry the owner's accept/reject onto a
  // re-suggested link only when it joins the same two captures with the same type and
  // unchanged interpretation text; anything else returns as a fresh suggestion.
  const carried = new Map<string, string>();
  if (stale.length) {
    const ends = new Map<string, string>(
      (
        await client.query(
          "SELECT id,capture_id,text FROM memories WHERE owner_id=$1 AND id=ANY($2::uuid[])",
          [owner, stale.flatMap((r) => [r.from_memory_id, r.to_memory_id])],
        )
      ).rows.map((m) => [m.id, endKey(m.capture_id, m.text)]),
    );
    for (const r of stale) {
      const a = ends.get(r.from_memory_id),
        b = ends.get(r.to_memory_id);
      if (a && b) carried.set(linkKey(r.type, a, b), r.status);
    }
  }
  const rows = (
    await client.query(
      `SELECT ${sourceFields} FROM memories m ${sourceJoin} WHERE m.owner_id=$1 AND ${eligibleSql} AND ${notRejectedSql} AND (m.capture_id=$2 OR EXISTS(SELECT 1 FROM memories n WHERE n.owner_id=$1 AND n.capture_id=$2 AND n.is_current AND (n.subject=m.subject OR n.entities && m.entities))) ORDER BY m.created_at DESC,m.id LIMIT 1000`,
      [owner, captureId],
    )
  ).rows;
  const valid = [];
  for (const row of rows) {
    const m = await evidence(row);
    if (m && m.reviewState !== "rejected") valid.push(m);
  }
  for (const fresh of valid.filter((m) => m.captureId === captureId))
    for (const other of valid) {
      if (fresh.id === other.id || fresh.captureId === other.captureId)
        continue;
      if (fresh.github?.repositoryId !== other.github?.repositoryId) continue;
      const [from, to] = fresh.id < other.id ? [fresh, other] : [other, fresh];
      const shared = from.entities.filter(
        (x) =>
          x.trim().length > 0 &&
          from.quote.toLowerCase().includes(x.toLowerCase()) &&
          to.quote.toLowerCase().includes(x.toLowerCase()) &&
          to.entities.some((y) => x.toLowerCase() === y.toLowerCase()),
      );
      let type: string | null = null;
      let rationale = "";
      if (
        from.subject.trim().length > 0 &&
        to.subject.trim().length > 0 &&
        from.predicate.trim().length > 0 &&
        to.predicate.trim().length > 0 &&
        from.quote.toLowerCase().includes(from.subject.toLowerCase()) &&
        to.quote.toLowerCase().includes(to.subject.toLowerCase()) &&
        from.subject.toLowerCase() === to.subject.toLowerCase() &&
        from.predicate.toLowerCase() === to.predicate.toLowerCase() &&
        from.value.toLowerCase() !== to.value.toLowerCase()
      ) {
        const changed =
          /\b(changed|instead|originally|previously|no longer)\b/i.test(
            from.quote + " " + to.quote,
          );
        type = changed ? "potential_supersedes" : "potential_conflict";
        rationale = changed
          ? "Sources explicitly name the same subject; model-classified property values differ and temporal language suggests a possible change. Inspect both sources; this is an unconfirmed interpretation."
          : "Sources explicitly name the same subject; model-classified property values differ. This is an unconfirmed interpretation; neither source is automatically preferred.";
      } else if (shared.length) {
        type =
          from.kind === "project" ||
          to.kind === "project" ||
          from.kind === "decision" ||
          to.kind === "decision"
            ? "shared_project"
            : "related";
        rationale =
          "Sources explicitly mention the same entity: " +
          shared.join(", ") +
          ". This does not establish identity beyond the quoted evidence.";
      }
      if (!type) continue;
      const [edgeFrom, edgeTo] =
        type === "potential_supersedes" &&
        (from.capturedAt < to.capturedAt ||
          (from.temporalState === "historical" &&
            to.temporalState !== "historical"))
          ? [to, from]
          : [from, to];
      await client.query(
        `INSERT INTO memory_relationships(id,owner_id,from_memory_id,to_memory_id,type,rationale,confidence,status) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7) ON CONFLICT(owner_id,from_memory_id,to_memory_id,type) DO NOTHING`,
        [
          owner,
          edgeFrom.id,
          edgeTo.id,
          type,
          rationale,
          Math.min(from.confidence, to.confidence, 0.75),
          carried.get(
            linkKey(
              type,
              endKey(from.captureId, from.text),
              endKey(to.captureId, to.text),
            ),
          ) ?? "suggested",
        ],
      );
    }
}
