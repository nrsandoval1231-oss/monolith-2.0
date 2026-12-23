# Offline recall benchmark

The runner ingests synthetic notes through CaptureRepository and
ProcessingRepository and queries RecallRepository at five results. It reads
two public-input JSONL files for the evaluation custodian. Notes use
`{id,title,body,capturedAt?}` and questions use `{id,question,context?}`.
Use ISO 8601 capture times when a question depends on chronology. The
scoring key and judging protocol stay with the independent evaluator.
Verify the committed manifest before and after executing a sealed attempt.

Use a clean Git worktree for each tested revision and run `npm ci` there.
Use a fresh disposable loopback database ending in `_test` per run.
Prepare an offline Python environment with `onnxruntime==1.23.2`,
`tokenizers==0.22.2` and `numpy==2.5.5`. Download only the following
pinned MiniLM assets before evaluating any corpus. Use the paths
`model.onnx` and `tokenizer.json` in a local model directory. The runner
checks the expected SHA-256 digests before inference.

- Quantized model, from the public model repository at revision `1110a243fdf4706b3f48f1d95db1a4f5529b4d41`. [ONNX model](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41/onnx/model_quint8_avx2.onnx)
- Tokenizer from the same revision. [Tokenizer](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/1110a243fdf4706b3f48f1d95db1a4f5529b4d41/tokenizer.json)

Run from the checkout containing the harness. The evaluator assigns
`ATTEMPT`, `RUNTIME`, `MODEL_DIR`, `PYTHON` and `RESULT` locally.

```sh
TEST_DATABASE_URL=postgresql://alpha:alpha@127.0.0.1:55432/blind_test \
  node --import tsx tests/recall-benchmark/run.mjs \
    --runtime "$RUNTIME" \
    --notes "$ATTEMPT/corpus.jsonl" \
    --questions "$ATTEMPT/questions.jsonl" \
    --model "$MODEL_DIR" --python "$PYTHON" --output "$RESULT"
```

The output records the original answers, one-based citation references,
resolved note IDs, citation span checks, raw direct results and timing for
every question. The companion receipt records the tested Git revision,
input and runner hashes, completed jobs, indexed-note coverage, latency,
local embedding calls and resource counters. CPU and peak RSS cover the
Node process. PostgreSQL bytes are logical owner-row sizes of the listed
tables, excluding page/index overhead. Retrieval latency includes local
embedding; preparation time includes migration and ingestion. The fixture
makes no remote calls. Random persisted IDs and wall-clock recency can affect
ties, so compare paired runs and retain repeats.

The fixture extractor uses source content only. Synthetic corpus scores
characterize the combination of this extractor, the offline model and
the recall implementation. Exact original spans establish citation
validity. The evaluator independently grades factual support and abstention.

The pinned fixture remains the default. An optional `--extractor sprint004-rules`
selects the Sprint 004 deterministic comparison extractor; both modes use the
same production `ProcessingRepository`, candidate validation, embedding,
database persistence and `RecallRepository` paths. Each output receipt records
the extractor ID/version and hashes. `--trace` records stage events with
capture IDs mapped back to input note IDs, plus content-free ingestion coverage.
Trace fields are diagnostic and are not part of scorer inputs.

See [Sprint 004 extraction comparison](sprint-004-extraction.md) for scope,
local model research and the tiny public synthetic smoke comparison.

The earlier frozen diagnostics use their own deterministic embeddings and
source-set scoring. The corrected launcher also accepts a disposable
`TEST_DATABASE_URL` on Linux. Pass a new absolute output path to preserve
all previous results.

```sh
node --import tsx tests/synthetic-100.mjs
node --import tsx tests/evidence/memory-engine-2/corrected-baseline/run.mjs "$NEW_REPORT"
```
