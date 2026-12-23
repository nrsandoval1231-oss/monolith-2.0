# Scoped independent re-review: 58f86dca5e7422f18f6419d8fa120e81e0ac21dc

Verdict: prior Unicode and relevance-label P2 findings are fixed. Capture/owner fences remain intact. One P2 diagnostic trace issue remains; the stage-report consumer correctly avoids using intermediate trace events as final evidence.

## Verified repairs

- NUL and either unpaired surrogate half are rejected by the shared contract, recall API and direct RecallRepository. NUL keyword requests now return 400 invalid_input, replacing the prior 503 storage error. Valid surrogate pairs are accepted; 500 emoji code points pass and 501 return 400 at both HTTP endpoints. Repository's intentional separate 2000-code-point bound remains unchanged.
- `relevant_note_ids` works in oracle-sources synthesis. An independent one-note snake-case fixture exercised the actual harness against a deterministic local HTTP stub: one request, correct n1 source, one output, zero failures. No model was invoked. Reproducer/output: `%TEMP%/s004-rereview-alias-AzEPty`.
- Stage-report probes confirm interleaving of subrequest ranks respects at most K distinct notes per question, and final returned evidence/citations override stale intermediate selection events. Reproducer/output: `%TEMP%/s004-rereview-trace-report-vYXUdL`.

## Remaining material diagnostic issue

**P2: compound-query trace can finish with answer although final response abstains after owner revalidation.** Locations: `packages/db/src/recall.ts:668` (new per-call clock without child scope), `:883` (invalidated final return without trace event), and `:897` (compound final return without a terminal event).

Reproducer uses the existing public seedRetrieval fixture and queries `Which database should Cedar use? What interface do I prefer?`. During the second request's deterministic embedding callback, mark the first request's selected memory superseded via the real owner review API. Final output correctly returns empty evidence and `Supporting evidence changed during retrieval`. However, collected events still end with the second child's `answer` event citing two captures; no final abstention/invalidation is emitted. Event elapsedMs also resets to approximately zero for each unlabelled child invocation.

This does **not** release stale evidence or breach an owner fence. It does make terminal-stage or end-to-end latency conclusions from the raw trace false/ambiguous. Use a scoped/root trace event or explicit final compound invalidation to distinguish the overall outcome from child successes. The stage report already mitigates selected/cited-source counts by consulting the final response, and that mitigation passed independent checks.

Full independent runtime probes: `%TEMP%/monolith-s004-rereview-58f86dc-probes.json`.

## Verification and limits

- Exact detached checkout at the reviewed SHA, clean Git status; no tracked edits.
- `npm ci --ignore-scripts --no-audit --no-fund` completed.
- Fresh uniquely named loopback `s004_adv_58f86dc_test` on 127.0.0.1:55744, alpha. Synthetic checks only; database removed after review.
- 50/50 tests passed across intelligence-api, graph, recall-context and recall-evidence-guards. These include invalid Unicode, owner isolation, deleted evidence, review rejection, graph scope and concurrent owner-decision revalidation.
- No changes since 517caf3 to captures, lifecycle, processing, persisted connection conversion or authentication modules. Inspected recall changes add input validation only; existing owner, current revision, GitHub eligibility and latest review filters remain present.
- No sealed evaluator files, private notes, real provider calls, local model execution, publication or production access. Extraction transport experiment was outside this review. Previous synthesis/quote-only acceptance hold remains unchanged.
