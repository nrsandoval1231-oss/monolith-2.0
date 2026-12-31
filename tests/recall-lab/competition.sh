#!/usr/bin/env bash
set -eu
dir=${1:-.tmp/training}
mkdir -p "$dir"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
lab=tests/recall-lab
python "$lab/training/generate.py" "$dir"
node --import tsx "$lab/training/evaluate.ts" "$dir" features
python "$lab/training/fit.py" "$dir"
python -B "$lab/training/networks.py" "$dir"
node --import tsx "$lab/training/evaluate.ts" "$dir" dev hybrid rarity density diverse combined dialogue owner exchange timeline reserve cover mmr gb mlp pointwise pairwise attention blend knapsack
