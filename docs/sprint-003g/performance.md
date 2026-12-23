# Sprint 003G verification report

The five original recall failures are resolved on the frozen 100-note
diagnostic. The final blind holdout failed release acceptance. PR #78
remains in draft.

## Baseline and frozen development diagnostics

The base is merged PR #77 at `813548470c1380e0f94cf2fb3bd869617e3493a9`.
Candidate 01 is `5c94445e2943c0ba33eef3f48862343f11c5a52a`.
Both used disposable PostgreSQL 17.12 with pgvector 1.0.0 locally.

| Unchanged source benchmark | Baseline | Candidate 01 | Final candidate |
| --- | ---: | ---: | ---: |
| 100-note exact source-set cases | 19/24 | 24/24 | 24/24 |
| 100-note required sources | 25/28 | 28/28 | 28/28 |
| 100-note exact citation spans | 27/27 | 28/28 | 28/28 |
| Corrected fixture exact source-set cases | 25/26 | 25/26 | 25/26 |
| Corrected fixture required sources | 31/34 | 31/34 | 31/34 |
| Corrected fixture exact citation spans | 31/31 | 31/31 | 31/31 |

The corrected fixture's standalone responsibility-overlap question has an
unresolved antecedent. The original expected three sources and all expected
question records are preserved. The dossiers describe each of the five
100-note failures and the source contract used in the fix. [Failure dossiers](forensics.md)

## Blind attempt 01

Candidate 01 missed the generalization gates. The evaluator used 500 notes
and 225 questions and retained both baseline runs, the candidate run,
individual judgments and the scoring inputs. The table gives 95% Wilson
intervals for the candidate proportions.

| Metric | Paired baseline | Candidate 01 | Candidate 95% interval | Target |
| --- | ---: | ---: | ---: | ---: |
| Exact identifier evidence and answer, each | 9/30 | 8/30 | 14.2–44.4% | 99% |
| Vague and indirect answer accuracy | 9/55 | 9/55 | 8.9–28.3% | 90% |
| Multi-hop answer accuracy | 5/55 | 5/55 | 4.0–19.6% | 90% |
| Ordinary answer accuracy | 56/190 | 55/190 | 23.0–35.8% | 95% |
| Complete required answer evidence | 74/200 | 73/200 | 30.1–43.4% | 100% |
| Exact cited spans | 375/375 | 346/346 | 98.9–100% | 100% |
| Full unanswerable-question abstention | 20/25 | 20/25 | 60.9–91.1% | 95% |
| Fabricated answer claims | 0/225 | 0/225 | 0–1.7% | 0 |
| Definitively unsupported relationship suggestions, occurrences | 110 | 85 | — | 0 |

One hundred thirteen answerable questions received a refusal, clarification,
or partial response with a refusal. In a supplemental diagnostic, direct
search returned 51 otherwise missing required note occurrences. Fifty-two
of the 113 refusals had every required note available across the returned
evidence and direct results. Exact-ID evidence rose to 24/30 in both arms
when considering that same union. These supplementary counts leave the
formal gate untouched. Candidate 02 uses independent development probes
to tighten typed answers and relationship support, preserve matching ID
sources as partial evidence, and bound graph work by query intent.

| Offline resource metric | Paired baseline | Candidate 01 |
| --- | ---: | ---: |
| Recall p50, including local model | 118.83 ms | 186.72 ms |
| Recall p95, including local model | 288.75 ms | 566.84 ms |
| Recall p99, including local model | 369.62 ms | 703.52 ms |
| Node CPU, user plus system | 17.38 s | 19.52 s |
| Peak Node RSS | 228,016 KiB | 257,772 KiB |
| Logical bytes in measured owner rows | 3,104,342 | 3,104,342 |
| Local embedding calls during recall | 261 | 261 |
| Provider calls and billed cost | 0, $0 | 0, $0 |

The latency change in attempt 01 exceeded the PRD's 500 ms hybrid retrieval
target on the offline total. This run has no separate pre-inference timing.
The measured row size excludes PostgreSQL page and index overhead. Across
two base runs, 195/225 question responses had identical text and cited sets.
The independent judgments agreed on correctness and evidence for all 225.

The blind aggregate receipt hash is
`9fd32c85b26343df2550b9017989a7f6aa3b04e309fb416f2e6760cf81428714`.
The custody directory retains private per-item results and the content-free
supplemental diagnosis. [Blind protocol](holdout.md)

## Independent review and CI

Candidate 01 passed 568 tests across 75 files, typecheck, and all three
builds locally. Two focused canonical browser checks passed in desktop
and mobile Chromium. GitHub Verification passed on the first PR revision.
The independent review receipt records additional lifecycle and factual
support probes. [Review receipt](independent-review-attempt-01.md) ·
[PR #78 verification](https://github.com/nrsandoval1231-oss/monolith-2.0/actions/runs/51246372671)

## Blind attempt 02

Candidate 02 was `88dfa001a0ec2eff920b912a993ac9d45d396699`. A separate
evaluator authored the fresh corpus and used the frozen scoring protocol.
Both runs finished 500 jobs. Each produced current memory rows for 490
notes. The ten remaining notes were still eligible for raw keyword search.

| Metric | Paired baseline | Candidate 02 | Candidate 95% interval |
| --- | ---: | ---: | ---: |
| Exact identifier evidence at five | 0/50 | 50/50 | 92.9–100% |
| Exact identifier answers | 0/50 | 0/50 | 0–7.1% |
| Vague and indirect answers | 3/50 | 3/50 | 2.1–16.2% |
| Multi-hop answers | 0/64 | 0/64 | 0–5.7% |
| Ordinary answers | 4/190 | 4/190 | 0.8–5.3% |
| Complete required answer evidence | 9/200 | 59/200 | 23.6–36.2% |
| Exact cited spans | 190/190 | 222/222 | 98.3–100% |
| Full unanswerable-question abstention | 12/25 | 14/25 | 37.1–73.3% |
| Fabricated answer claims | 0/225 | 0/225 | 0–1.7% |
| Unsupported relationship suggestions, occurrences | 89 | 0 | — |

The identifier channel found the required source for all 50 identifier
questions. The candidate framed each result as a source lead, leaving the
requested detail unresolved. That meets the source hit target in this run
and misses the answer target. Relevance filtering still left the evidence
incomplete for most vague and multi-hop questions.

Offline p50 was 85.14 ms on main and 88.04 ms on candidate 02. Offline
p95 moved from 190.70 ms to 181.56 ms and p99 moved from 214.86 ms to
230.49 ms. Logical owner-row storage was 3,060,504 bytes and each arm
made 238 local embedding calls with zero provider cost. Node CPU moved
from 15.33 s to 16.98 s and peak Node RSS from 214,668 to 237,816 KiB.

Candidate 02 also regressed the corrected source test's decoy case and
three existing relationship tests. GitHub checks caught the latter.
All 14 focused desktop and mobile browser tests passed. The next
candidate preserves qualified repository conflict and temporal follow-up
suggestions, removes unsupported semantic promotion, recognizes source
lookup and explicit status separately, and adds retraction guards.
[Candidate 02 review](independent-review-attempt-02.md) ·
[Candidate 02 CI](https://github.com/nrsandoval1231-oss/monolith-2.0/actions/runs/51247784090)

The content-free aggregate receipt hash is
`5ffc458876b30d9096e6a013cdd236769bbe9948b20af67b7eba6a239c514935`.
The evaluator retained the private outcomes with the original frozen
answer requirements.

## Blind attempt 03

The third fresh holdout measured 79/190 correct ordinary answers, 38/50
exact identifier, 31/50 vague and 10/60 multi-hop. All four matched the
paired baseline. Full unanswerable abstention improved from 23/25 to
24/25. All 274 cited spans were valid. The evaluator found zero fabricated
answers and zero unsupported relationship suggestions on the candidate.
The offline p95 improved from 269.18 to 152.28 ms.

The tested revision restored the 25/26 corrected benchmark and GitHub
Verification passed. Independent review closed the earlier material
findings and identified status completion when one identifier lacked a
supported assertion or when current status was disputed. Candidate 04
checks completion per identifier and reports contradictions.
[Paired report and operating resources](blind-attempt-03.md) ·
[Candidate 03 review](independent-review-attempt-03.md) ·
[Candidate 03 CI](https://github.com/nrsandoval1231-oss/monolith-2.0/actions/runs/51249039610)

The private scoring receipt SHA-256 is
`33ef9dc01449202424e4775c5c387828399b2c9598ff6ff4cc7c278c5a0b9f35`.
It preserves 151 paired failure records, including relationship findings.

## Blind attempt 04 and final verification

The final tested code revision is `b5b263a959e4175ec1037e2b9dfe8e7b33f169b8`.
The fourth independent holdout used 540 notes and 240 questions. The
candidate matched baseline on exact identifier evidence and accuracy
(25/60), vague clues (4/45), multi-note answers (0/45), ordinary accuracy
(34/195) and unanswerable abstention (12/12). Fully supporting evidence
fell from 45/221 to 42/221. Both arms missed every date-change answer.
False abstention on known facts remained 147/213.

All 175 final citations resolved to exact source spans. The evaluator
found zero fabricated answers and zero unsupported relationship
suggestions. Baseline emitted 168 unsupported suggestions. Offline p95
was 170.59 ms compared with 158.60 ms on the paired baseline. The runs
used identical logical row storage and incurred no provider charges.
[Paired results, intervals and resources](blind-attempt-04.md)

GitHub Verification passed typecheck, all unit and integration tests, the
three builds, and the original source benchmarks. The final code also
passed 14 desktop and mobile Chromium checks, the encrypted restore
drill at 40/40, and the independent reviewer’s focused PostgreSQL and
identifier probes. The real HTTP acceptance run verified capture,
processing, recall, deletion, reprocessing, isolation, export and
recovery across a PostgreSQL restart. [Independent final review](independent-review-attempt-04.md) · [GitHub Verification](https://github.com/nrsandoval1231-oss/monolith-2.0/actions/runs/51250070522)
