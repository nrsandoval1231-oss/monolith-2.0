#!/usr/bin/env bash
set -eu
# Provide a base URL ending in monolith_longmemeval_test, with four numbered siblings.
[[ $LME_DATABASE_URL == */monolith_longmemeval_test ]]
root=${1:-.tmp/control}
mkdir -p "$root"
pids=()
for i in 1 2 3 4; do
  dir="$root/$i"
  [[ -f "$dir/summary.json" ]] && continue
  resume=()
  [[ -f "$dir/receipt.json" ]] && resume=(--resume)
  LME_DATABASE_URL="${LME_DATABASE_URL%_test}_${i}_test" npm run test:longmemeval -- --dataset "$DATASET" --configs A,B --shard "$i/4" --output "$dir" "${resume[@]}" > "$root/$i.log" 2>&1 &
  pids+=($!)
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
[[ $status == 0 ]]
[[ -f "$root/all/summary.json" ]] || npm run test:longmemeval -- --merge "$root/1" --merge "$root/2" --merge "$root/3" --merge "$root/4" --output "$root/all"
