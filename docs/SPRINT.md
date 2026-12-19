# Sprint 002C · Grounded note relationships

## Scope

- Reuse consent-gated worker leases, current organization, validated source passages and PostgreSQL/pgvector. Use shared metadata and semantic similarity to shortlist, then require explicit compatible evidence in both owner-written passages.
- Resolve people only with corroborating explicit contact identifiers. Require independently supported project and topic labels for project links. Record explicit temporal follow-ups from later to earlier without claiming supersession.
- Return stable note pairs with scoped passages, type, rationale, confidence and review state. In the editor, make both passages inspectable and offer confirm, reject and undo without taking focus from the writing surface.
- Keep rejected links accessible from either endpoint through independent pagination while the active list stays bounded. Carry rejection through edits and rebuilds. Keep confirmation on unchanged evidence. Fence reads, publication and writes by eligibility and version. Cascade deletion through links and reviews. Use the same current grounded links in Remember and Explore.

## Acceptance and handoff

Extend synthetic Riverside with ambiguous contacts, unrelated projects, same-label decoys, changed terms, rejection, undo, concurrent review, interrupted processing, stale results and deleted evidence. Verify both exact passages, stable direction and absence of hidden resurrection. Preserve Sprint 001B and 002B regressions and inspect retained and deleted links in a populated restore drill.

Run the local full verification gates and open a dedicated PR for independent review. Dismissible contextual timing belongs to 002D, portability to 002E, ranking experiments to 003 and the Universe redesign to 004. [PRD and D022](PRD.md) · [Roadmap](ROADMAP.md)
