# Flow vs Apex

The project's deterministic baseline (`src/lib/flow-vs-apex.mjs`) scores these
rules. You may disagree with it, but say which rule you overrode and why.

| Rule | Signal | Leans |
|---|---|---|
| R1 | Object already automated by a trigger framework, no record-triggered flows | Apex (+3) |
| R1 | Object already automated by record-triggered flows, no triggers | Flow (+3) |
| R1 | Both present | consolidate; Apex (+1) |
| R2 | Time-based condition ("no response within N hours") | Flow (+1): scheduled paths, scheduled flows |
| R3 | Complex logic: multi-object rules, retries, state, reusable services | Apex (+2) |
| R4 | Peak >= 50,000 records/day, or big data loads | Apex (+1) |
| R5 | Callouts | neutral: both must be async (Queueable/`Database.AllowsCallouts` vs async path, platform event, invocable with `callout=true`) |
| R6 | Admins must maintain it | Flow (+2) |

A margin of 1 point or less means "hybrid" is reasonable.

Governor-limit and platform notes to check:

- Before-save flows and before triggers are the cheapest way to set fields on the same record.
- Callouts are not allowed in synchronous trigger context or before-save flows.
- Scheduled flows: one interview per record matched; the daily limit on scheduled-path and scheduled-flow interviews applies. Big batches favour `Database.Batchable`.
- Queueable chains: 50 `System.enqueueJob` calls per transaction; 1 from an already-queued job.
- Platform events published after commit decouple callouts from the user's transaction and survive a short outage of the subscriber's target only if the subscriber retries (`EventBus.RetryableException`, up to 9 retries).
- Order of execution: before-save flows run before before triggers; after-save flows run after after triggers. Use flow trigger order (`triggerOrder`) to sequence flows.
