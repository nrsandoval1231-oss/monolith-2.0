# Phase II application comparisons

**HOLD.** The in-process variant E route uses the application, a disposable PostgreSQL database, fixture dependencies and a substituted writer. The reader sees only the question and delivered lines. All cases here are synthetic, exposed development material. No independent semantic score exists. Production defaults stay unchanged.

## Reproduce

Use Node 24 with npm ci, Python 3.12 and the separate learning CLI on the Python import path. Follow the [database restrictions](../README.md) for a fresh, disposable mnemosyne_app_test database. Use no private notebooks. Run from the repository root. Set OUT to a new absolute directory outside the checkout. The study uses a single loopback llama.cpp server for the experimental reader on port 18764 with Qwen3-4B-Instruct-2507 Q5_K_M, 4096 context, one slot, GPU offload and two CPU threads. Verify the local model file before passing its SHA-256 as MODEL. The server does not attest its weights. Never attach a remote provider. The deterministic readers do not need inference.

~~~sh
python -m unittest discover -s tests/mnemosyne
python -m unittest discover -s tests/mnemosyne/phase2
node node_modules/vitest/vitest.mjs run tests/mnemosyne
mkdir -p "$OUT"
python tests/mnemosyne/bank.py --seed 6217 --count 102 > "$OUT/bank.json"
python tests/mnemosyne/transfer.py --seed 4428 --count 51 > "$OUT/transfer.json"
P=tests/mnemosyne/phase2
MODEL=66713ce35a58a82fe87642d4ec13425bf9b9a46800fff5c49a665ef5701439dc
python "$P/sweep.py" "$OUT/bank.json" "$OUT/audit" "$MODEL" retain-arithmetic stock-grounded stock-local retain-grounded
python "$P/campaign.py" "$OUT/bank.json" "$OUT/audit" "$OUT/audit-study"
python "$P/sweep.py" "$OUT/transfer.json" "$OUT/audit-transfer" "$MODEL" retain-arithmetic stock-grounded stock-local retain-grounded
python "$P/campaign.py" "$OUT/transfer.json" "$OUT/audit-transfer" "$OUT/audit-transfer-study" --transfer "$OUT/audit-study/summary.json"
~~~

Resume by repeating the commands with the same inputs and directories. Completed arms are hash checked. Partial outputs are preserved and the interrupted arm starts over. A changed bank, model or source requires a new run directory. Archive the entire output directory including the exposure record. Repeated measurements during tuning score the same cache. GPU results and elapsed times can vary. Keep transfer out of the search. Never use this harness for protected evidence.

## Decisions

The original nine-arm comparison at 139fb78 used retain-grounded, stock-grounded, stock-symbolic, stock-statistical, stock-neural, stock-local, stock-hybrid, retain-local and retain-hybrid. The lightweight neural ranker uses generated relevance labels separate from both banks. The minimal-path study at b79c8ec used retain-minimal, stock-minimal and stock-local. The final four-arm comparison above used 7d82d4f. Use the campaign adapter from b79c8ec or later for cached scoring. All stock arms use the existing display filter. Retain arms preload a test-only hook requiring the strict judge and eligible lines on already cited items. The arithmetic arm limits this change to calculated answers.

A strict pass requires intact delivery, valid generation and either a correct unknown or the normalized reference answer with validated citations covering each entire required turn and no unrelated turn. An exact key match cannot detect every unsupported claim. A paraphrase can miss. Invalid replies and excess abstentions stay in the denominator. The final run also exports source offsets and quoted spans.

| Final arm | Development | Exposed transfer |
|---|---:|---:|
| Local writer | 25/102 | 15/51 |
| Computation and graph | 39/102 | 16/51 |
| Keep all eligible proposed premises | 85/102 | 11/51 |
| Keep calculation premises | 61/102 | 21/51 |

Calculation retention gained 36 with zero losses on development. On transfer it gained seven and lost one. This fails the paired regression gate. Broad retention added unrelated evidence. The shortest-path alternative missed important conditions and had one invalid development response. Next test independently justified premise selection on newly authored development conversations. Do not treat reused banks as holdouts.

## Phase III · exposed speaker comparisons

The test harness adds temporal graphs, composition, verification, compact and statistical routing, and offline generation replay. The first-stage router uses separate synthetic training examples. Keep the loopback and disposable database restrictions above. On the exposed film set the 4B router scored 22/51 against 21/51 for calculation retention. The 23/51 eligibility alternative raised invalid outputs. New dialogues exposed false abstentions. No change qualified for promotion.

From the repository root, use a fresh OUT directory and the verified 4B MODEL from above. The first two commands create exposed development banks. The source audit reads synthetic input from stdin and does not rewrite application input.

~~~sh
python tests/mnemosyne/challenge.py --seed 43357 --count 51 > "$OUT/dialogue.json"
python tests/mnemosyne/role_pairs.py --seed 73129 --count 24 > "$OUT/pairs.json"
node --import tsx tests/mnemosyne/phase2/role-audit.ts < "$OUT/pairs.json"
python tests/mnemosyne/phase2/sweep.py "$OUT/pairs.json" "$OUT/paired" "$MODEL" retain-arithmetic retain-router retain-eligible
node --import tsx tests/mnemosyne/phase2/control-report.ts
~~~

The last command deliberately returns 1 when any control fails. The rejected source-only rule missed an instruction and rejected three benign examples among 21 controls. The stock source filter flagged all overlapping sentences for 44/48 assistant turns and 0/48 user turns. The matched route study at e4eee9e kept content fixed and switched required roles. For each of three readers all 48 inputs delivered intact evidence, yet complete required citations occurred on 19/24 user cases and 0/24 assistant cases. Strict passes were 5/24 and 0/24. Other role-dependent stages could contribute. Keep this separate from the source diagnostic and from any independent acceptance claim.

Linux npm run verify passed 928 tests and the build at efd8069. The two Python discovery commands passed 51 and 74 tests. The isolated development verdict is HOLD.
