# Live-provider local run — synthetic captures only

Run: 2026-11-11 to 2026-11-13, local sandbox (PostgreSQL 16 + pgvector, Node 22), code through
`e8381e7` on `claude/modest-euler-vg8exh`. Not a deployed-staging run and not a quality baseline.
No credentials, private captures or provider response bodies are retained. The API key was injected by
the sandbox network proxy and is not in any file.

## Configuration exercised
- Extraction `gpt-6.1-sol` (chat completions); embeddings `text-embedding-3-large` at 3072 dimensions;
  `https://api.openai.com/v1`; `MODEL_TIMEOUT_MS=30000`.
- App ceilings set to their maximums (10,000,000 tokens/day, 100,000,000 microUSD/day). These are
  application reservations, not a provider-side spending cap; none was set.
- Prices configured: 2,000,000 input and 10,000,000 output microUSD per million tokens; embedding price
  130,000 was an estimate (OpenAI's guide gives no per-token price).

## Findings fixed during the run (each with a committed test)
| Finding | Fix | Commit |
| --- | --- | --- |
| `gpt-6.1-sol` rejects `max_tokens` and `temperature: 0` (HTTP 400) | `max_completion_tokens: 8192`, `reasoning_effort: low` | `83b35d7` |
| Model codepoint offsets unreliable (quote truncated); structured `value` failed validation | Verbatim `quote` anchored by the app; non-string `value` dropped; strict span validation unchanged; `extract-v2` | `c50b1ab` |
| Reasons cut off from decision quotes | Quote must cover the item and its stated reason; `extract-v3` | `2adfa26` |
| Keyword-only rationale check missed reasons without keywords | Model-classified `has_rationale` flag (migration 008); legacy keyword fallback kept; `extract-v4` | `4b39fe1` |
| Generic verb "decide" matched an unrelated decision (car-insurance question) | Intent words no longer keyword evidence unless alone | `e8381e7` |

## Observed live behavior (4 synthetic captures, hand-checked)
- Final run, `extract-v4`: all current memories had exact in-source quotes and `has_rationale = true`.
- Rationale question about the Postgres choice cited the capture and did not abstain.
- Harbor Lamp "why" question no longer abstained but returned one of the two pricing sources;
  the second was not retrieved (open).
- A question with no matching capture abstained once intent words stopped acting as keywords.
- A "garden idea" capture produced no memory; not reviewed for whether that is correct.
- Usage (all runs in the dev database): 18 completed extractions, 5,124 input / 3,811 output tokens,
  48,358 microUSD at configured prices; 18 completed embeddings, 306 tokens, 49 microUSD; 6 failed
  extraction calls with no recorded usage (provider 400s and, before the Node proxy setting, 401s).
- Jobs that exhaust three attempts stay `failed` until explicitly reprocessed.
- Node `fetch` ignored the sandbox proxy until `NODE_USE_ENV_PROXY=1` and `NODE_EXTRA_CA_CERTS` were set.

## Verification commands run (2026-11-12)
- `npx tsc --noEmit`: clean. `npx prettier --check packages tests`: clean.
- `npx vitest run`: 20 files, 168 tests passed (PostgreSQL, fixture/mocked provider).
- `npm run test:retrieval`: macro recall@8 1.0, precision@8 1.0, attribution 1.0 on the revised fixture set.
  The "multi-memory project decisions" case now expects 2 memories instead of 3 (owner-approved: the dropped
  memory never mentions Monolith and only matched on the word "decided"), so recall 1.0 is not comparable to
  the earlier 1.0 on the old set.
- Browser, with Chromium build 1243 linked in place of the pinned 1254 build: `test:browser` 72/72,
  `test:browser:intelligence` 10/10, `test:browser:canonical` 4/4, `test:browser:pilot` 4/4. Suites rewrote
  tracked evidence images/timings; those were restored (D013) and not committed. `test:browser:csp` not run.

## Not established
Live-provider quality, citation validity or latency at any useful sample size; calibration of the
`has_rationale` flag (it is the model's classification, not verified); behavior on the deployed staging
Workers (no secret is set there; processing remains disabled); provider privacy/retention approval beyond
the owner's instruction to proceed with synthetic data; backup/restore; real personal data.
