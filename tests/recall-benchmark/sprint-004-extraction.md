# Sprint 004 extraction comparison

## What the harness measures

`pinned` remains the default extractor and preserves its existing candidate
rules. `sprint004-rules` is a deterministic experimental comparison path. It
segments original text into punctuation and line-bound spans, counts offsets in
Unicode code points, and labels candidate kind, temporal state, attribution,
entities and an explicitly stated rationale. It keeps negation inside the
source quote. It emits no paraphrased evidence. Both modes send these candidates
through the same production `ProcessingRepository`, `validateCandidates`,
embedding, persistence, and `RecallRepository` paths. This compares candidate
generation while leaving downstream production normalization, validation,
segmentation and storage in place.

The rules mode is a baseline, not an AI model. It does not claim broad language
understanding. Its `confidence` is a fixed harness value, not a calibrated
probability. It may misclassify mixed clauses, implied reasons, tense, or a
reporting phrase that appears outside the candidate's sentence. In particular,
questions and temporary language may be excluded by the shared production
validator, so a candidate emitted by the rules mode is not necessarily a stored
memory.

## Local model research

The public [GLiNER model family card](https://huggingface.co/urchade/gliner_base/blob/main/README.md)
lists the English `gliner_small-v2.1` checkpoint as Apache-2.0 and 166 million
parameters. The public [ONNX export](https://huggingface.co/shsolo/gliner-small-v2.1-onnx/tree/main)
is also marked Apache-2.0 and lists 611 MB of model files. Its documented task
is zero-shot entity span detection. That can help propose names and entities,
but it does not by itself return Monolith's supported claim kind, negation,
temporality, attribution, rationale, or a complete evidence span. Those fields
would still need a separate classifier and the production validator.

No GLiNER weights or package were downloaded or run in this change. The size
and interface make an ONNX CPU probe plausible, but runtime speed, Windows
compatibility, span quality, and license provenance of every required asset
remain unverified. This is not an approved or integrated model choice.

The pinned MiniLM embedder did have a Windows Unicode input defect: Python's
default text stream encoding decoded the Node UTF-8 JSON lines as the active
Windows code page, producing invalid surrogate data for curly quotes. The
embedder now explicitly decodes stdin as UTF-8. This affects development
embedding only; it makes no change to application runtime model handling.

## Smoke comparison

Both extractors were run against a four-note, four-question public synthetic
probe created for this task, with the same pinned local MiniLM embedding assets
and PostgreSQL 17.12/pgvector 1.0.0. The probe covered a negated historical
decision, a preference with a stated reason, an uncertain temporary statement,
and a third-party report with curly quotation marks. No sealed or private
holdout was read. The rows were persisted through the production repositories.

At base `886eded4901f8d2da33317289b5b864f3968f88b`, both runs processed 4/4
notes, indexed 4/4 notes, and completed 4/4 jobs. The rules run produced 6
memories and 6 embeddings; pinned produced 4 of each. Each returned two
evidence passages, both exact source spans, with both cited. Both abstained on
the uncertain-status and quoted-report questions, so this tiny probe does not
show an answerable-recall improvement. The rules run labeled the negative 2025
decision historical and returned its shorter exact sentence; pinned returned
the full source sentence. This is descriptive smoke evidence only, not a
general quality result.

Wall time varied from 0.68 to 2.62 seconds over fresh runs, with no controlled
warmup or repeated paired protocol. The four-note run cannot support a
performance comparison. The actual per-run input and model hashes are in the
untracked receipts created outside the repository during verification.

The optional trace path was separately exercised against the trace-enabled
runtime `559c0f4f32cda0c8b5176200cf3a4ec800eb8c6d`. It wrote 52 events across
the four questions, including all 14 current stage names. Every event capture
ID mapped to a public input note ID; no database capture UUID was retained in
the JSONL. The receipt showed source, processed, memory and embedding counts
for all four notes. This is trace-path verification against that runtime, not
an additional quality comparison against base `886eded`.

The same traced runtime was exercised with the public 36-note / 20-question
PR #78 development JSONL. All 36 jobs completed. Every query retained all 36
notes through shortlist and validation; ranking retained 1–7 candidates (mean
3.4), so this run showed no ingestion or shortlist miss. Of 14 outputs marked
`missing_evidence`, 12 first reached zero at `support_filter`; one reached zero
at `evidence_selection` after two support-filter candidates; and one retained
two candidates through evidence selection but still reported missing evidence,
indicating a later partial-answer case. These stage counts locate where this
run lost candidates; they do not independently judge answer correctness.

Use the harness as follows from the benchmark worktree:

```sh
node --import tsx tests/recall-benchmark/run.mjs \
  --runtime "$RUNTIME" --notes "$NOTES" --questions "$QUESTIONS" \
  --model "$MODEL_DIR" --python "$PYTHON" --output "$RESULT" \
  --extractor sprint004-rules --trace
```

`--trace` adds per-question stage timings and maps event capture IDs to the
public input note IDs. The receipt includes only content-free per-note source,
processing, memory and embedding counts. Scorer answer and citation contracts
remain unchanged.
