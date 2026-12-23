# Sprint 004 NLI evidence-verifier methodology

This is a local CPU-only experiment that checks whether exact source passages
entail individual answer claims. It is separate from Qwen answer generation.
It does not call a remote inference provider and does not send corpus text to
Hugging Face. Only public model assets are downloaded.

## Pinned assets and public inputs

Model: [cross-encoder/nli-deberta-v3-small at
`fa2804872c3b4bd748f38c0185cc85775361e735`](https://huggingface.co/cross-encoder/nli-deberta-v3-small/tree/fa2804872c3b4bd748f38c0185cc85775361e735),
Apache-2.0. It uses `onnx/model_quint8_avx2.onnx` with a fixed file SHA-256
`03c2221313dc0c3eac9cec1f746d1319d33f2c2901fcce1c0f08f4daac9b6dae`.
Tokenizer SHA-256 is `5124ef2ead1a10a717703bc436de7f353da76d6340e4587719b42b1693707964`;
config SHA-256 is `885d0dceae8fa5c136da9209121ec9eb11160488e840de3bc1f29353674e5712`.
The script checks all three hashes before inference.

Public input hashes recorded in the receipt:

- 8B validation synthesis: `7c899e5a9ae457ad03b692b35ea75605d076a3e1e3c9515e0aec02c5a932ac28`
- independent judgments: `f4938d2921a97b878f5e6013f4b37711d82e2d88cf87b2c3d2b64e397cd0cdbd`
- 4B preliminary dev output: `5007c69d1da256938ac35c48b9708f871ae70076c9cb1f630c11aa859f149ce3`
- 4B public development corpus: `ce2f61b5d478a416114d0f4cb03d03c1e07e014a3e20767f6dec966726578a77`

## Method

The benchmark uses the six independently labeled unsupported-answer rows as
fixed negative cases. It passes each exact cited quote as premise and one
manually isolated claim as hypothesis. For joined mode, the exact citations
are concatenated. For isolated mode, each citation is evaluated separately.
Five source-supported controls test explicit statements, negative phrasing,
and exact-sentence isolation. Six probes from the preliminary 4B output are
development-only and do not contribute to adjudicated performance.

The fixed thresholds `.5`, `.8`, and `.9` are entailment probabilities. They
were not tuned on the six judgments. The receipt reports both joined scores
and the maximum isolated score. Its optional isolated contradiction veto
requires at least one citation to meet the entailment threshold and every
citation to stay below the same contradiction threshold.

## Failure controls

- Use the independent judgment labels as ground truth; do not train or tune
  thresholds from model output.
- Keep exact quote validity separate from factual entailment.
- Treat absent records as unknown unless another source rule establishes the
  negative fact.
- Preserve temporal replacement provenance; do not let a high NLI score
  choose which date is current.
- Keep development-only 4B results out of the six-row adjudicated denominator.
- Do not use this classifier to rewrite user answers or silently block them.

## Reproduce

Use the existing local venv and run from the repository root:

```powershell
$python = Join-Path $env:LOCALAPPDATA 'MonolithSprint004Models\venv\Scripts\python.exe'
& $python tests/recall-benchmark/sprint-004-entailment-benchmark.py --download-model
& $python tests/recall-benchmark/sprint-004-entailment-benchmark.py --output tests/recall-benchmark/sprint-004-entailment-results.json
```

The [results report](sprint-004-entailment-report.md) summarizes the failures.
The [JSON receipt](sprint-004-entailment-results.json) stores inputs, model and
asset hashes, per-pair probabilities, threshold decisions, runtime and exact
source IDs.
