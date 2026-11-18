# Canonical decisions
- D001: Monolith 2.0 is standalone and user-centered; no dependency on Orloom, Foxglove, GridLens or other projects.
- D002: Capture-first interface: See, Speak, Write; calm, minimal, no left sidebar.
- D003: Originals and model interpretations are distinct, versioned records with provenance.
- D004: Private by default; no automatic third-party ingestion or outbound action.
- D005: TypeScript modular monorepo; React/Vite + Hono; PostgreSQL/pgvector; Cloudflare app hosting; private R2 assets.
- D006: No GitHub Actions requirement; local verification and independent review receipts before merge.
- D007: One canonical PRD; no uncontrolled parallel specification documents.
- D008: Build proof of grounded memory before proactive intelligence or SaaS expansion.
Open choices are tracked in the PRD, not silently treated as settled.
- D014 (approved 2026-11-13): GitHub project intelligence follows “Monolith understands. Foxglove verifies. Orloom executes.” Store selected knowledge and versioned evidence through the existing memory pipeline, never repository mirrors or a second memory engine. The subordinate audit/design is in `docs/superpowers/specs/2026-11-13-github-project-intelligence-design.md`; design approval authorizes implementation, not deployment or real-data ingestion.
- D009: Durable memory work uses owner-scoped PostgreSQL jobs/leases, not a new queue service; defaults disable provider calls.
- D010: The first recall answers are extractive and cited. Deterministic fixture measurements do not establish live-model quality; missing rationale is stated, not invented.
- D011: The supporting documents in docs/ (data lifecycle, memory intelligence, retrieval evaluation, UI canon/implementation/acceptance, pilot readiness/acceptance, build plan) are operational or acceptance records subordinate to the PRD and this file; they may not redefine product scope. New specification documents require a decision entry here.
- D012: Single-owner identity (one allowlisted Access subject) is an MVP constraint. Multi-user requires a new decision covering subject provisioning and cross-user tests before any second user. GET endpoints are not rate limited (writes and export are); accepted for the single-owner pilot behind Access.
- D013: tests/evidence/ is retained as proof for acceptance claims. The 221 existing PNGs (about 74 MB) stay tracked, with hashes in tests/evidence/png-sha256-manifest.json. New PNGs under tests/evidence/ are gitignored; commit text results and hash manifests, not new binaries. Stripping PNGs from history (git filter-repo plus force-push) needs explicit approval.
- D015 (owner decision, 2026-11-17): Gate 1 backups are free and owner-operated. `npm run backup` takes a daily encrypted `pg_dump -Fc` of the staging database to an operator folder outside the repo (newest 14 kept); `npm run restore-check` restores the newest into a local scratch database and re-applies every deletion in the live tombstone record. Accepted loss: up to 24 hours; Neon's 6-hour history is the short-term net. No paid Neon plan, no new service. A dependency-free script set under `infra/backup/`; passphrase and database URL stay in a private env file outside the repo.
