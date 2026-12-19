# Memory techniques worth testing

Research notes, December 18, 2026. Informational only. See [roadmap](ROADMAP.md) for scope. Conversation benchmarks cannot establish notebook quality. Product documentation describes design choices and needs independent validation.

## Design comparisons

| Source | Technique | Monolith experiment and failure to watch |
| --- | --- | --- |
| [Honcho](https://github.com/plastic-labs/honcho/blob/main/docs/v3/documentation/core-concepts/reasoning.mdx) | Separate immediate derivation from periodic pattern consolidation. | Revisit only changed project clusters. Distinguish what a vendor claimed from what the owner concluded. Test whether patterns survive removal of a premise. Repeated summaries of one source count once. |
| [Hermes Agent](https://hermesagent.com/docs/user-guide/features/memory) | Compact session-start memory plus searchable session history. | Build temporary context from the active passage and confirmed project references. Refresh on topic change. Check revision eligibility on every read even if context is cached. Measure carryover between unrelated projects. |
| [Hindsight](https://arxiv.org/abs/2512.12818) and [retrieval implementation](https://github.com/vectorize-io/hindsight/blob/main/hindsight-dev/benchmarks/perf/README.md) | Separate retention, recall and reflection. Fuse semantic, lexical, graph and temporal rankings. | Compare independent lists against the current weighted SQL shortlist. Measure which relevant passages never reach reranking. Add no service. |
| [Zep / Graphiti](https://arxiv.org/abs/2501.13956) | Temporal relationships with historical context. | Replay proposed, confirmed and backdated changes. Ask both “what applied then?” and “what did I know then?” Confirm a later report cannot leak into earlier knowledge. |
| [HippoRAG 2](https://arxiv.org/abs/2502.14802) | Passage-aware graph propagation with Personalized PageRank. | Start with one-hop expansion from strong passages. Compare a bounded second hop only on missed multi-source cases. Check drift through common hubs such as Texas. |
| [Mem0](https://arxiv.org/abs/2504.19413) | Incremental extraction and consolidation with an optional graph. | Compare structured facts against direct excerpts on quantities, exceptions and quoted claims. Keep source history authoritative. |
| [Raw-RAG study](https://arxiv.org/abs/2610.30755) | Direct retrieval remained competitive across multiple conversation benchmarks. | Run a current-owner-text baseline with the same context budget. Measure facts lost during extraction, especially negations and qualifiers. |
| [Prospective memory](https://arxiv.org/abs/2611.05731) and [Oasis](https://www.microsoft.com/en-us/research/publication/oasis-a-framework-for-linking-notification-delivery-to-the-perceptual-structure-of-goal-directed-tasks/) | Match unresolved intentions to later opportunities and time assistance around task boundaries. | During active writing only, compare pause-only with pause plus evidence of an unresolved question. Suppress after resolution. Do not infer tasks or send alerts. |

## First controlled experiment after organization

Adapt the update, time, multi-session and abstention tests in [LongMemEval](https://arxiv.org/abs/2410.10813) and long-range event sequences in [LoCoMo](https://arxiv.org/abs/2402.17753) to note revisions. Use the [evaluation protocol](ROADMAP.md#evaluation-protocol).

1. Freeze the current hybrid implementation and compare keyword-only and direct current-passage retrieval. Keep question, evidence cutoff, output budget and judging rubric fixed.
2. Union direct passages with extracted evidence before ranking. Measure candidate coverage before and after fusion. Preserve exact part numbers, aliases and units. If coverage is low, fix retrieval before spending effort on reranking.
3. Add bounded graph expansion, then temporal filtering, then optional reranking in separate runs. Keep mandatory owner, deletion and revision checks in every arm. Compare quality, latency and useful results per unit cost.
4. Replay synthetic writing sessions offline. Score the best evidence separately from whether to show it. Test the same passage in Explore, Remember and Home. An interesting analogy may be appropriate only in Explore.

## Example replay

A Riverside note says “Confirm the meter location before inspection.” A later note says “Inspection scheduled for Thursday.” At a pause, an unobtrusive link to the unresolved meter question may help. A garden note mentioning Thursday must stay silent. After “The site crew confirmed the meter location,” repeating the question is a failure. If the confirmation is deleted, recompute from eligible evidence without exposing deleted text. If evidence is inconclusive, show the source on request without claiming the task remains open.
