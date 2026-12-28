# Monolith mission

Build a private notebook that preserves original writing and can recover the right passage from a remembered fragment or question. The [product requirements](docs/PRD.md) own capture, privacy and retrieval behavior. [D022](docs/DECISIONS.md#d022--local-memory-engine-development-december-18-2026) authorizes local synthetic memory-engine development with independent review.

## Current engineering assignment

The owner's December 2026 completion mission covers recall accuracy and the remaining product requirements. [PR #81](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/81) carries it and includes [draft PR #78](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/78) with its failed holdouts. One candidate failed its independent evaluation and the rebuilt answer path misses the bars on development questions, so the mission is open. See [STATE](STATE.md) for the decision it waits on.

## Acceptance and authority

The [003G criteria at the draft head](https://github.com/nrsandoval1231-oss/monolith-2.0/blob/886eded4901f8d2da33317289b5b864f3968f88b/docs/SPRINT.md) require original benchmark preservation, at least 500 new notes and 200 questions per independent holdout, 99% exact-identifier recall, 90% vague and multi-hop recall, 95% overall answerable recall and 95% full unanswerable abstention. Require factually supporting, valid citations, zero fabricated claims or unsupported relationships, and no material resource regression. Keep [final results and failures](https://github.com/nrsandoval1231-oss/monolith-2.0/blob/886eded4901f8d2da33317289b5b864f3968f88b/docs/sprint-003g/performance.md) attached to the candidate. Promotion remains blocked.

Keep evaluation local to synthetic notes and disposable infrastructure. Real personal data, live model calls or activation, spending, deployment and reprocessing require separate owner authority. [STATE](STATE.md) separates merged behavior, draft evidence and unavailable local material.
