#!/usr/bin/env bash
# Run inside an isolated GPU pod with a clean checkout and local PostgreSQL.
set -euo pipefail
umask 077
: "${LLAMA_SERVER:?Set the absolute path to the CUDA llama-server binary}"
: "${LME_DEVELOPMENT_DATABASE_URL:?Set the dedicated loopback development database}"
[[ -z "$(git status --porcelain)" ]] || exit 1
[[ "$(node -p 'process.versions.node.split(".")[0]')" == 24 ]] || exit 1
nvidia-smi --query-gpu=name,memory.free,driver_version --format=csv
npm ci --no-audit --no-fund
root="$PWD/.tmp/lab002/pod"
mkdir -p "$root"
export LME_READER_MODEL=lab-reader LME_JUDGE_MODEL=lab-judge
export LME_READER_URL=http://127.0.0.1:8081/v1 LME_JUDGE_URL=http://127.0.0.1:8082/v1
export LME_JUDGE_SUPPORT_REASONING=true
export LME_READER_ARTIFACT="$root/Qwen2.5-7B-Instruct-Q4_K_M.gguf"
export LME_JUDGE_ARTIFACT="$root/Qwen_Qwen3-4B-Q5_K_M.gguf"
export LME_READER_REVISION=sha256:65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423
export LME_JUDGE_REVISION=sha256:3e6002bee4457c8061c04bfb742c3b23aca976606dfe0e0963cbfd434a370eac
fetch() {
  local file="$1" url="$2" revision="$3"
  if [[ ! -f "$file" ]]; then
    curl -fLsS --retry 2 "$url" -o "$file.part"
    printf '%s  %s\n' "${revision#sha256:}" "$file.part" | sha256sum -c -
    mv "$file.part" "$file"
  fi
  printf '%s  %s\n' "${revision#sha256:}" "$file" | sha256sum -c -
}
fetch "$LME_READER_ARTIFACT" https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/8911e8a47f92bac19d6f5c64a2e2095bd2f7d031/Qwen2.5-7B-Instruct-Q4_K_M.gguf "$LME_READER_REVISION"
fetch "$LME_JUDGE_ARTIFACT" https://huggingface.co/bartowski/Qwen_Qwen3-4B-GGUF/resolve/cb76885dc66d50759b207c5a48c4e78dfa00c638/Qwen_Qwen3-4B-Q5_K_M.gguf "$LME_JUDGE_REVISION"
log=$(mktemp -d "$root/attempt-XXXXXXXX")
sha256sum "$LLAMA_SERVER" > "$log/runtime.sha256"
common=(--host 127.0.0.1 -np 1 -ngl 99 -fa on -ctk q8_0 -ctv q8_0 --no-context-shift --fit off --no-webui)
reader=("${common[@]}" --port 8081 --alias lab-reader -m "$LME_READER_ARTIFACT" -c 32768 --reasoning off)
judge=("${common[@]}" --port 8082 --alias lab-judge -m "$LME_JUDGE_ARTIFACT" -c 16384 --reasoning on --reasoning-budget 192 --reasoning-format deepseek)
printf '%q ' "${reader[@]}" > "$log/reader.args"
printf '%q ' "${judge[@]}" > "$log/judge.args"
"$LLAMA_SERVER" "${reader[@]}" > "$log/reader.log" 2>&1 &
reader_pid=$!
trap 'kill "$reader_pid" "${judge_pid:-}" 2>/dev/null || true' EXIT
"$LLAMA_SERVER" "${judge[@]}" > "$log/judge.log" 2>&1 &
judge_pid=$!
for port in 8081 8082; do
  until curl -fsS "http://127.0.0.1:$port/health" >/dev/null 2>&1; do
    kill -0 "$reader_pid" "$judge_pid"
    sleep 2
  done
done
nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv
node --import tsx tests/recall-lab-002/development/local.ts "$root/journeys"
