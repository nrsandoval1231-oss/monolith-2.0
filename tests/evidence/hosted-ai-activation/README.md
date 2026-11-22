# MONOLITH 2.0 PRIVATE PILOT READINESS REPORT

**Decision: NO-GO for a private personal pilot; GO for disposable synthetic
staging acceptance only.** The staging system is enabled for synthetic checks;
the evidence below does not establish readiness for personal data or ongoing
pilot use. No production change or merge was made. The candidate remains on
[private staging](https://monolith.sabrathena.com), source
`6ce4300ef58e7d72b240e17f8e4a0065d7a762ee`, Pages deployment
`b01feef0-5abb-4bbf-9d9c-9e75659940a8`. [PR #27](https://github.com/nrsandoval1231-oss/monolith-2.0/pull/27)
is unmerged. Separate Astra [final review](final-review.md) accepts the bounded
synthetic staging evidence and recommends NO-GO for a private personal pilot.
It found no new code, budget or attribution blocker; source-opening reliability
and missing acceptance/recovery checks remain open.

## Deployment and deterministic checks

The API and processor are enabled in remote mode with a shared cumulative cap of
$20, cache-disabled verify-full connections to the isolated staging database,
migrations 1–10, GitHub import disabled, and default/preview Worker hosts closed.
The source certificate matched 28 API and 13 processor source entries. The
repaired artifact manifest records 64 asset hashes; it does not represent a
fresh download and hash of every served asset. Deployed API version is
`14408327`; processor version is `9c917ce5`.

The final deterministic run passed 297 tests, typecheck, and build. A preceding
suite attempt lacked the stopped disposable test database; the subsequent rerun
started that isolated database and passed without weakening assertions. See
[test output](role-repair-tests.txt), [typecheck](role-repair-typecheck.txt),
[build](role-repair-build.txt), and
[role-repair review](role-repair-review.md).

## Synthetic and browser acceptance

The earlier final synthetic evaluation processed 20 source captures and passed
all 24 questions; 27 interpretations and 28 citation occurrences were reviewed.
Its final attempt cost $0.065598; all five attempts and a diagnostic together
cost $0.316587. [Earlier evaluation evidence](../live-ai-evaluation/README.md).
Hosted examples below are separate: original SQLite/offline-volunteer rationale,
current PostgreSQL/shared-search correction, and “Mira Chen leads Larch Grove.”
Current recall cited the correction while preserving the original source.

Browser acceptance covered four synthetic notes. The initial complete export
contained two captures, one correction, eight memories, eight embeddings, and
three jobs. Correction and generation-2 reprocessing completed; refresh and
new-tab persistence worked, and the 390×844 layout had no horizontal overflow.
The exact live recall question passed on this release after a failure on the
previous release was repaired.

Deletion acceptance then removed all four synthetic captures. The cross-tab
view cleared, stale capture lookup returned not found, recall abstained, Explore
showed zero results, and the post-deletion complete export contained zero
captures, corrections, memories, embeddings, or jobs. The owner-only export
retained 17 usage rows. Final database inspection showed zero captures,
memories, or backlog, 123 tombstones, and preserved model-usage history. This is
synthetic deletion evidence, not evidence of personal-data recovery or backup.

## Scheduled processing and recovery evidence

Real scheduled processing completed the initial capture and correction; the
reprocess job completed at generation 2. For the expired-lease check, a
synthetic Birch Harbor note was queued while processing was disabled, then the
exact job was changed to running with one attempt and an expired lease. The next
cron at 00:05 UTC completed one job with zero failures; the 00:10 UTC cron was
idle. The job reached attempt 2. This was a database fault injection, **not an
actual process crash or two real provider calls**.

Cron events are deduplicated by scheduled time and batch contents. Two tail
subscriptions observed some identical events; requested version arguments are
observation metadata, not independently verified execution versions. The batch
log certifies its source SHA and outcome; deployed versions are certified by the
separate control-plane receipt. See [labeled observations](cron-tail-observations.jsonl).

The attempted cron pause around a Cedar note did not prove an outage: the
in-flight job completed while the schedule change propagated. The schedule was
restored. Do not claim this as a successful outage/recovery test. The retained
receipts are [enabled deployment](deployment-enabled.json),
[browser run](browser-enabled.json), [cron events](enabled-cron-events.jsonl),
[lease injection](expired-lease-injection.json),
[recovery state](recovery-completed-state.json), and
[post-deletion state](final-state.json).

## Cost accounting

The final preflight ledger records **312 operations, $0.344259 accounted, and
zero unknown-cost rows**, including all prior evaluation cost. The hosted
acceptance added $0.027672 to the earlier $0.316587. Against the authorized $20
cumulative cap, the observed remaining amount is **$19.655741**. See
[final preflight](final-preflight.json). These are staging ledger amounts, not
an invoice or provider billing statement.
The probe's `providerCallsMade=0` means the read-only probe made no model call;
its local mode fields inspect baseline configuration files, not deployed settings.
The shared cap covers this database's Monolith calls, not external uses of a key.

The earlier approximately $0.49/month estimate was an **AI-only variable-use
projection** based on 150 short notes and 300 recalls per month: about
$0.00327805 per note and $0.000001542 per recall. Fixed hosting and database
costs remain unknown; $0.49 is not an all-in monthly estimate.

## Why this is not ready for a personal pilot

- Two source-open operations intermittently timed out after about 15 seconds.
  A later new-tab retry succeeded, with a source GET of 89 ms, intelligence
  detail of 454 ms, and recall of 1,735 ms. The cause remains unresolved and no
  failure trace was captured.
- GitHub import has no approved repository and remains disabled. Media capture
  is not implemented. No HTTP/JWT acceptance is claimed; manual logout and
  expired-session behavior were not tested.
- An earlier logical backup and isolated scratch restore passed 15 checks.
  Provider recovery history remains six hours without snapshots or a proven
  durable deletion journal; no new backup drill was run for this release.
- Personal-data privacy, recovery, and sustained reliability therefore remain
  unproven. The disposable synthetic results do not close those gaps.

The historical `deployment-disabled.json`, `disabled-cron.json`, and
`disabled-postdeploy-state.json` describe the earlier disabled deployment and
must not be used as evidence for the currently enabled release.
