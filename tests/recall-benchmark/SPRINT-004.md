# Sprint 004 retrieval comparison

`sprint-004-retrieval.mjs` indexes a public
development corpus into a random owner partition on a fresh loopback database
whose name ends in `_test`. Its questions must carry independently assigned
`relevantNoteIds` (or `relevant_note_ids`). This makes relevance judgments
explicit; the script refuses to invent or infer labels from generated output.
It never reads blind/holdout files. Its `finally` path deletes the random user
and all owner-scoped rows.

The adapter is the Sprint 004 local adapter, launched as
`<adapter> <profile> <model-directory>` for embeddings. Each request is one
JSON array per stdin line and each response is one JSON array of vectors per
stdout line. Optional `--ranker-dir` launches `<adapter> reranker <directory>`;
requests are arrays of `{query,passage}` and responses are aligned finite
scores. Prefixes are applied before sending: E5 uses `query:` / `passage:`,
Nomic uses `search_query:` / `search_document:`, BGE uses its retrieval query
instruction, and MiniLM has no prefix.

Example (PowerShell):

```powershell
$env:TEST_DATABASE_URL = 'postgresql://monolith:local-only-monolith@127.0.0.1:5432/sprint004_test'
node --import tsx tests/recall-benchmark/sprint-004-retrieval.mjs `
  --runtime . --notes $PublicCorpus --questions $LabeledQuestions `
  --profile minilm --model-dir "$env:LOCALAPPDATA/MonolithSprint004Models/minilm" `
  --adapter "$env:LOCALAPPDATA/MonolithSprint004Models/sprint-004-model.py" `
  --python "$env:LOCALAPPDATA/MonolithSprint004Models/venv/Scripts/python.exe" `
  --ranker-dir "$env:LOCALAPPDATA/MonolithSprint004Models/reranker" `
  --output $Result
```

The emitted JSON includes corpus hashes, the tested revision, per-question
ranked note IDs, and hit rate, precision, recall, complete source set rate,
MRR and nDCG at 1/5/10/20/50. Lexical uses normalized OR terms and excludes
zero-match rows. RRF uses bounded top-depth candidate lists per channel, and a
passage receives votes only from channels that retrieved it. The
`rrf-multi-passage` arm sums up to three passage scores for a note. `filtered`
excludes passages shorter than 12 characters before each channel's depth cap.

Latency separates preprocessing, local query embedding, lexical SQL, dense
pgvector SQL, ranking and reranking. Each query phase reports its first query
and the subsequent warm query p50/p95. Cross-encoder latency includes local
inference. Total wall time and resource measurements also include process
startup, model setup and ingestion; use the phase values when comparing query
latency. Empty-gold questions are counted separately and abstention is not
evaluated by this ranking-only harness. Reranker results are absent unless
`--ranker-dir` is supplied. Resource measurements include Node CPU, peak RSS,
and logical bytes in owner-scoped capture, memory, embedding and job rows.

This harness is deterministic in rank tie breaking but wall-clock timings vary.
It records no provider calls or spend. It does not claim answer correctness,
citation validity, or production database performance.
