# Evidence Delivery & Intelligent Recall verification

## Scope and provenance

The branch starts from `6cedd383bd5ad0df60879da0fb7e85a7d6f0948c` on `main`, after PR #90. The note-search and note-answer branches are represented on that line. Sprint 003G PR #78 was closed at `886eded4901f8d2da33317289b5b864f3968f88b` with independent holdout misses. The unmerged memory-completion branch contains separate evidence-first experiments and has a different integration base. This work uses the current note writer, structured output and citation verifier. [Main](https://github.com/nrsandoval1231-oss/monolith-2.0/commit/6cedd383bd5ad0df60879da0fb7e85a7d6f0948c) · [003G PR](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/78)

The dataset is public LongMemEval-S cleaned, all 500 questions and 470 answerable cases. Revision `98d7416c24c778c2fee6e6f3006e7a073259d48f`, SHA-256 `d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442`. PostgreSQL ran in a disposable local Docker container with pgvector and synthetic owners. There were no paid model calls, production connections or sealed evaluations. The [harness instructions](../../longmemeval/README.md) describe the split between generation and judgments, the private run artifacts and the local inference command. [Official dataset](https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/tree/98d7416c24c778c2fee6e6f3006e7a073259d48f)

## Where the evidence was lost

1. The historical path ranks current notes with `NoteSearch`, reads candidates for the public top ten, and chooses a ≤500-code-point one- or two-sentence excerpt. Ranking a conversation says little about whether the excerpt contains the annotated turn. A long assistant turn could not fit even when matched.
2. The current application writer ranks the question, imagined notes and names or IDs in linked notes. Gathering sees its own clipped previews (160/240 code points). Those previews affect priority for the writer. The baseline writer then formats and budgets the entire pool, usually under a 19,000-character first-pass limit. It can reduce a long note to question-matching sentences, reduce it again to its best sentence, or omit it. Compact rendering also joins sentences with spaces, so an original multiline turn may cease to be intact despite retaining its words. Internal lists of shortened and omitted notes were absent from the actual writer payload.
3. B keeps the short UI excerpt path and sends a distinct writer record. It uses a wider pool, balanced exchange or paragraph packing, visible gaps and explicit omission accounting at the actual serialization boundary. Dates, speaker prefixes and eligible source whitespace remain in the record. C changes the reading instructions on that record. D adds the existing bridge retrieval before the same writer and verifier. Public conversation and annotated-message metrics are reported separately from answer quality.

## Historical reference

The December 30 screening supplied by the owner reported 374/500 correct, 29/30 abstentions, 410/470 with every relevant conversation, 342/470 with all annotated messages represented and 49/470 delivered intact. Its reader version, prompts and original note-seeding recipe were unavailable. The deterministic historical row reproduces the current public top-ten `NoteSearch.search` method on a documented import representation and is reported separately from the screening and application A.

## Experimental status

The application switches default off while acceptance is pending. The cloud executor had no configured local reader or judge and no GPU device. Deterministic execution checks evidence and citation mechanics. Reader and judge accuracy, unsupported-claim rates and provider token cost remain PENDING until the fixed local inference run is available. Synthetic claims used to exercise writer execution are excluded from accuracy.
