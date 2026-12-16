# REQ-002: recommendations compared across fixtures (generated)

## apex-heavy-org (grounded)

| Run | Automation (AI) | Baseline | Integration pattern | Existing reused | New | Hallucinated |
|---|---|---|---|---|---|---|
| r11-req002-apex-grounded | apex | apex | fire-and-forget via outbox object, chained Queueable and scheduled retry sweeper | 32 | 30 | 0 |

## flow-heavy-org (grounded)

| Run | Automation (AI) | Baseline | Integration pattern | Existing reused | New | Hallucinated |
|---|---|---|---|---|---|---|
| r12-req002-flow-grounded | hybrid | apex | fire-and-forget via platform event with durable outbox and retry | 9 | 28 | 0 |

