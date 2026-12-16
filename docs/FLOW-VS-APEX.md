# Flow vs Apex: the deterministic baseline

`src/lib/flow-vs-apex.mjs` scores a requirement against an inventory with six written rules. It exists
so the AI's automation choice can be compared with something reproducible. It is not ground truth.

| Rule | Signal | Points | Why |
|---|---|---|---|
| R1 | Primary object already automated by Apex triggers, no record-triggered flows | Apex +3 | One automation tool per object keeps order of execution understandable; the trigger framework already owns the object. |
| R1 | Primary object already automated by record-triggered flows, no triggers | Flow +3 | Same reason, other direction. |
| R1 | Both | Apex +1 | Mixed objects need consolidation; code gives explicit ordering. |
| R2 | Time-based condition | Flow +1 | Scheduled paths and scheduled flows handle "N hours after" natively. |
| R3 | Complex logic (retries, state, multi-object rules) | Apex +2 | Testability, reuse, error handling. |
| R4 | Peak >= 50,000 records/day | Apex +1 | Batch Apex gives explicit scope size and limits control. |
| R5 | Callout | 0 | Both sides must be async; the existing callout component is reused either way. |
| R6 | Requirement says admins maintain it (`adminMaintained: true`) | Flow +2 | Ownership. |

A margin of one point or less returns `hybrid`.

## What the experiment showed about the baseline

The baseline scores the whole requirement and returns one label. The AI decided per piece of
automation. In the Flow-heavy fixture, every grounded REQ-001 run kept the escalation logic in Flow and
put webhook delivery-with-retry in Apex, and labelled the result `hybrid`; the baseline said `flow`.
That disagreement is a granularity limit of the baseline more than an AI error. One run (r04) also
claimed the baseline awarded R6 points, which it did not: the requirement never says admins maintain it.
See `docs/ACTUAL-RESULTS.md`.

A per-piece baseline (score each automation unit in the manifest separately) is listed in
`docs/KNOWN-LIMITATIONS.md` as future work.
