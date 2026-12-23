# Sprint 003G verification report

## Baseline and frozen development diagnostics

The base is merged PR #77 at `813548470c1380e0f94cf2fb3bd869617e3493a9`.
Candidate 01 is `5c94445e2943c0ba33eef3f48862343f11c5a52a`.
Both used disposable PostgreSQL 17.12 with pgvector 1.0.0 locally.

| Unchanged source benchmark | Baseline | Candidate 01 |
| --- | ---: | ---: |
| 100-note exact source-set cases | 19/24 | 24/24 |
| 100-note required sources | 25/28 | 28/28 |
| 100-note exact citation spans | 27/27 | 28/28 |
| Corrected fixture exact source-set cases | 25/26 | 25/26 |
| Corrected fixture required sources | 31/34 | 31/34 |
| Corrected fixture exact citation spans | 31/31 | 31/31 |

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
