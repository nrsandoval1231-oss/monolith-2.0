# Independent Astra 6.3 review

Astra initially reviewed `4b966d76c2f9699db30f4590b19f2ad858530441`. It reproduced a stale value reaching the writer without its correction under a small input budget, a generated bridge query repeating a value after its note was deleted, and transcript titles occupying writer slots without message content. It also found that multiline import titles could lose speaker attribution. Sol corrected those behaviors and tightened the harness to count only overlaps with actual turns for delivered conversation coverage.

Astra then reviewed `70986b0196ad9607b9e8c047fd8ddca37fbaa6e7` and reran its reproductions in separate disposable PostgreSQL databases. It reported no remaining blocking code finding in the reviewed scope.

| Independent check | Observed result |
| --- | --- |
| `npm test -- tests/note-{evidence,recall,answer}.test.ts tests/longmemeval/metrics.test.ts` | 124/124 on `monolith_astra_test`. |
| Correction under an 8,000-byte budget | Writer received the complete latest correction in a 6,023-byte payload. The stale answer was partial and marked unsupported and corrected. |
| Deletion during a bridge request | The original user question was embedded. No generated query repeated the deleted source after the expansion returned. |
| Source formatting and transport | Multiline Claude titles preserved attribution. An intercepted local HTTP request matched the exact serialized user message and system prompt. |
| Independent `--limit 1` smoke, all five paths | Verified the raw result hash. B/C/D each supplied 13 items in 43,165 bytes and preserved the annotated evidence. A had six title-only items and missed intact evidence. |
| Early deterministic B artifact sample | 28 attempts and 350 items. Zero title-only items or unreported clips and omissions. Maximum payload 43,175 bytes. |

The verifier rejects invalid structured references. The existing formatter can remove stray inline `Note 999` or `[999]` text when the structured citation is valid, and the displayed results in those probes retained only verified references.

Astra called for the PR to remain in draft. The independent review did not establish full benchmark coverage or inference quality. No live inference was called. Final acceptance remains with Astra after the remaining quality gates are measured.

## Source-boundary review

Astra independently reviewed `d037b491e7876ba3834a5eacd1e13453c50d5d20` and passed all 10 focused evidence and benchmark tests in its isolated database. It replayed the two identified source-boundary cases through the real NoteRecall writer and the pinned corpus. Each capture's last citation span ended at code-point offset 9,999 of 10,000. The writer's payload now preserves the terminal whitespace while the citation stays tight. The payloads grew from 43,123 to 43,124 bytes and from 43,047 to 43,048 bytes, with zero unreported clips or omissions in either replay. Astra also verified that the boundary selector uses source material and cannot be merged as a full-matrix result.
