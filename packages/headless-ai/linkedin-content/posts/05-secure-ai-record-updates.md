# Post 5: What a "safe" AI record update needed in practice

Evidence: `evals/results/live-checks.json` (UC7a, UC7b, SEC-DUP, SEC-STALE, SEC-CLOSED, SEC-FLS2), `app/src/proposals/executor.ts`

---

Letting an AI update a Salesforce record took more guard rails than I expected. Here is the list I ended up with, each one tested live.

1. The model has no write tool. It can only propose. (Live check: proposal created, Salesforce unchanged.)
2. Only four Case fields can be proposed, and values are checked against the live picklist. Anything else is rejected before Salesforce is called.
3. Closing a case through a generic update is refused. Closing goes through an Apex action with business rules, like "open high-priority tasks block closure".
4. A human approves outside the model loop.
5. Before writing, the record is re-read. If it changed since the proposal, the write is refused.
6. The update and an audit row go in one Composite request with allOrNone. Both commit or neither does.
7. The audit row has a unique idempotency key. Approving the same proposal twice is refused.

All of these passed in the live run: 18 of 18 checks, as a least-privilege integration user.

None of this is new. It is the same discipline you would want for any integration. The difference is that the caller can be talked into things, so the rules cannot live in the prompt.

Put them in code and in the platform.

#Salesforce #AIsecurity #ClaudeAI
