# Recall Lab 002 results

**HOLD. No qualifying answer engine.** Application delivery reproduced Lab 001 exactly. Both deterministic answer readers failed by abstaining on too many answerable questions. Independent semantic grades are unavailable. No blind data was requested from the evaluator or opened. No model inference, paid API, private notebook, deployment or merge was used.

## Application delivery

The [run receipt](receipts/receipt.json) and [summary](receipts/summary.json) cover one serial pass through the authenticated application route at a224bd6 on the verified 277,383,467-byte corpus. There were 500 first attempts, 500 validated fixture handoffs, zero missing traces and zero fallbacks. No rows were replaced. The [offline replay audit](receipts/7e7c9db06ab2bb42cd4978abdbd5ff668aa6624067591779a7f6888ece9f46f8.experiment.json) reconstructed and checked all writer inputs. The [protocol](receipts/cb70d7d3d47db6d92742ed22cc667fead907459ae9337145caf4675b6ed5c216.candidate.json) binds the measured implementation. The ordered SHA-256 of first writer hashes was `fd65b85aab5c14aa289a8689e5dc6b1c87d73d3ee83a6f1b54b6d8c106ed89ed`, identical to [Lab 001 intent](../recall-lab/receipts/clean/audit.json). No paired delivery gains or losses against that champion. Relative to B's 341 intact and 422 complete conversations, the gains remain 120 and 44.

| Category | Cases | Intact | All conversations | Conversational outputs | Literal matches |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single session, user | 64 | 64 | 64 | 45 | 7 |
| Single session, assistant | 56 | 56 | 56 | 4 | 0 |
| Single session, preference | 30 | 29 | 30 | 3 | 0 |
| Multiple sessions | 121 | 115 | 119 | 57 | 0 |
| Temporal reasoning | 127 | 125 | 125 | 50 | 0 |
| Knowledge update | 72 | 72 | 72 | 56 | 10 |
| Answerable | 470 | 461 | 466 | 215 | 17 |
| Abstention | 30 | — | — | 14 | — |

First and final fixture inputs agree. One required message set was missing at ranking and eight additional sets were incomplete at delivery. Of 470 relevant conversation sets, 469 reached ranking and 466 the writer. All 512 direct passage spans were exact. Zero invalid claim references, undeclared omissions or silent clips. The app flagged one single-session preference claim. Replaying the synthetic copy fixture found one unverified value in a verbatim sentence with one cited line and no contradiction warnings. Exact quotation alone cannot establish support. Claim review remains outstanding for any real reader.

Application latency p50/p95 was 1,842/5,033 ms, with a maximum of 8,032 ms. First input p50/p95 was 43,125/43,167 bytes and maximum 43,180 of 43,200 bytes. Total measured execution was 1,561.7 seconds, including fixture ingestion. Summed per-case harness CPU was 915.3 seconds. Process peak RSS was 1,761,156 KiB. These figures exclude server memory. Development checks and some browser tests overlapped delivery, so timings describe this workspace under load. Repository verification ran separately.

## Answer experiments

1. The [scheduling and expense competition](development/README.md) showed strong template dependence. The [frozen structured diagnostic](receipts/diagnostic.json) at fe045f5 returned null on all 500 questions. At most 30 could receive credit. The fixture copied claim is never counted as an answer.
2. After observing this public aggregate failure, we changed the underlying architecture to conversational sentence retrieval and extraction. The [new generator](development/conversation.ts) creates 700 training histories and 350 separate development histories with different subjects, places and wording. Each has seven lines, including similar topics, role swaps and speculative distractors. The fitted logistic model uses training proposals only. [Two runs](development/conversation.json) reproduced SHA-256 `2afe678cef155436ca5115f60525bdb78538d3914b915bd1fdfd53c6e8702f92`. Plain lexical ranking grounded 25/350. Speaker and uncertainty filtering reached 250 with 225 gains and no losses. Logistic scoring tied at 250, trading 50 gains for 50 losses. Typed extraction added name and location checks, achieving 350 with 100 gains and no losses over the retained filtered reader. These are narrow, repeated development patterns. The score is exploratory.
3. The [conversational diagnostic](receipts/conversation.json) at aa90faa used the same writer inputs. It returned 229 answers with 229 exact source spans and 271 nulls. Of 470 answerable questions, 255 received nulls. Of 30 abstention cases, 16 received nulls and 14 received answers. Even giving full credit to every non-null answer on answerable cases and every null on abstention cases yields a ceiling of **231/500**. Literal matches improved by 17, while 14 formerly correct abstention decisions regressed. This does not measure semantic correctness. Reader-only median/p95 times were 4.33/10.07 ms for the ledger and 5.19/13.60 ms for the conversational reader. The latter uses no trained weights. It cannot jointly reason across multiple selected sentences. Neither diagnostic passes through final application answer validation, and neither qualifies for promotion.

The public corpus was previously studied and these results cannot demonstrate generalization. No public question, answer, failure example or grade was used in training. No additional search against the public labels is appropriate. The desktop and independent evaluation remain necessary. The local synthetic compatibility checks exercised the real adapters and database with a mocked transport only. No evidence establishes model compatibility, actual desktop GPU throughput, independent semantic correctness or a second 475/500.

## Verification and recovery

Executable head `0d290d218a027e5be5006b59b7aa93ae98fd7480` added only explicit typing after the conversational diagnostic, plus its receipt. A clean isolated `npm run verify` passed type checking, **899 tests across 87 files** including the restore drill, and the production web build. Vitest ran for 361.94 seconds. Vite warned about the existing 975 kB ExploreScene chunk. No test or product deadlines changed. Earlier attempts included four test timeouts, a TypeScript inference error corrected at this head, and single timeouts on the matrix and dense graph in separate runs.

The successful isolated test used Node 24.22.3, PostgreSQL 17.12, pgvector 0.8.0 and a new disposable test database on tmpfs. Use an isolated SCRAM cluster and a Unix socket for the suite. The temporary cluster used 512 MB shared buffers, JIT off, minimal WAL, zero WAL senders and no synchronous commit, fsync or full page writes. These settings are exclusively for disposable test fixtures. Database planner settings were `join_collapse_limit=1`, `from_collapse_limit=1`, `random_page_cost=1`, `max_parallel_workers_per_gather=0`. Run no concurrent workloads. The separate `npm run verify:fast -- --base 4b5d105 --db` used literal loopback TCP without URL options and passed 36 checks.

The two affected Playwright suites passed 36 desktop/mobile cases and one production CSP case with WebGL. Initial browser startup needed an empty ignored .env file. The CSP check timed out twice at 30 seconds, then passed in 19.6 seconds unchanged. Browser screenshots generated by the tests stayed local. No application source changed after the delivery run.

The [runbook](README.md) explains recovery. To regenerate the additional comparison, run these commands at the repository root after delivery.

```sh
export DATASET=.tmp/lab002/corpus.json
node --import tsx tests/recall-lab-002/development/conversation.ts
node --import tsx tests/recall-lab-002/predict.ts .tmp/lab002/delivery .tmp/lab002/conversation --conversation
```

The private workspace archive `.tmp/recall-lab-002.tar.gz` has SHA-256 `ad16ad64d5d0791dfe97c259514e94e6f86d0721672e035e561fbc51c1ad501a`. Extract under an empty `.tmp/lab002` for the application traces, deterministic predictions and literal checks, development checkpoints, verification logs and warning replay. Obtain the separately pinned dataset through the harness. The archive contains no model judgments or blind inputs. No raw questions, quoted predictions or model weights from external servers are committed.
## Desktop recovery

The isolated Windows checkout recovered draft #93 at 2d4a134, with parent 4b5d105. Node 24.21.0 and PostgreSQL 17.12 with pgvector 1.0.0 in WSL handled the pinned dataset. Its 277,383,467 bytes matched the manifest. The 500-case E replay took 225.85 seconds. Both input stages reproduced 461/470 intact messages and 466/470 complete conversations. The ordered writer hash matched Lab 001. All 512 direct spans were exact. The checker recorded zero invalid citations, unreported omissions or silent clips. Its diagnostic experiment digest is `4ba096946ed7b5cb82c7b15b26130d5e996d076a26247756d0f37d8c2ced572e`.

The RTX 5060 ran llama.cpp b13866, build 7d9b57b78, with driver 610.88 and CUDA compute capability 12.0. The server executable SHA-256 is `8fc64bc99b5ece9bdb05a28fffffe30050c02b2196434eee2e47929bcab43fbd`. Two repetitions of 512-token prefill and 64-token generation on six CPU threads produced these rates.

| Qwen2.5 7B offload | Prefill tokens/s | Generation tokens/s |
| --- | ---: | ---: |
| CPU | 103.93 | 9.86 |
| 14 layers | 1590.11 | 20.14 |
| Full | 3560.37 | 84.34 |

The first real preflight passed with the Qwen2.5 reader and Phi-4 Mini judge. The 47,278-byte control consumed 12,111 input tokens and 38 output tokens in 4.60 seconds. Device-wide utilization reached 99% and memory use reached 6,728 MiB. The two judge controls took 2.11 and 1.07 seconds. The subsequent calibration rejected Phi-4 Mini after two false negatives on supported arithmetic and a Markdown-wrapped JSON response on a unit conversion. Six completed controls and the failed attempt remain in the private desktop history. The initial freeze digest is `c834699c25620676408853ece3104dc5cd63a15af4584a6790ddf16e8948235c`.

The next judge is Qwen3 8B. It shares the reader's model family but has distinct weights and identity. The 32K CPU configuration left only 1.4 GiB available, so the next probe uses 8K for the judge and retains 32K for the reader. Both servers disable context shifting and automatic fitting. A context overflow must fail visibly. The calibration uses 20 independently keyed positive and 20 negative synthetic examples. Any malformed response or more than one error in either class on either grading task rejects the judge. This is a compatibility screen with limited statistical power. No public answer score or blind result is available.

| Artifact | Source revision | SHA-256 |
| --- | --- | --- |
| [Qwen2.5 7B Instruct Q4_K_M](https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF), Apache 2.0 | 8911e8a47f92bac19d6f5c64a2e2095bd2f7d031 | 65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423 |
| [Phi-4 Mini Instruct Q5_K_M](https://huggingface.co/bartowski/microsoft_Phi-4-mini-instruct-GGUF), MIT | 7ff82c2aaa4dde30121698a973765f39be5288c0 | 840ad85cff01e41701e2b2a3826016916f8e51242c8f25d62e59fa7eb93acbc5 |
| [Qwen3 8B Q4_K_M](https://huggingface.co/bartowski/Qwen_Qwen3-8B-GGUF), Apache 2.0 | 0b69f75b7472688e6808490aa2b85efdb81b5ce7 | 54fffa050078e984116639c83dfb64b5aa6d4cd474e018b076777c632bbccccd |

Run the launcher with the verified local artifact paths and revisions. Use separate directories for each freeze. The first pair used `desktop` and the second uses `desktop-q3` under `.tmp/lab002`. The local server commands below use the model filenames from the source repositories.

```powershell
& ../llama/llama-server.exe --host 127.0.0.1 --port 8081 --alias lab-reader -m ../Qwen2.5-7B-Instruct-Q4_K_M.gguf -c 32768 -np 1 -ngl 99 -t 5 -b 512 -ub 512 -fa on -ctk q8_0 -ctv q8_0 --no-context-shift --fit off --reasoning off --no-webui
& ../llama/llama-server.exe --host 127.0.0.1 --port 8082 --alias lab-judge -m ../Qwen_Qwen3-8B-Q4_K_M.gguf -c 8192 -np 1 -ngl 0 -t 5 -b 128 -ub 128 -fa on -ctk q8_0 -ctv q8_0 --no-context-shift --fit off --reasoning off --no-webui --device none
node --import tsx tests/recall-lab-002/desktop.ts probe .tmp/lab002/desktop-q3
node --import tsx tests/recall-lab-002/development/calibrate.ts .tmp/lab002/desktop-q3
```

The calibrator resumes completed controls by identity, grading protocol, control set and source digest. Keep the entire private history. Only a passing preflight and calibration authorize the full public run. The existing evaluation checker remains authoritative.
### Judge calibration

Both Qwen3 candidates passed the application preflight. The following 40 controls used the same reference rules and claim-support checks as the public runner. False positives and false negatives each have a denominator of 20. The 8B and 4B candidates both failed the support screen. No public evaluation was launched.

| Judge | Accuracy FP / FN | Support FP / FN | Invalid | Grading time |
| --- | ---: | ---: | ---: | ---: |
| Qwen3 8B Q4_K_M | 0 / 0 | 3 / 2 | 0 | 130.15 s |
| Qwen3 4B Instruct 2507 Q5_K_M | 0 / 0 | 2 / 2 | 0 | 82.34 s |

The [4B artifact](https://huggingface.co/bartowski/Qwen_Qwen3-4B-Instruct-2507-GGUF) uses Apache 2.0, revision `ae44f08e1392f39c0e474af10c3ff8355c8b6688`, SHA-256 `66713ce35a58a82fe87642d4ec13425bf9b9a46800fff5c49a665ef5701439dc`. It ran on CPU with 16K context. The 8B and 4B control keys are `4870ce5b127597ee19ebc4150347e6a68540cd4651b49b73672f7bbdc4a4e187` and `d86aaf18d14de33002c86b4edc4170df567cf47cf3b11c299bd03f9346963ef4`.

The next configuration enables the judge's native reasoning mode only for claim support. The original accuracy and support prompts, output validation, token ceilings and timeouts remain in force. The protocol records the opt-in and the offline checker requires the same setting. The 8B server uses a 384-token reasoning budget inside the existing 512-token response limit. Use a fresh directory and preserve rejected runs.

```powershell
& ../llama/llama-server.exe --host 127.0.0.1 --port 8082 --alias lab-judge -m ../Qwen_Qwen3-8B-Q4_K_M.gguf -c 8192 -np 1 -ngl 0 -t 5 -b 128 -ub 128 -fa on -ctk q8_0 -ctv q8_0 --no-context-shift --fit off --reasoning on --reasoning-budget 384 --reasoning-format deepseek --no-webui --device none
$env:LME_JUDGE_SUPPORT_REASONING='true'
node --import tsx tests/recall-lab-002/desktop.ts probe .tmp/lab002/desktop-support
node --import tsx tests/recall-lab-002/development/calibrate.ts .tmp/lab002/desktop-support
```
### Reasoning-mode compatibility

The 8B support-reasoning candidate passed preflight. The first seven calibration records include a false positive on a sum and a missing judgment. The server recorded cancellation after the 90-second deadline. I stopped this candidate after the rejection condition became irreversible and retained the partial calibration. Its freeze is `a27361fde50d69236c79d180dc8b99a65a29ff9da941badaaa68a49c9ae75fa7`.

The next candidate uses [Qwen3 4B Q5_K_M](https://huggingface.co/bartowski/Qwen_Qwen3-4B-GGUF), Apache 2.0, revision `cb76885dc66d50759b207c5a48c4e78dfa00c638`, SHA-256 `3e6002bee4457c8061c04bfb742c3b23aca976606dfe0e0963cbfd434a370eac`. This is the reasoning-capable base release. It passed preflight on the desktop at `e62f7c9`. The freeze is `3f54daa1abeb99a463017202ef4883f9d34fd5fc761a705a1b026cc65927313d`. The 40-control calibration passed the predeclared screen with one accuracy false positive on an incorrect date, zero accuracy false negatives, zero support errors and no invalid responses. The judge took 651.88 seconds in total. Its calibration key is `893490c6d590e30eb4f4c9707cfa23a21c423fe062593de563ae749df59eed61`. The 5% observed accuracy false-positive rate warrants explicit review of the date cases in any later qualification. The controller is running from a separate worktree against the frozen e62f7c9 checkout. Local runtime identity includes both command lines, executable hashes and model revisions. The inherited delivery and public accuracy status remain separate.

```powershell
& ../llama/llama-server.exe --host 127.0.0.1 --port 8082 --alias lab-judge -m ../Qwen_Qwen3-4B-Q5_K_M.gguf -c 16384 -np 1 -ngl 0 -t 5 -b 128 -ub 128 -fa on -ctk q8_0 -ctv q8_0 --no-context-shift --fit off --reasoning on --reasoning-budget 192 --reasoning-format deepseek --no-webui --device none
$env:LME_JUDGE_SUPPORT_REASONING='true'
node --import tsx tests/recall-lab-002/desktop.ts probe .tmp/lab002/desktop-qthink
node --import tsx tests/recall-lab-002/development/calibrate.ts .tmp/lab002/desktop-qthink
```

## RunPod transition

Desktop testing stopped at 55 complete rows in the original freeze. The private prefix SHA-256 is ff2901639826f98e12695ceb85581767251d62f934bcf00abe5295b049a62831. It contains 21 fallbacks and three missing judgments. The run is incomplete. Do not append cloud rows to that Windows freeze.

Use a fresh GPU pod with Node 24, a CUDA llama.cpp build, a dedicated loopback PostgreSQL database with pgvector and a clean checkout of the research branch. Set LLAMA_SERVER and LME_DEVELOPMENT_DATABASE_URL. Run bash tests/recall-lab-002/runpod.sh inside the pod. The script downloads the two pinned model files, verifies their hashes, starts private servers, runs both preflights and evaluates the synthetic pairs. It does not provision a pod or terminate billing. Retain the private results before terminating the pod. Before a new public run, independently calibrate the judge on the actual cloud runtime, verify the corpus on the pod and freeze a fresh experiment directory. Keep private desktop traces and independent evaluation material out of the pod.
