import type { MemoryConnection, MemoryEvidence } from "@monolith/contracts";
import { matchRelationPassage, type RelationRequest } from "./recall-relations";

const label = (value: string) =>
  (
    value
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu) ?? []
  ).join(" ");

export function namesRelationshipEndpoint(
  item: MemoryEvidence,
  name: string,
): boolean {
  return (
    label(item.subject).replace(/^the /u, "") === name &&
    ` ${label(item.quote)} `.includes(` ${name} `)
  );
}

const relationshipTypes = new Set([
  "dependency",
  "delegation",
  "independent_verification",
  "complementary_responsibilities",
  "supporting_evidence",
  "shared_entity",
  "shared_project",
]);

/** Look for a short path of eligible, attributed passages. A memory ID joins
 * the hops, so a shared label alone cannot connect evidence about two people. */
export function findRelationshipPath(
  request: RelationRequest,
  sources: readonly MemoryEvidence[],
  edges: readonly MemoryConnection[],
  limit: number,
) {
  if (request.scope === "independence" || limit < 2) return undefined;
  const byId = new Map(
    sources
      .filter(
        (item) =>
          item.temporalState === "current" && item.attribution === "owner",
      )
      .map((item) => [item.id, item]),
  );
  const outgoing = new Map<
    string,
    Array<{ to: string; edge: MemoryConnection }>
  >();
  const add = (from: string, to: string, edge: MemoryConnection) => {
    const list = outgoing.get(from) ?? [];
    list.push({ to, edge });
    outgoing.set(from, list);
  };
  for (const edge of edges) {
    const from = byId.get(edge.fromMemoryId);
    const to = byId.get(edge.toMemoryId);
    if (
      !edge.grounded ||
      edge.status === "rejected" ||
      (edge.provenance !== "explicit" && edge.status !== "accepted") ||
      !relationshipTypes.has(edge.type) ||
      !from ||
      !to ||
      from.captureId === to.captureId ||
      (request.scope === "dependency" &&
        (edge.type !== "dependency" || edge.direction !== "from_to")) ||
      ![from, to].every((item) =>
        edge.evidence.some(
          (citation) =>
            citation.memoryId === item.id &&
            citation.captureId === item.captureId &&
            citation.quote === item.quote &&
            citation.noteVersion === (item.noteVersion ?? 0) &&
            citation.spanStart === item.spanStart &&
            citation.spanEnd === item.spanEnd,
        ),
      )
    )
      continue;
    // The projection direction names the two supporting memories. Verify
    // that each source states a dependency between their focal subjects.
    if (edge.type === "dependency") {
      const left = label(from.subject).replace(/^the /u, "");
      const right = label(to.subject).replace(/^the /u, "");
      if (
        !left ||
        !right ||
        left === right ||
        ![from, to].every(({ quote }) =>
          matchRelationPassage(
            { left, right, scope: "dependency" },
            quote,
          ).some(
            (claim) => claim.kind === "dependency" && claim.exactEndpoints,
          ),
        )
      )
        continue;
    }
    add(from.id, to.id, edge);
    if (request.scope === "any") add(to.id, from.id, edge);
  }

  const targets = new Set(
    [...byId.values()]
      .filter((item) => namesRelationshipEndpoint(item, request.right))
      .map(({ id }) => id),
  );
  if (!targets.size) return undefined;
  const queue = [...byId.values()]
    .filter((item) => namesRelationshipEndpoint(item, request.left))
    .map(({ id }) => ({ ids: [id], links: [] as MemoryConnection[] }));
  for (const path of queue) {
    const last = path.ids.at(-1)!;
    if (path.links.length && targets.has(last)) {
      const evidence = path.ids.map((id) => byId.get(id)!);
      const facets = evidence.map((item, i) => ({
        text: `Connection source: “${item.quote}” [${i + 1}]`,
        citations: [i + 1],
        supported: true,
      }));
      const partial = path.links.some(({ type }) => type !== "dependency");
      if (partial)
        facets.push({
          text: "The notes contain a linked trail. They leave the direct relationship between the requested subjects unresolved.",
          citations: [],
          supported: false,
        });
      return {
        evidence,
        links: path.links,
        synthesis: {
          answer: facets.map(({ text }) => text).join("\n"),
          facets,
          partial,
        },
      };
    }
    if (path.ids.length >= Math.min(3, limit)) continue;
    for (const { to, edge } of outgoing.get(last) ?? []) {
      if (
        !path.ids.some(
          (id) => byId.get(id)!.captureId === byId.get(to)!.captureId,
        )
      )
        queue.push({ ids: [...path.ids, to], links: [...path.links, edge] });
    }
  }
  return undefined;
}
