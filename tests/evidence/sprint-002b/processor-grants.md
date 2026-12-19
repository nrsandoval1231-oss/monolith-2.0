# Sprint 002B processor permissions

Remediation for [PR #60](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/60) at `e07aee862ab08819a9b501e5cdc7419d95748af1`. Main includes D022 from PR #61 at `312a533`.

## Worker permission audit

| Worker operation | Required access |
| --- | --- |
| Job admission, claim, retry, lease recovery, publication state and idle diagnostics | Read `captures`, `corrections`, `processing_jobs` and `current_note_organization`. Insert jobs and update their processor, status, lease, retry and completion fields. Update `captures.state`. The UPDATE grants also permit the worker's row locks. |
| Extraction and source eligibility | Read `note_revisions` for current note text and `corrections` for applicable interpretations. Read GitHub connections, repositories, documents, versions and observations. Shared source SQL references these tables for web notes as well as imported sources. |
| Source-validated publication and relationship reconciliation | Read `memories`, `memory_embeddings`, `memory_reviews`, `memory_relationships` and the same source metadata. Insert memories, embeddings, carried reviews and links, retire older memories through `memories.is_current` and delete obsolete relationship rows. |
| Generated organization | Read, insert and update the generated fields of `note_organization`. Read `current_note_organization` to detect eligible catch-up. |
| Model budget accounting | Read and insert `model_usage`. Update reservation status and actual token and cost counters. |

The remediation grants reads on the two notebook relations and five GitHub provenance tables. It retains the existing write grants and preserves their column restrictions. The separate processor regression confirms that the deployed role lacks notebook revision writes and GitHub source mutations, and lacks access to owner overrides, GitHub authorization states and sync runs. Existing shared bootstrap grants for capture lifecycle remain in place.

## Regression and verification

The new regression starts a fresh login role through `infra/cloudflare/enable-processing.ts`, which calls the shipped `apply-processing-grants.mjs` against `processing-grants.sql`. It never supplies API grants. Before the fix the worker failed an empty batch with SQLSTATE `42501` on `current_note_organization`. After the fix the same test reaches idle, organizes a note saved without processing, processes an edited revision, publishes current September evidence while retaining August in history, and fills in missing organization for a previously completed job without duplicate catch-up. Both grants tests passed. The `psql` route independently applied and verified the same SQL against a disposable role.

| Check | Result |
| --- | --- |
| `npm ci` | 240 packages installed |
| `npm test -- tests/intelligence-grants.test.ts` | 2 passed |
| `npm run verify:fast -- --db` | Typecheck and 186 tests across 24 files passed |
| `npm run verify` | Typecheck, 384 tests across 55 files, web build and API and worker dry-run builds passed |
| `npm run test:browser` | 88 passed |
| `npm run test:browser:intelligence` | 12 passed |
| `npm run test:browser:canonical` | 4 passed |
| `npm run test:browser:pilot` | 4 passed |
| `npm run test:browser:csp` | 1 passed |
| `npm run test:restore-drill` | 37/37 checks passed |

PostgreSQL/pgvector and backup tools were local. All worker input was synthetic and model execution used deterministic fixtures. Hosted role and provider behavior remain outside this receipt.
