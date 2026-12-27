# Local models

Note answers can run entirely on this computer: llama.cpp for chat, a small ONNX server for embeddings (nomic-embed-text,
mean pooling, 768 dimensions, inputs truncated at 256 tokens).
Both listen on loopback only. The assets already live in `%LOCALAPPDATA%\MonolithSprint004Models`
(`llama-b13665`, `Qwen3-8B-Q4_K_M.gguf`, `nomic`, `venv`).

Run each server in its own PowerShell window from the repository root.

```powershell
# Chat model, port 55914
$m = "$env:LOCALAPPDATA\MonolithSprint004Models"
& "$m\llama-b13665\llama-server.exe" -m "$m\Qwen3-8B-Q4_K_M.gguf" --host 127.0.0.1 --port 55914 -ngl 99 -c 16384 -np 2 -ctk q8_0 -ctv q8_0 --jinja -fa on
```

```powershell
# Embeddings, port 55915
$m = "$env:LOCALAPPDATA\MonolithSprint004Models"
& "$m\venv\Scripts\python.exe" infra\local-models\embedding-server.py --model-dir "$m\nomic" --port 55915
```

Two slots suit an 8 GB card. A third one spills into shared memory, and on an RTX 5060 that more than halved the
speed of every answer (median 36 s against 14 s on the same six questions).

Check them with `Invoke-RestMethod http://127.0.0.1:55914/health` and `.../55915/health`.

Add to `.env` (no API key is needed for a local server):

```dotenv
MEMORY_MODE=remote
MODEL_LOCAL=true
RECALL_NOTE_ANSWERS=true
MODEL_BASE_URL=http://127.0.0.1:55914/v1
EMBEDDING_BASE_URL=http://127.0.0.1:55915/v1
EXTRACTION_MODEL=qwen3-8b-q4
EMBEDDING_MODEL=nomic-embed-text-v1.5
EMBEDDING_DIMENSIONS=768
EMBEDDING_QUERY_PREFIX="search_query: "
EMBEDDING_DOCUMENT_PREFIX="search_document: "
MODEL_REASONING_EFFORT=omit
MODEL_TIMEOUT_MS=120000
MODEL_MAX_OUTPUT_TOKENS=4096
MODEL_DAILY_TOKENS=10000000
MODEL_DAILY_COST_MICROUSD=1
MODEL_INPUT_MICROUSD_PER_MILLION=0
MODEL_CACHE_WRITE_MICROUSD_PER_MILLION=0
MODEL_OUTPUT_MICROUSD_PER_MILLION=0
MODEL_EMBEDDING_MICROUSD_PER_MILLION=0
```

Each chat slot needs 8192 tokens (`-c` divided by `-np`): a written answer uses up to about 14,000
characters of notes plus `ANSWER_MAX_OUTPUT_TOKENS` (default 2400, reasoning included). A short planning call
and a short note-sorting call precede it, and a short check of each claim follows it (about a second a
claim, asked together; a claim it cannot check is not shown; see its limits under "Note answers" in
`docs/ARCHITECTURE.md`); an empty or incomplete answer may be followed by a second look through further
notes, within the same limit; typical answers take 10 to 20 seconds and `ANSWER_TIMEOUT_MS` defaults to 75000 for a local model. A question ends within 85 seconds: when a reasoning answer will not fit, one without reasoning is written instead.

The prefixes are part of the stored embedding identity, so changing them or the model re-indexes notes.

Then `npm run db:migrate` and `npm run dev:intelligence`. The worker indexes notes before it extracts memories.

Zero prices cannot be combined with `MODEL_TOTAL_COST_MICROUSD` or `MODEL_MONTHLY_COST_MICROUSD`; the daily token
limit still applies. The private alpha runtime (`infra/personal`) requires the monthly cap, so it cannot use zero
prices.
