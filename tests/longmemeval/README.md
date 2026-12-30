# LongMemEval-S

This benchmark runs the official cleaned LongMemEval-S corpus in a disposable PostgreSQL/pgvector database. The downloader pins the Hugging Face commit and verifies the byte count and SHA-256 before parsing. An existing copy must match the same file hash. Raw results and the dataset live outside the checkout or under its ignored `.tmp` directory.

Use the repository's development dependencies and a separate Docker Compose project. Start with an empty database dedicated to the benchmark.

```sh
npm ci
MONOLITH_DB_PORT=55436 docker compose -p monolith-longmemeval up -d --wait db
docker compose -p monolith-longmemeval exec -T db createdb -U monolith monolith_longmemeval_test
export LME_DATABASE_URL=postgresql://monolith:local-only-monolith@127.0.0.1:55436/monolith_longmemeval_test
npm run test:longmemeval -- --download --output .tmp/longmemeval/deterministic
```

The runner accepts a literal loopback PostgreSQL address, an explicit port and a database name of `monolith_longmemeval_test` or `monolith_longmemeval_<suffix>_test`. It refuses a database with unrelated owners and uses a database lock to exclude concurrent runs against the same database. It deletes only its dedicated benchmark owner and the associated fixtures. Supply `--dataset PATH` for an existing pinned copy. Use a fresh output directory for a fresh run. `--resume` continues an interrupted run against its original code and protocol. For faster diagnostics, `--limit 10` and `--configs B` select a smoke run.

## Local reader and judge

The following command runs the remaining answer-quality evaluation once both local servers are configured. It uses the production note answer adapter. Use an OpenAI-compatible, strictly local reader that supports JSON-schema responses and sufficient context for the serialized evidence, system instructions and 2,400-token completion. The judge must support the compatible chat API and return token usage. Supply the served model names and SHA-256 revisions of the actual model artifacts in `LME_READER_MODEL`, `LME_READER_REVISION`, `LME_JUDGE_MODEL` and `LME_JUDGE_REVISION`. Revision values take the form `sha256:<64 hex digits>`. Use separate fixed reader and judge models where available. Set the literal-loopback `LME_READER_URL` and `LME_JUDGE_URL` to the API bases, including `/v1`. The runner records these identities. It cannot independently inspect the model artifacts loaded inside another process.

```sh
npm run test:longmemeval -- --download --mode inference --configs A,B,C,D --output .tmp/longmemeval/local-inference
```

Credentials, redirect-following and Node environment proxy mode are unavailable to the model clients. Run only against local servers you control. An inference run keeps predictions if a judge request fails and leaves those judgments pending. Use a fresh output directory to rerun a completed receipt with failed inference or judgment.

## Conditions

| Configuration        | Path                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Historical retrieval | `NoteSearch.search`, embeddings disabled, ten results, 500-code-point display snippets. The original note segmentation and ChatGPT reader are unknown. |
| A                    | Existing note-answer pipeline through Monolith's authenticated `POST /api/recall`.                                                                     |
| B                    | A with bounded evidence delivery enabled.                                                                                                              |
| C                    | B with the evidence-reading instructions enabled.                                                                                                      |
| D                    | C with the existing multi-hop search expansion feeding the same verified writer.                                                                       |

All five conditions use the same capture materialization. Each question gets its own history and no other history. The runner saves sessions in the application's imported-chat layout, prefixes user and assistant messages with their speaker, and gives each note the session timestamp interpreted in UTC. Notes that exceed the 10,000 UTF-16-unit application input cap are split at message boundaries where possible. Oversized individual messages are split at Unicode code-point boundaries and retained as multiple notes. No annotated turn in this pinned corpus requires an individual message split. Capture IDs are deterministic and depend on ordinal positions only. The only query text supplied to the application is the original question. The benchmark question date is not injected into search keywords. Source session IDs, annotations and reference answers are used only by scoring. The runner rotates configuration order to distribute database warm-up effects.

Deterministic mode has no inference, embeddings, generated query expansions or model-selected gathering. A fixture closes the writer handoff with a copied passage when possible so retrieval does not incur an artificial retry on every case. The fixture output is never an answer-accuracy prediction. D still runs deterministic subquestion retrieval in this mode. Its model-driven bridge expansion is measured in the local inference run. The local inference run keeps embeddings off for all four configurations and holds reader, judge, generation limits and grading protocol fixed. It uses the question-type grading rules from LongMemEval with explicit binary verdict validation and grades factual support against each claim's cited passages separately.

## Outputs and scoring

- `receipt.json` identifies the dataset, commit, source and harness content hashes, model and prompt identities, limits, PostgreSQL and pgvector versions, and machine.
- `results.jsonl` preserves one record per question and condition with candidate and citation diagnostics. In inference mode it additionally preserves the application's prediction, judge results and measured usage. Writer attempts retain source offsets and a hash of the exact serialized input. They do not retain the input text.
- `summary.json` reports per-configuration and per-type numerators and denominators, byte and latency percentiles, resource measurements, missing grades and source-integrity counts. It contains no dataset text or predictions.

Metrics use 470 answerable cases and 30 abstentions for the full benchmark. A conversation is represented when the input contains source material from the session. A message is represented when a serialized passage overlaps that message. A message is intact only when the recorded source offsets cover it and the **same writer item** contains its exact text. Complete evidence requires all annotated messages. Every writer attempt is checked independently. First and final inputs are reported separately so coverage cannot borrow evidence from another attempt. A final response requires a validated writer result. Failed writer attempts remain visible in diagnostics, and fallback answers receive a separate grade breakdown. The original display snippets are verified independently of the writer.

The harness tracks required messages absent from candidate retrieval, retrieved messages not fully delivered, and incorrect answers given intact evidence. Declared omissions and shortening are compared with the source offsets and actual serialization. A missing reader or judge leaves quality criteria `PENDING`. A small smoke run has no acceptance verdict. Local inference resource use excludes model-server CPU and memory. The receipt measures harness process CPU/RSS, database size, request latency, serialized bytes and actual model/judge token counts when those calls run.

## Parallel deterministic runs

Use `--shard 1/4` through `--shard 4/4` with the same corpus, options and executable checkout. Give each process its own dedicated benchmark database and output directory. Each process checks a disjoint subset chosen by the original question ordinal, so capture IDs and query text remain identical to a serial run. Start as many processes as the machine can support. Each loads the 277 MB dataset into memory.

Merge the completed runs with one command. Merge verifies each result file's SHA-256 and checks that every question/configuration coordinate is present exactly once. It requires matching executable manifests, prompts, models and protocol. Sharded resource measurements describe concurrent execution and preserve each worker's database and machine measurements.

```sh
npm run test:longmemeval -- --merge .tmp/longmemeval/shard-1 --merge .tmp/longmemeval/shard-2 --merge .tmp/longmemeval/shard-3 --merge .tmp/longmemeval/shard-4 --output .tmp/longmemeval/merged
```

## Source boundary regression check

`npm run test:longmemeval -- --source-boundary-check --output .tmp/longmemeval/boundary-check` runs B, C and D on every case with a materialized capture that starts or ends with whitespace. It adds the first four whitespace-free cases as controls for exact writer-input hash comparisons. Selection uses original captures and no question text, answer labels or annotations. The receipt identifies the selection rule, affected ordinals, capture count and controls. This scoped run cannot be merged or reported as a complete benchmark matrix.
