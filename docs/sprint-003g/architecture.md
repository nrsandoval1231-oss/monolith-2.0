# Sprint 003G architectural decisions

## Retrieve exact references before the candidate cutoff

Use literal identifier tokens in eligible processed passages and current
owner text alongside the PostgreSQL lexical, entity and embedding channels.
Normalize Unicode and case and preserve internal separators. The exact lane
uses the existing scoped read and introduces no index or migration. Selected
evidence must cover each requested identifier or identify the uncovered
reference. Direct excerpts still support search after failed processing.
Measure the scoped expression cost on synthetic data before deciding whether
an additional index is justified.

## Bind factual support to the source

Match a date and its topic within an assertion. Allow an adjacent
continuation only with a same-source subject anchor. Explicit calendar
replacements can identify the older and newer values. Use an earlier
source as corroboration only when it states the same anchored value.
Keep relative dates in the owner's words when a timezone and reference
date are unavailable.

Use a local clause to bind a role or the direction and polarity of a
relationship. A reviewed memory's entity metadata can suggest candidates.
A cited assertion supplies the support. Mark historical, third-party and
conflicting evidence as incomplete when it cannot establish a current
answer. Keep citations as original Unicode spans from eligible revisions.

## Limit relationship traversal

Look through at most two grounded hops and preserve all participating
citations. A directed dependency must be present in the source evidence
at each hop. The intermediate memory must be identical across both hops.
The existing projection and read snapshot provide review, deletion and
revision checks. Treat other linked trails as partial when the notes
leave a direct relationship unresolved. Avoid a new graph store.

## Promote candidates using independent evidence

Run frozen source diagnostics unchanged. Measure separate corpus-wide
source retrieval, answer support, abstention and latency with an
independently sealed corpus. The pinned local model is an offline
approximation of semantic similarity. Provider quality and billing need
their own authorized verification. [Benchmark protocol](../../tests/recall-benchmark/README.md)
