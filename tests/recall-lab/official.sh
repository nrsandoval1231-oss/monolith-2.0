#!/usr/bin/env bash
set -eu
lab=tests/recall-lab
mode=$1
shift
root=${TRAINING:-.tmp/training}
export LAB_MODELS="$root/models.json"
mapfile -t names < <(node -p 'require("./tests/recall-lab/freeze.json").strategies.join("\n")')
case "$mode" in
  sealed) node --import tsx "$lab/training/evaluate.ts" "$root" sealed "${names[@]}";;
  final|precompute) node --import tsx "$lab/run.ts" "$mode" "$1" "$2" "${names[@]}";;
  confirm) node --import tsx "$lab/run.ts" confirm "$@";;
  *) exit 2;;
esac
