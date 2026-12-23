# Post 4: Running a Salesforce Flow from a sentence, with a human in the middle

Evidence: `evals/results/live-checks.json` (UC3, SEC-STALE), `evals/results/headless-eval-prompt-builder.repeat3.json` (A2), `docs/ai-experiment-log.md` (F10)

---

"Escalate this case, the outage now affects every user."

That sentence can run a Salesforce Flow in my lab. But not directly.

Here is the path:

1. Claude reads the case and calls a tool named propose_case_escalation.
2. The tool checks the case is open and not already escalated. It stores a proposal with the current Status and Priority. Salesforce is not touched.
3. Claude tells the user: proposal created, waiting for approval.
4. A human approves it in a CLI. Only then does the executor call the Flow over REST.
5. Before calling it, the executor re-reads the record. If anything changed since the proposal, it refuses with STALE.

Results: the escalation task passed 3 of 3 runs in the eval. The live check confirmed the Flow set Status to Escalated, Priority to High and created a review task.

The lesson came from a failure. My first Flow had a fault path on the task step. The task failed (the integration license cannot touch Tasks) and the case update had already committed. Half an escalation.

In a Flow, a handled fault is a commit. I removed the fault connectors from the write steps. Now a failure rolls back everything.

Natural language is the easy part. Deciding who presses the button is the design.

#Salesforce #Flow #ClaudeAI
