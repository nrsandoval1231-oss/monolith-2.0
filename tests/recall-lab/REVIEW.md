# Internal AI engineering review of Recall Lab integration

**Hold for measured results and designated review.** A separate Codex agent reviewed the integration and scoring paths below. The agent wrote the property generator, so this review excludes independent certification of those trials. Owner approval, the D006 merge review, answer quality, full-run reproducibility and deployment eligibility remain outside this assessment.

## Findings

- An earlier synthetic evaluator numbered items by their original rank even when intervening sources were absent. The reviewed evaluator orders selected sources by date and assigns contiguous numbers. The LongMemEval replay already used chronological numbering.
- The initial freeze check left the primary selector and some inputs unbound. The reviewed version checks the synthetic development model, data and selector hashes before freezing. Final replay checks the primary, comparison order, lab and application sources, fitted weights, split and budget. The synthetic sealed evaluator verifies its dataset hash. A comparison winner chosen after unsealing would require new independent validation.
- The benchmark worker has scoring data. The reviewed selectors receive the original question and anonymous eligible items or derived features. I found no reference answer, benchmark ID or annotated target passed to ranking. The fitted alternatives train on generated examples. The Python fitting score uses approximate costs, so only the TypeScript writer evaluation measures delivery.
- LongMemEval replay compares the reconstructed B writer hash against the first captured B attempt, then reuses that ordered candidate pool and 43,200-byte ceiling. It checks ordered unique spans, original text, omitted and shortened sources and actual serialized bytes with the existing measurement code. The answerable metrics use the same writer item for intactness and a separate conversation test. Abstentions receive null coverage metrics. A is a historical comparator with different retrieval and packing conditions.
- The split is reproducible. Development excludes 100 ordinals from ranking comparisons. The control process still writes all 500 cases, and prior public results exist. Treat the seal as procedural. The split cannot replace an external holdout.
- The runner trusts local score checkpoint contents after checking input hash and ordinal. Use an empty output directory for the independent rerun and compare candidate pools, writer hashes, counts and paired changes. Preserve missing-writer and retry receipts separately. Check both thresholds on the frozen primary. Per-candidate threshold flags alone do not prove reproducibility or security.
- Replay is limited to immutable synthetic captures in UTC. Its offset checks do not exercise production authorization, deleted revisions or model-generated claim citations. Retain separate application tests. Selector p95 excludes retrieval, scoring and final serialization.

## Independent synthetic probe

On Node 24.22.3 all eleven rule-based selectors reproduced the same complete chronological source record. Changing the scoring reference to abstention preserved its hash and yielded null metrics. Duplicate candidates and a changed control hash both raised errors. No sealed task examples were needed.

```sh
node --import tsx --input-type=module <<'JS'
import assert from "node:assert/strict";
import { noteAnswerMessage } from "@monolith/memory";
import { replay } from "./tests/recall-lab/replay.ts";
import { captures, sha256 } from "./tests/longmemeval/corpus.ts";

const source = captures([0, 1].map(i => ({
  capturedAt: "2024-04-0" + (2-i) + "T00:00:00.000Z",
  turns: [
    {role: "user", content: "How much lumber?    "},
    {role: "assistant", content: "Pack " + (8+i) + " planks 🧑🏿‍🚀.\r\n\t"}
  ]
})), 7);
const question = "How much lumber?";
const items = [...source].reverse().map((c,i) => ({
  n: i+1, source: "ChatGPT", savedAt: c.capturedAt,
  savedDay: c.capturedAt.slice(0,10), omittedLines: 0, passage: [{text: c.text}]
}));
const delivery = {selected:2, omitted:0, partial:0, unavailable:0};
const control = {
  candidates: source.map(c => c.id),
  sha256: sha256(noteAnswerMessage({question,items,delivery}))
};
assert.equal(control.sha256, "8f184e7fcab426c52b08ca89ae7ef1be78dab4bd9f67c6c7fec449576142a42c");
const ref = {
  questionId: "review", kind: "synthetic", answer: "", abstention: false,
  sessions: new Set([0,1]), turns: [{session:0, turn:0}, {session:1, turn:1}]
};
const names = "rarity density diverse combined hybrid owner exchange timeline reserve cover mmr".split(" ");
const run = (c,r) => replay(question,source,c,names,()=>r,true);
const scored = run(control,ref);
const absent = run(control,{...ref,abstention:true});
for (let i=0; i<names.length; i++) {
  const result = scored[i];
  assert.equal(result.sha256,control.sha256);
  assert(result.intactMessages && result.deliveredConversations && result.rankedMessages);
  assert.equal(absent[i].sha256,result.sha256);
  assert.equal(absent[i].intactMessages,null);
  assert.equal(absent[i].deliveredConversations,null);
}
assert.throws(()=>run({...control,sha256:"wrong"},ref),/B replay mismatch/);
assert.throws(()=>run({...control,candidates:[source[0].id,source[0].id]},ref),assert.AssertionError);
JS
```

## Reviewed snapshot

These SHA-256 digests identify the files whose relevant integration, fitting, scoring and serialization paths were inspected. They exclude later edits and generated results.

```text
1cb817c55ab6f0b2355fd61f67c7c37e1cba348574c64c093f0d4d4315723ba2  tests/recall-lab/run.ts
5feec78f7494ab9343843ae7e5edab65c4ceaba33da77e043266827fa1372ceb  tests/recall-lab/select.ts
d16d0d404ec19b193f43a17b1ee8feaddd95dbe2d07d9266ef6bd32da8855829  tests/recall-lab/freeze.ts
45f6fa8ffd0119fa45ddaf2af5c83a2af21dbffd35b63e51b95acee92f61c575  tests/recall-lab/research.ts
b66072cbd1765682becc6f27a2c38c8fd1cb718b94d9fedc7ff149c44bb505d0  tests/recall-lab/replay.ts
c970339dd1ebf014928af06792d59e94cd4d424ccae0d733875f488b0c0693c4  tests/recall-lab/worker.ts
af48c41d70e2105069d2cf92927514cdc93081ec8d50a860a76c329bc62863cd  tests/recall-lab/learn.ts
f0ccbdf64d7bb92c0d8b622586474cbafaa67a110dc6385ca1c2db51e3dcadda  tests/recall-lab/training/evaluate.ts
9f9482ff104aae47dc444669cc777040c9e4a3cf2e2cb6775863e16fb284cec2  tests/recall-lab/control.sh
7b5b904c43c79fbb515c039a9685489ca3f29f6ee7dfe7e5a54db8368c2fe6b8  tests/recall-lab/competition.sh
50cb250a09e0ba6af1269bfcd8f4fad7cc32863fe2e17d3a6dae8da746b2d0c0  tests/recall-lab/retry.sh
2507c5eba7bfacdd80781edd81c235f6a0f3c0c7cdef96db8d4413b7be3131b2  tests/recall-lab/training/fit.py
90f78090a2ddc7f150e7aa45eb22c456b016c89b5974add8aa2b9c354be8553c  tests/recall-lab/training/generate.py
536fce0c5dde1b75dc130e63eee8cb89143966080ceff7624457c080c2f4594e  tests/longmemeval/metrics.ts
75ae3e6bcb9ff424e0d8ead99afdf996efe6002ff82faa3358fd308f8a46c196  tests/longmemeval/corpus.ts
5a63b098df08f5368b4b4309aec318059388682445e15f1733ce3cfb578e7a00  tests/longmemeval/proof.ts
da2566e0a9f2957fc02b4cf8b6a3c304106aaf05c902bb271165a9115e97bbb9  tests/longmemeval/run.ts
dbbf3ca514deca253d1aff8585e8734030799a847176abca9454a97a3f8e4f14  packages/db/src/note-recall.ts
dd67eb9de7a6cca342e02e4e8e3d24588f7f5572329850ed04a326f93e9ee7c5  packages/db/src/note-evidence.ts
cc7ff2185b4db6133d5ac2c49d05ba292680b2dee93ddf5777d8a2b0fcae3862  packages/memory/src/note-answer.ts
```
