import type { PoolClient } from "pg";
import {
  eligibleSql,
  evidence,
  notRejectedSql,
  sourceFields,
  sourceJoin,
} from "./recall";
/** Called within the extraction completion transaction. Links remain suggestions. */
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
  await client.query(
    `DELETE FROM memory_relationships r WHERE r.owner_id=$1 AND EXISTS (SELECT 1 FROM memories m WHERE m.owner_id=$1 AND m.id IN(r.from_memory_id,r.to_memory_id) AND NOT (${eligibleSql}))`,
    [owner],
  );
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
        `INSERT INTO memory_relationships(id,owner_id,from_memory_id,to_memory_id,type,rationale,confidence,status) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,'suggested') ON CONFLICT(owner_id,from_memory_id,to_memory_id,type) DO NOTHING`,
        [
          owner,
          edgeFrom.id,
          edgeTo.id,
          type,
          rationale,
          Math.min(from.confidence, to.confidence, 0.75),
        ],
      );
    }
}
