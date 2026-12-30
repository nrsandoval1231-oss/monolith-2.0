# Private pilot readiness

Use this checklist with the [PRD](PRD.md) and [current state](../STATE.md).
The checks require independent evidence and explicit owner approval.

## Personal installation checks

1. Obtain explicit authorization before setting up or changing the personal installation.
   Follow the [Windows runbook](PERSONAL_DEPLOYMENT.md). Keep development,
   browser tests and fixtures on separate disposable databases.
2. Verify the private Tailscale HTTPS origin, owner credential, enrolled device,
   denied access from other devices, loopback listeners, restricted PostgreSQL
   roles and the storage encryption decision. Keep credentials and identifiers private.
3. Confirm fresh encrypted archives and deletion records on independent storage,
   separate recovery-key custody and an [isolated restore](DISASTER_RECOVERY.md)
   that preserves a surviving note and excludes a later deletion.
4. Test capture, retry, recovery, search, revisions, export, deletion and the
   Explore list using synthetic notes. Check the physical desktop and enrolled
   phone, keyboard, screen reader behavior and performance.
5. Leave remote processing disabled unless the owner approves the provider,
   disclosure of note text, retention terms, model configuration and spending
   limits. Check actual costs separately from application reservations.
6. Record the owner's approval, start date and stop contact privately before
   admitting personal notes. Local acceptance alone cannot authorize a pilot.

### Alpha daily routine and stop criteria

Check the personal supervisor, backup tasks and the independent destination.
If processing is enabled, check provider usage and try a recall question with
a known source. Each week verify that a deleted test note stays absent and
inspect the 30-day archive retention window.

Pause processing on a wrong or missing citation, unsupported answer, visible
deleted capture, excess spend, overdue backup, or private text in logs.
Stop personal access if admission or data integrity is in doubt.

### Owner pilot (100 real captures)

After explicit owner approval, capture naturally over several weeks.

**Weekly review (15 minutes), logged privately, never in this repository:** ask 10 recall questions whose
answers you know are in your captures, and score each:

| Metric | How it is measured | Proposed threshold (owner confirms after week 1 baseline; PRD 9) |
| --- | --- | --- |
| Grounded answer accuracy | Answer says only what the cited sources say | ≥ 90% of answered questions |
| Citation validity | Every citation opens the right original | 100%; any miss is a stop condition |
| Retrieval recall | The capture you had in mind is among the evidence | ≥ 80% |
| Correct abstention | "Insufficient evidence" only when it really is missing | Track; no threshold until baseline |
| Connection usefulness | Weekly: on 5 captures, confirm or reject each connection shown; count confirmed / rejected | ≥ 50% confirmed; any connection asserted without a defensible reason is logged |
| Processing latency | Capture → interpretation ready | p95 ≤ 2 min |
| Cost | Provider usage page | Within the approved budget |
| Trust | 1–5 weekly self-rating: "I'd rely on it" | Trend, no threshold |

**Stop and pause the processor** on any condition in "Alpha daily routine and stop criteria" above, plus: two
weekly reviews in a row below a confirmed threshold, a processing failure rate above 10% in a week, or any
cross-owner or deleted-content exposure. **Exit at 100 captures:** fill the table with actuals, decide
keep/adjust/stop, and record numeric launch thresholds as a decision (PRD 9).
