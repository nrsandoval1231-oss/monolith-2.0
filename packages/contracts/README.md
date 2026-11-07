# Contracts

Validated strict text-submission schema, API response types, and initial artifact,
processing, memory and provenance contracts. Provenance uses Unicode code-point
half-open spans and a SHA-256 of the immutable source. No inferred memory is
created in this slice; a future processor must verify hashes/spans before writes.
