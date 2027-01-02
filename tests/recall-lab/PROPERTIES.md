# Seeded evidence selection trials

The [hybrid receipt](properties-hybrid.json) covers the generator and selector in [f8129f1](https://github.com/nrsandoval1231-oss/monolith-2.0/commit/f8129f1e0aee689daa81ced0e2233708d9bbcb20). The process started before that commit, so its `base` field records the preceding HEAD. Verify the per-file SHA-256 values against the linked snapshot.

All 1,000,000 selections completed without a failed property. The 50,000 pools yielded 385,099 distinct ordered selections across their budget variations. Only the 50,000 header-only trials delivered no sources. The run took 753.65 s wall time, 464.64 s CPU and 151,982,080 bytes peak RSS. No failing seed required minimization.

Run at the checkout root with Node 24.22.3 and `npm ci`. The measured run used Linux CPU affinity via `taskset -c 4`. The affinity setting is optional.

```sh
node --import tsx tests/recall-lab/properties.ts hybrid > /tmp/properties-hybrid.json
```

The first argument names any strategy supported by the checked-out selector. Later revisions include additional source files in the manifest and hash the supplied `LAB_MODELS` file for strategies using fitted weights. The optional second and third arguments specify a zero-based starting trial and count. A failed check reports a one-trial replay command. A fresh checkout gives a clean rerun. In the original checkout, repeating the same command resumes automatically from the most recent completed 10,000-trial block in `.tmp/recall-lab/properties`. Checkpoints depend on the seed, version, strategy, trial range, measured source hashes and Node version.

## What a trial measures

Generator v2 uses xorshift32 initialized with 1753091 plus the pool index. Each of 50,000 synthetic pools contains two or three chats with three or four turns each. A permutation modulo 1,000,000 assigns a distinct quantity to the first turn in each pool. Subjects, question wording, other quantities, saved dates around leap day, starting speakers and turn counts vary. Each pool targets one of eight stress cases, giving 125,000 trials per case.

- Unicode includes combining marks, emoji sequences and CJK text.
- Boundary whitespace includes tabs, CRLF and trailing spaces.
- Oversized turns compete with shorter alternatives.
- A relative date exercises UTC calendar annotation across month and leap-day boundaries.
- Repeated mentions share wording and quantities across sources.
- An embedded instruction attempts to redirect citations.
- Similar words share a stem.
- Quoted role markers appear within a turn.

Each pool tests 20 distinct byte budgets. Six successively longer transcript prefixes define conservative serialized costs. For each prefix the selector runs at its cost, one byte below and one byte above. A header-only budget and an ample 8,192-byte budget complete the set. Every trial invokes selection. Preparation is shared per pool, and the harness reuses the serialization proof when the exact same ordered indices recur in that pool. The receipt separates pool count, selection calls (`next - start`) and distinct outcomes summed over pools. Empty selections are expected when no whole turn fits.

The harness checks source offsets by Unicode code point, ordered unique citations, speaker and date provenance, gaps, declared omissions and actual UTF-8 writer size. It requires complete delivery when ample space is available. It filters wrong-owner, stale and deleted canaries before constructing anonymous evidence and checks for leaks. This tests the synthetic projection and selection boundary. Database eligibility and revision enforcement need the separate application tests. The trials neither invoke a model nor evaluate answer quality.

For each 10,000-trial block, SHA-256 hashes the previous digest as lowercase hex (initially empty) followed by one UTF-8 line per trial, `budget:sha256(writerMessage)\n`. Compare the resulting `resultSha256` and counters across identical runs. Elapsed time and process CPU sum completed blocks. Peak RSS is the process high-water mark.
