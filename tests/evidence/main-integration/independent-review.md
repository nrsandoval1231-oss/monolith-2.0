# Independent current-main integration review

> Historical excerpt. Totals apply to the original run.

**Reviewed integrated candidate:** `ffbe2432c1843547138228611d43512142ea5f8c`
**Product runtime:** `ba2571242ed6e671f3f1144f988144731cc7d820`
**Test-only mobile watchdog commit:** `238e3e22298a828583337f491ecf2018ec37ac0d`
**Imported main:** `e015e87f38e2548c3d946b62733ebe9ca9e081a3` (PR #6)
**Reviewer:** independent Astra; no product-code authorship. Date: 2026-11-09.

## Current disposition

**Recommend engineering merge of exact candidate `ffbe2432c1843547138228611d43512142ea5f8c` through the normal expected-head GitHub merge path after checking current remote status.** No unresolved engineering blocker remains in the reviewed integration. This review supersedes the historical recommendation for `9eb49be347f7489df57a5549c95010d1c3f29a96`; it does not reuse that approval as proof of the changed backend. Final report/status-only descendants require exact-head confirmation. No deployment, production processing, full visual/performance acceptance or real-use pilot admission is approved.

The candidate changes documentation/evidence only after the reviewed runtime and test-only watchdog commits. Its tracked tree was clean at review; the sole untracked file was this reviewer-owned draft. The reviewer authored no product changes and ran no shared database/browser workloads during this integration; final execution results below were independently inspected from retained receipts.

## Main integration and review-order repair

Reviewed carried owner-decision semantics, exact normalized source-kind/quote matching, interpretation/revision restrictions, stale-review rejection, optimistic versions, idempotent replay, owner isolation, migration behavior and UI provenance labels. The RecallPanel conflict resolution preserves compact evidence guards while showing carried acceptance accurately. SourceMemoryPanel and Remember's custom source cards distinguish a carried decision from a new direct human review.

Independent review found a real defect in the imported main implementation: ordering by transaction-start timestamp could restore an older acceptance after a later committed rejection. The retained deterministic RED reproduces two valid same-quote candidate reviews with inverse transaction-start/lock order. The repair gives reviews a positive capture-local `review_order`, allocated by both production writers under the same owner-scoped capture lock. With the existing READ COMMITTED transaction behavior, each allocation sees committed predecessors and earlier inserts in its own transaction. Reprocessing orders by that value rather than timestamps. Replay returns its existing row before new allocation; stale replacement reviews fail without appending history. No global activity counter or public review-version semantics were introduced.

Migration 007 executes inside the existing advisory-locked migration transaction. Its table lock protects the temporary trigger removal, metadata backfill and trigger restoration. Existing review fields remain unchanged; the immutable-update trigger is restored before commit. A positive NOT NULL value with no default causes old writers to fail closed. Existing full-table INSERT/SELECT grants cover the new column without new runtime DDL privileges. Legacy transaction commit order cannot be recovered; the documented deterministic timestamp/version/memory-id backfill is a historical limitation, not a claim to repair unknowable past order. Later deployment requires stopping old API/worker/CLI writers, migrating, and starting matching binaries.

Inspected the retained race RED and subsequent 47 targeted/127 core GREEN receipts, including migration field preservation, restored immutability and omitted-order rejection. These establish the repair sequence; final-runtime verification below now supplies the complete local regression result.

## Explore revalidation repair

Reviewed same-revision graph/Canvas retention while a new projection is pending. It is explicitly marked `aria-busy` with an updating status. Revision changes still clear the old graph before the next read; stale asynchronous completions remain guarded and aborted.

Independent review identified that the first retention draft left old sidebar data after failures. The frozen runtime repairs this: focused 404 clears graph, overview, selection and revision references before authoritative fallback; current failed reads, including 401/redirect/timeout, clear retained data and cluster state. Pending same-revision success can retain GPU resources, but definitive failures do not preserve stale or unauthorized source views. The request deadline is unchanged.

The new synthetic privacy regression checks pending projection retention followed by removal of source text, sidebar source/action/cluster data and nonzero counts on 401. Its intentional WebGL-disabled fallback isolates UI privacy behavior; it does not certify renderer behavior. The retained targeted desktop/mobile result passes 2/2. Canonical tests separately assert the actual Canvas remains connected through recenter, the new projection finishes loading, and no alert appears before capture. Waiting for actual completed intelligence content before the native Delete click is a readiness assertion, not a forced click, retry or removed behavior check. No watchdog increase accompanies this repair.

## Final evidence and split canonical coverage

- `verify-final.txt` passes **127 tests across 18 files**, strict typecheck, Vite production build. `format-repository-final.txt` passes repository formatting. Earlier intermediate receipts remain separately named.
- **78 browser cases pass:** final standard 62, final pilot 4, intelligence 8, and four canonical cases across two runs. The canonical desktop journey and both cleanup cases pass at `ba257124`; the mobile journey passes at `238e3e2`. The latter changes only the mobile whole-journey watchdog from 180 to 300 seconds: runtime, 15-second request deadlines, all 89 sampled intervals and all behavior assertions are unchanged. This is valid split coverage, not one green four-case run. The targeted fallback privacy 2/2 result repeats coverage and is not added to 78.
- Independently inspected the mobile timeout trace: seven screenshots consumed 68.586 seconds; the original frame probe began 88.177 seconds into the 180-second budget, leaving about 91.8 seconds. The longer 131-second evaluation span included roughly 39 seconds of teardown. The one bounded 300-second rerun completed in about 1.6 minutes, including all 89 intervals and remaining lifecycle checks. The failed run is retained; it is not counted as a pass. This change permits measurement, not performance acceptance.
- The eight intelligence browser cases include actual persisted fixture accept/reject, real reprocessing, carried history/labels, original integrity, exclusion of rejected evidence from recall/graph, and deletion. These are fixture integration proofs, not live-model quality.
- Actual local authenticated HTTP fixture processing/retrieval, correction/deletion/export/isolation and PostgreSQL restart receipts pass. The separate five-invented-source disabled-provider journey verifies originals, idempotency, correction history, deletion/export exclusion and restart persistence while returning processing 409 and abstaining. No remote-provider success is claimed.
- Production-bundle smoke passes under actual committed security headers, with decoded supplied SVG identity, favicon 200, local fonts and lazy WebGL. Its API responses are explicit renderer stubs; no recorded CSP errors or external origins occur. It does not certify production authentication, routing or providers.
- Independently recomputed all **33 PNG SHA-256 hashes** and verified complete manifest coverage. All four accepted canonical metric `cleanupFailures` arrays are empty. Failed trial records remain distinct from accepted metrics.

## Visual and performance assessment

Inspected fresh desktop and mobile carried-source Remember screenshots, desktop Explore universe and mobile Home, alongside the earlier eight-state review and direct A/B/C reference comparisons. Current carried labels explicitly identify an earlier review rather than claiming a new human action. Mobile source access remains above navigation; the single central Home identity and voice-first ordering remain. Supplied brand/reference assets are unchanged. Sparse real/fixture projections stay sparse; dense renderer mocks are explicitly synthetic. Exact reference material/lighting, constellation finish, longer mobile composition and owner aesthetic approval remain incomplete.

Performance is **not accepted**. The final 89-interval source-backed fixture results record desktop median/p95/max **16.7/1183.2/10166.2ms** and emulated mobile **33.3/800.1/1816.6ms**. Dedicated 59-interval orbit/cleanup p95 is **966.6/216.7ms**. These serious stalls remain unresolved and cannot be explained away as a passing functional suite. The separate mocked 120-node/200-edge renderer reports 29-interval p95 **116.6/133.3ms**, but its different workload is not a comparable source-backed performance baseline. rAF intervals are not rendered FPS. Short heap samples, three mount/unmount cycles and context-loss fallback do not prove long-session GPU leak freedom or hardware responsiveness.

## Real-use and merge gates

Current documentation distinguishes integrated evidence from historical 105/74 receipts, closes the received-artwork gate, and retains coordinated migration requirements and real-use limitations. Approved provider endpoint/models/credentials/privacy/prices/budgets and quality, physical iPhone Safari/desktop-device interaction/performance, live effective grants/secrets, and backup-retention/isolated-restore/deletion reconciliation remain unverified. Owner aesthetic/product approval and separately authorized deployment/processing remain outstanding. The documented synthetic journeys do not complete a personal-data longitudinal pilot.

The retained integration GitHub snapshot establishes main `e015e87` and an earlier integrated PR head; it is not final-head remote-check certification. The coordinator must inspect current base/head, material findings and applicable requirements, then use normal expected-head merge without an admin bypass. A nonrequired advisory check's pending/skipped state does not itself create a new blocking requirement, but it must be disclosed accurately and any material finding already reported must be addressed. If main or runtime changes again, this recommendation must be revisited. Subject to those normal merge controls and exact report/status-only descendant confirmation, the local engineering evidence supports merge.
