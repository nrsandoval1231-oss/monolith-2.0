# Recall Lab 002

**HOLD.** [Results, failures and verification](RESULTS.md) document the measured limits. This draft builds on [#92](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/92) at 4b5d105. The target is at least 475 correct answers on **each** of two separate 500-question evaluations. The pinned LongMemEval-S benchmark is public and has previously been studied for retrieval. A fresh 500-question evaluation must stay with an independent controller. No public or blind answer or grade enters training or model selection.

## What changes

- The API reads `RECALL_EXPERIMENTAL_INTENT=true` only on the note-answer path. Pair it with `RECALL_EVIDENCE_DELIVERY=true` and `RECALL_INTELLIGENT_READING=true`, leave multi-hop off, use the default 48,000 UTF-8 byte budget and disable embeddings to reproduce E. No defaults change. Do not enable this on a personal installation.
- E disables model-generated imagined notes and gathering. The first pack of eligible imported chat turns prioritizes question terms by rarity, voice, the adjoining exchange, original rank and serialized character cost. Corrections, labeled spans, mixed sources, gaps in line indices, contextual requests and retained retry evidence use the existing packer. Original capture authorization, rejection filtering, revision checks, citation resolution and byte accounting stay in the application. A live writer can trigger retries and produce a different final input.
- A through D and historical retrieval remain the default suite. The [original lab](../recall-lab/RESULTS.md) stays frozen. Tests exercise the opt-in code against its independent selector, including Unicode costs. The development reader is experimental test code and cannot answer production requests.
- The [development loop](development/README.md) fits a small path ranker from scratch on 800 synthetic histories. Development scores select among extraction, structured reasoning, learned ranking and hybrid strategies, then compare targeted extensions with the retained reader. The training command and competition accept no benchmark data. Additional model-assisted comparisons require a real local reader and independent judge. A development winner does not receive a public or blind pass by implication.

## Reproduce the deterministic diagnostic

Use Node 24, `npm ci` and an empty, disposable PostgreSQL/pgvector database per the [existing harness](../longmemeval/README.md). Never point these tools at a personal instance. Set `LME_DATABASE_URL` to its literal loopback URL with explicit port and a name like `monolith_longmemeval_5_test`. Use a clean checkout. Generated files stay in the ignored tree. An existing copy of the pinned corpus can replace the download.

```sh
lab=tests/recall-lab-002
export DATASET=.tmp/lab002/corpus.json
node --import tsx "$lab/development/run.ts"
node --import tsx "$lab/development/compete.ts"
node --import tsx tests/longmemeval/run.ts --configs E --download --dataset "$DATASET" --output .tmp/lab002/delivery
node --import tsx "$lab/evaluation/check.ts" .tmp/lab002/delivery .tmp/lab002/history
# DIAGNOSTIC returns 2 by design. A rejected receipt returns 1.
node --import tsx "$lab/predict.ts" .tmp/lab002/delivery .tmp/lab002/predictions
```

Resume an interrupted delivery run by repeating its command with `--resume` on the same commit. Keep the original results. The offline checker recomputes coverage and the complete summary. It reconstructs every writer input and validates actual UTF-8 hashes against the traces. The predictor also requires the **ordered hash of all 500 first writer hashes** from Lab 001. It processes only the reconstructed question and original user sentences, with an opaque position and UTC day per sentence. It records how many delivered lines it used, rejects malformed offsets and maps every exact quote back to a code-point span in a capture. The ledger uses a closed world and cannot safely resolve namesakes or imply that omitted text contains no other facts.

Predictions are written before literal scoring. The diagnostic compares NFC-normalized, case-folded, whitespace-normalized strings on 470 answerable cases and counts explicit nulls separately on the 30 abstentions. This comparison cannot handle paraphrases, alternate units, preference rubrics or temporal tolerances. It cannot certify semantic correctness or support. Neither this diagnostic nor the deterministic harness fixture substitutes for the application answer and independent judgments.

## Offline desktop run

Use two separately controlled, free local models on the evaluation desktop. Do not proxy, tunnel to remote services or use production data. Use local, single-file artifacts and fixed server builds. Retain each server's startup command, model mapping, quantization, context, seed, backend, offload settings and server-side resource log privately. The reader must support strict JSON schema and return token usage. Allow context for the full 48,000-byte message, system instructions and 2,400 output tokens. Disable automatic context truncation. The judge must accept the existing chat grading requests and report usage. On an 8 GB GPU, start with partial reader offload and CPU judging if both models cannot fit. Measure on the actual desktop before choosing settings.

In a clean checkout with the same disposable database and pinned corpus, set `LME_READER_ARTIFACT`, `LME_READER_MODEL`, `LME_READER_URL` and their `LME_JUDGE_*` counterparts. URLs must be literal loopback bases including the server's API prefix, typically `/v1`. No credentials are needed. Optional `LME_READER_REVISION` and `LME_JUDGE_REVISION` values must match `sha256:<hex>`. The launcher computes both and saves a freeze before executing the runner.

```sh
node --import tsx tests/recall-lab-002/desktop.ts probe .tmp/lab002/desktop
node --import tsx tests/recall-lab-002/desktop.ts run .tmp/lab002/desktop
node --import tsx tests/recall-lab-002/evaluation/check.ts .tmp/lab002/desktop/public .tmp/lab002/history
```

Probe mode loads no benchmark. The full run repeats the compatibility checks before the first case and on every resume. Three synthetic reader calls exercise cited, missing and long-context answers. Four judge requests exercise both correctness and claim support on true and false controls. The preflight checks local files, model listings, usage settlement and zero cost. It cannot attest server-resident weights or prove that every possible prompt fits. Keep server logs for independent review. The launcher samples NVIDIA device-wide name, driver, total and used MiB and utilization every five seconds where available. These samples include unrelated workloads. Repeat `run` to resume a partial run. The same directory refuses a changed freeze or completed public run. Keep generated predictions, judgments and logs private.

The [evaluation controller](evaluation/README.md) binds the public result, model identities, application, prompt hashes, grader and settings. Only an independently verified aggregate may cross the blind boundary. The controller's protocol digest is the identifier for independent evaluation. The launcher's earlier freeze is an additional local record. A controller pass still requires separate repository verification, privacy and review evidence. Never tune on the sealed result. Replacing a failed candidate requires fresh independent validation.
### Desktop controller

Use a clean checkout with the two loopback servers already loaded, all model variables and the dedicated database set. Each directory belongs to one freeze. The controller runs the existing desktop probe, synthetic judge calibration, public runner and offline checker in that order. A nonzero calibration blocks the public stage. A completed public summary goes directly to the checker. The controller records an append-only event history, current state, host memory and CPU samples, throughput, an estimated time remaining and the audited public metrics. Its child launcher records GPU samples. It keeps a single process lock and archives stale locks after a process exit. On a nonzero exit with new complete rows it makes one resume attempt. A different freeze, incomplete JSON line, unavailable server or malformed receipt requires diagnosis. Keep earlier runs and logs.

```powershell
node --import tsx tests/recall-lab-002/controller.ts run .tmp/lab002/desktop-qthink
node --import tsx tests/recall-lab-002/controller.ts status .tmp/lab002/desktop-qthink
```

The controller is a foreground process. It does not install services or restart the model servers. Run the same command to resume a compatible checkpoint. Retain the exact checkout and Node version. A completed audit with status HOLD or PENDING_BLIND exits 2. The controller does not open independent evaluation data.
