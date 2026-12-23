# Sprint 004 local NLI evidence verifier experiment

## Result

The experiment does **not** demonstrate a production-safe verifier. The pinned
NLI model blocked all six independently adjudicated unsupported assertions
when their exact cited passages were joined, but it accepted two of six when
each citation was checked independently. A conflict veto blocks those two, at
the cost of additional false blocks. More seriously, it strongly accepts a
stale June 6 date even when joined with the exact June 8 replacement note.
Thresholds `.5`, `.8`, and `.9` produce the same decisions because the model
scores are near zero or one; threshold selection does not fix the temporal
failure.

Keep this as an offline research experiment. It must not gate or rewrite user
answers without temporal and source-clause handling outside the NLI model.

## Model, runtime, and data boundary

Used the Apache-2.0 [cross-encoder/nli-deberta-v3-small model at pinned
revision](https://huggingface.co/cross-encoder/nli-deberta-v3-small/tree/fa2804872c3b4bd748f38c0185cc85775361e735)
with its [quantized AVX2 ONNX
file](https://huggingface.co/cross-encoder/nli-deberta-v3-small/blob/fa2804872c3b4bd748f38c0185cc85775361e735/onnx/model_quint8_avx2.onnx).
The model file SHA-256 is
`03c2221313dc0c3eac9cec1f746d1319d33f2c2901fcce1c0f08f4daac9b6dae`;
tokenizer and config hashes are in the result receipt.

The run reused `%LOCALAPPDATA%\MonolithSprint004Models\venv` with Python
3.12.14, ONNX Runtime 1.23.2, tokenizers 0.22.2, and NumPy 2.5.5. Inference
used `CPUExecutionProvider`, at most 512 tokens, two intra-op threads, and 40
premise/hypothesis pairs. Tokenization plus inference took 0.83 seconds after
the ONNX session was loaded. Only the pinned model, tokenizer, and config were
downloaded from Hugging Face. No corpus, claim, citation, or model inference
request was sent to a remote service.

The six independent `unsupportedReleasedClaim` judgments remain the ground
truth. They represent three distinct claim patterns repeated across six
released rows: “no hire occurred” (three arms), “no firing occurred” (two
arms), and “the sleeve was not installed / ladder inspection was completed”
(one arm). The labels were not used to tune thresholds. Five manually authored
source-supported controls and six explicitly unscored probes from the public
Qwen 4B development output test direct negative statements, multi-citation
context, and temporal replacement.

## Decisions at fixed thresholds

Pass means entailment probability reaches the threshold. `Joined` concatenates
all exact cited quotes. `Isolated` takes the maximum entailment probability
from any one exact quote, which is permissive. `Isolated + veto` also requires
that no isolated quote reaches the same contradiction threshold.

| Public case set | N | Joined pass | Isolated pass | Isolated + veto pass |
| --- | ---: | ---: | ---: | ---: |
| Independently adjudicated unsupported assertions | 6 | 0/6 | 2/6 | 0/6 |
| Source-supported controls | 5 | 4/5 | 4/5 | 4/5 |
| Qwen 4B development probes, unscored | 6 | 5/6 | 5/6 | 4/6 |

The counts are identical at `.5`, `.8`, and `.9`. Joined citations block all
six unsupported rows and retain four of five controls. Isolated scoring falsely
accepts both repeated “no firing occurred” cases: one cited note says the kiln
cannot fire until the sleeve is installed, which the NLI model overreads as
proof that firing did not happen. The conflict veto blocks that inference, but
it cannot solve the temporal failure below.

## Claim-level findings

- **Unsupported “no hire” assertion:** evidence says Vale Workshop is lending
  barriers and that lending does not make Vale the inspection contractor.
  Joined scores are entailment `0.000`, contradiction `0.998`, neutral
  `0.002`. It is correctly blocked as unsupported, but the high contradiction
  score is wrong: the evidence does not establish that a hire did or did not
  occur. The model confuses an open-world gap with contradiction.
- **Unsupported “no firing occurred” assertion:** joined scores are entailment
  `0.007`, contradiction `0.982`, neutral `0.011`, so the claim is blocked.
  One citation considered alone gives entailment `0.923` for the same
  unsupported claim. The other citation says this note does not state that a
  firing happened; the model calls that a contradiction to “has not fired yet,”
  though the independent adjudication correctly treats missing records as
  insufficient to establish non-occurrence.
- **Unsupported sleeve / ladder claim:** joined scores are entailment `0.000`,
  contradiction `0.964`, neutral `0.036`; each isolated quote has near-zero
  entailment. The claim is blocked. Its source says there is no record of
  installation and states a prerequisite, while the released assertion turns
  absence of a record into “not installed” and adds an unrelated completed
  ladder inspection.
- **Supported negative controls:** direct claims that Riley had not confirmed
  the appointment and that the room stayed at setpoint receive entailment
  `0.986` and `0.998`. These pass all three thresholds. The explicit source
  statement “the note does not say a firing has actually taken place” also
  passes at `0.998`.
- **Citation granularity:** the claim that Nessa installed the sleeve scores
  entailment `0.268` and contradiction `0.690` when checked against the full
  cited note, which also says no firing was stated. The exact first sentence
  alone scores entailment `0.994`. The verifier can reject a supported claim
  because unrelated context in the same exact quote changes its stance.
- **Stale temporal answer:** the public Qwen 4B answer says the reservoir
  inspection is scheduled for June 6, citing the tentative June 6 note. Against
  that isolated source, entailment is `0.997`. Joining the later exact note
  that confirms June 8 and replaces June 6 still leaves entailment `0.989` and
  contradiction `0.004`; the stale claim passes even at `.9`. The correct June
  8 claim also passes at `0.992`. NLI does not resolve which temporal assertion
  is current. If each citation is checked in isolation with a contradiction
  veto, the correct June 8 answer is rejected because the old June 6 note
  scores contradiction `0.945` against it.

These examples show that the independent model can flag some unsupported
assertions, but its labels are not reliable enough to decide support. It makes
both neutral-vs-contradiction errors and current-vs-historical errors, and
joining evidence does not fix temporal precedence.

## Reproduction and receipt

Run from this worktree with the existing venv. `--download-model` fetches only
the three public model assets at the fixed revision. Paths may be overridden;
the defaults point to the public Sprint 004 integration fixtures and the
preliminary Qwen 4B development file.

```powershell
$python = Join-Path $env:LOCALAPPDATA 'MonolithSprint004Models\venv\Scripts\python.exe'
& $python tests/recall-benchmark/sprint-004-entailment-benchmark.py --download-model
& $python tests/recall-benchmark/sprint-004-entailment-benchmark.py --output tests/recall-benchmark/sprint-004-entailment-results.json
```

The checked receipt is
[`sprint-004-entailment-results.json`](sprint-004-entailment-results.json),
SHA-256 `cea4e615af1f349630c8d99059b500a62cd980d920d9b3aa0d4afcbd0a86d351`.
It includes exact input hashes, model/tokenizer/config hashes, probabilities,
decisions, pair counts, and measured runtime. The code is
[`sprint-004-entailment-benchmark.py`](sprint-004-entailment-benchmark.py).
