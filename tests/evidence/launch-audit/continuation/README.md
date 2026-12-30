# November 16, 2026

> Historical excerpt. Totals apply to the original run.

## Fresh local verification and review

- `npm run verify`: exit 0; 221 tests across 33 files, typecheck, web production
  build. Dedicated disposable local pgvector DB;
  unrelated existing databases/containers were not reused or restarted.
- Standalone intelligence fixture acceptance: final exit 0, including exact
  citations, direction/interface expectations, deletion/reprocessing/isolation,
  export and PostgreSQL restart. Historical acceptance JSON restored byte-for-byte;
  this run's synthetic JSON is retained here.
- Failed attempt retained: Docker's dynamic host port changed after the harness
  restarted the DB; subsequent connections to the old port were refused. Fixed
  the ignored Compose configuration to an inspected free fixed port and reran;
  no source assertion changed. An earlier Compose startup also encountered an
  occupied candidate port; no listener or unrelated container was modified.
- Independent `gpt-6-astra` high-reasoning review found no material issue in PR #27.
  Scope and limitations: `independent-review.md`. No browser suite or live-provider
  evaluation was rerun in these receipts. Prior browser results remain historical.
