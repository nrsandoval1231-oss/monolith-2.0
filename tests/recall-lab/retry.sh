#!/usr/bin/env bash
# Run in the exact control checkout. Keep the original artifacts intact.
set -eu
[[ $LME_DATABASE_URL == */monolith_longmemeval_test ]]
src=$(realpath "$1")
dest=$(realpath -m "$2")
[[ "$src" != "$dest" ]]
mkdir -p "$dest"
for i in 1 2 3 4; do
  dir="$dest/$i"
  [[ -f "$dir/summary.json" ]] && continue
  mkdir -p "$dir"
  if [[ ! -f "$dir/receipt.json" ]]; then
    node --input-type=module - "$src/$i" "$dir" <<'JS'
import {readFileSync,writeFileSync,copyFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const [, ,src,dest]=process.argv;
const raw=readFileSync(src+"/results.jsonl","utf8");
assert.equal(createHash("sha256").update(raw).digest("hex"),JSON.parse(readFileSync(src+"/summary.json")).rawResultsSha256);
const rows=raw.trimEnd().split("\n");
const complete=rows.filter(line=>JSON.parse(line).writes.length);
console.log(src,rows.length-complete.length,"missing writer traces");
writeFileSync(dest+"/results.jsonl",complete.join("\n")+"\n",{mode:0o600});
copyFileSync(src+"/receipt.json",dest+"/receipt.json");
JS
  fi
  LME_DATABASE_URL="${LME_DATABASE_URL%_test}_${i}_test" npm run test:longmemeval -- --dataset "$DATASET" --configs A,B --shard "$i/4" --output "$dir" --resume > "$dest/$i.log" 2>&1
done
[[ -f "$dest/all/summary.json" ]] || npm run test:longmemeval -- --merge "$dest/1" --merge "$dest/2" --merge "$dest/3" --merge "$dest/4" --output "$dest/all"
