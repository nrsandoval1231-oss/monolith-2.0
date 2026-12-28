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
- D016 (owner-approved 2026-11-22): Hosting and processing stay as follows. (1) The app stays as deployed: Cloudflare Pages, the API Worker and Access, with Neon Free as the live database. Nothing moves. (2) A Hostinger VPS runs two things only: the memory processor (the existing worker CLI, `apps/worker/src/cli.ts`) and nightly database backups. It is not app hosting, accepts no inbound traffic and uses the restricted processor database role, never an admin credential. The Cloudflare scheduled-worker entry stays in the code, unscheduled; the VPS CLI is the chosen runner. (3) Model provider is OpenAI: extraction model `gpt-6.2-astra` (temporary; it will change), reasoning effort `medium`, embeddings `text-embedding-3-small` at 1536 dimensions. When processing is enabled, capture text is sent to OpenAI under that account's terms. (4) Application budget caps are set to the maximums the code allows (`MODEL_DAILY_TOKENS=10000000`, `MODEL_DAILY_COST_MICROUSD=100000000`); a spend limit on the OpenAI account is the real backstop, because application reservations are not billing. (5) Backups are nightly dumps kept 30 days, alongside Neon's own short point-in-time history. A deleted memory therefore remains in backups for up to 30 days after deletion; restores must re-apply deletions before use (DATA_LIFECYCLE.md). Delivery is three bounded PRs (model configuration; processor on the VPS with a short operator runbook, which D011 treats as a subordinate operational record; backups and restore), each reviewed before the next. Reasoning effort is part of the processing version because it changes extraction output; the output-token cap is not. Out of scope: moving off Cloudflare or Neon, settling budgets to actual usage, GitHub long-document handling, moving search text out of the URL, image/audio capture. Alpha scope (owner, 2026-11-22): owner-only; multi-user stays out of scope under D012. **Supersession:** for alpha the VPS nightly dumps (30 days, encrypted to a public key) replace the D015 backup arrangement (Windows PC, 14 days); `infra/backup/` stays in the repository as a superseded earlier implementation and is not scheduled.
- D017 (owner decision, 2026-11-22): Neon stays the live database on the Free plan plus Neon's $5/month add-on (shown in the console as "run one project 24/7": 250 compute-hours, 5 GB storage, 25 GB network transfer). Reason: the processor and the 5-minute staging cron keep the compute awake, which at the smallest size is about 180 compute-hours a month, above the Free 100. The add-on's terms were not verified by the repository authors. With it, the VPS processor polls every 15 seconds (`PROCESSOR_IDLE_POLL_SECONDS`); on the Free plan alone it must be 1200. Postgres major version confirmed 17 (`PG_MAJOR=17`). D016's "Neon Free" is amended accordingly; the 6-hour history window is unchanged until the owner says otherwise.
- D018 (owner request, 2026-11-22): `docs/HANDOFF_LOCAL_BUILDER.md` is an operational continuity record for the builder working in the owner's local checkout: current state, the live facts the owner reported, what only the owner can do, and next steps. Subordinate to the PRD and this file (D011); it adds no product scope and is replaced, not accumulated, when the state changes. It deliberately omits the server's address and any credential.
- D019 (owner decision, 2026-11-22): Monolith may share the existing Hostinger VPS with n8n and Traefik. Preserve existing services, their traffic and administrator access. This amends D016's dedicated-host assumption: Monolith itself still runs only its processor and backups there, with no inbound app ports. Host sharing does not authorize firewall/SSH changes, database operations, service activation or provider calls; those retain their specific approval boundaries.
- D020 (owner direction, 2026-12-18) — [PRD v0.4](PRD.md) defines Monolith as a private notebook that saves as you type, organizes notes automatically and finds the right passage from a few clues. Amend D002 for the single-owner text release. Open directly to writing. See, Speak and attachments follow later. Keep Remember source-backed and 3D Explore optional, with an equivalent list. Use Monolith as the visible name and warm ivory throughout, superseding the conflicting November treatment. Preserve D003 with separate owner-authored revisions and interpretation corrections. Retain the original until deletion. Borrow the writing, organization and portability patterns of Recall and Recall 2.0 within the existing Monolith architecture. D012 and D016 through D019 remain in force. Deployment, access to private notes, pilot activation and provider spend require separate approval.

## D021 — Monolith identity (December 18, 2026)

The owner selected [04 Sage & Clay](BRAND.md) for all surfaces. This replaces all earlier visual identity decisions, including the metallic M, legacy type and graph colors. Preserve D020 product behavior, evidence requirements and release gates.

## D022 — Local memory engine development (December 18, 2026)

Owner approved [PRD §§8–11](PRD.md) and the [roadmap](ROADMAP.md). Keep one evidence-backed memory engine within the existing architecture. Preserve D020, D021 and the active Sprint 002B scope. Continue local development and synthetic evaluation with GitHub review. Hold hosted activation for a separate decision under D016–D019. Research comparisons confer no vendor, spending or data access approval.

## D023 — Bring the approved interface into Sprint 002E (December 19, 2026)

The owner moved the UI work into the next sprint. After 002D merges, implement [04 Sage & Clay](BRAND.md) across all three screens alongside Markdown export. [002E acceptance](ROADMAP.md#sprint-002e) supersedes earlier scheduling references in sprint handoffs. Preserve D021, D022 and local-only development. Keep large-archive optimization in 004 and new media ingestion in 006.

## D024 — Memory Engine 2.0

Sprint 003 extends the same PostgreSQL/pgvector, API and leased worker. Original owner text remains independently retrievable. Derived evidence and suggested relationships carry revision-specific references and owner review. Default rollout treats the model configuration separately from retrieval, connection generation and UI changes. An uncertain cost or unsupported configuration closes remote processing. Budget controls, consent, deletion and rollback remain prerequisites. Development and comparative evaluation use synthetic notes only. Deploying a new model or reprocessing the personal notebook requires separate authorization.

## D025 — Obelisk family presentation

The owner requested a shared identity for Monolith and Obelisk. This supersedes the visual direction in D021 and D023 only. The original standing-book shape and open seam are retained. Its colors, uppercase Jost wordmark, app icon treatment and the UI follow Obelisk Identity 1.0. Keep the existing notebook interactions, privacy boundaries and memory evaluation requirements. The owner approved this identity on December 27, 2026. The [family brand guide and artwork](design-reference/obelisk-family/README.md) are canonical.

## D026 — Note search for Remember (proposed)

Status: proposed. Remember lists matching notes from a note-level search
(identifiers, then fused word and meaning ranks) over current text, indexed by
the existing worker in PostgreSQL/pgvector. No answer is written from it. A
local model may be configured with `MODEL_LOCAL=true` on a loopback address.
Migrations 020–021 and re-running the runtime grants are required before
deployment, which needs its own approval.

## D026 — Answers from notes (proposed)

Status: proposed, off by default behind `RECALL_NOTE_ANSWERS`. Every searched
note goes into the evidence record. A reply with no sentence to show, after one
more search, is "not in your notes" with the nearest notes. The server check marks
what a cited note does not hold and never removes a sentence. Citations are
server-built and re-read. Enabling it needs the answer gates to be met and the
owner's approval; no new migration is required.

The record holds up to 19,000 characters of notes, 21,000 on the second search,
so that 100 notes averaging 150 characters go in whole. A local model therefore
needs a context of 12,288 tokens per request. By estimate at 2.55 characters a
token, with 1,111 tokens of instructions, the longest question and follow-up
context and 2,400 reply tokens, the first request takes about 11,300 tokens and
the second about 12,200.

Quote first, where the reply had to copy the sentence stating the answer before
writing, was tried and removed by the owner's rule because answerable questions
fell: with it on, 27 of 30 unanswerable ones were declined and 222 of 280
answerable ones were right; with it off, 6 of 30 and 249 of 280.
