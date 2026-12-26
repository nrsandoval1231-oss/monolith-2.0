# Local models

Note answers can run entirely on this computer: llama.cpp for chat, a small MiniLM server for embeddings.
Both listen on loopback only. The assets already live in `%LOCALAPPDATA%\MonolithSprint004Models`
(`llama-b13665`, `Qwen3-8B-Q4_K_M.gguf`, `minilm`, `venv`).

Run each server in its own PowerShell window from the repository root.

```powershell
# Chat model, port 55914
$m = "$env:LOCALAPPDATA\MonolithSprint004Models"
& "$m\llama-b13665\llama-server.exe" -m "$m\Qwen3-8B-Q4_K_M.gguf" --host 127.0.0.1 --port 55914 -ngl 99 -c 12288 -np 2 --jinja -fa on
```

```powershell
# Embeddings, port 55915
$m = "$env:LOCALAPPDATA\MonolithSprint004Models"
& "$m\venv\Scripts\python.exe" infra\local-models\embedding-server.py --model-dir "$m\minilm" --port 55915
```

Check them with `Invoke-RestMethod http://127.0.0.1:55914/health` and `.../55915/health`.

Add to `.env` (no API key is needed for a local server):

```dotenv
MEMORY_MODE=remote
MODEL_LOCAL=true
RECALL_NOTE_ANSWERS=true
MODEL_BASE_URL=http://127.0.0.1:55914/v1
EMBEDDING_BASE_URL=http://127.0.0.1:55915/v1
EXTRACTION_MODEL=qwen3-8b-q4
EMBEDDING_MODEL=minilm-l6-v2
EMBEDDING_DIMENSIONS=384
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

Then `npm run db:migrate` and `npm run dev:intelligence`. The worker indexes notes before it extracts memories.

Zero prices cannot be combined with `MODEL_TOTAL_COST_MICROUSD` or `MODEL_MONTHLY_COST_MICROUSD`; the daily token
limit still applies. The private alpha runtime (`infra/personal`) requires the monthly cap, so it cannot use zero
prices.
