# Post 7: A headless React app for Salesforce + Claude

Evidence: `evals/results/uc8-web-app.json` (flows, timings, security checks), `app/src/server/index.ts`, `apps/demo-portal/`, `docs/ai-experiment-log.md` (F19)

---

The last piece of my headless Salesforce lab is a small React app. No Salesforce UI. A chat box, a list of proposals, and approve or reject.

The browser never sees a Salesforce token. It talks only to a local backend on 127.0.0.1. The backend holds the session and runs the same tools as my MCP server and evals. Approving needs a ticked "I reviewed this change" box plus an explicit confirm flag. Every state-changing request needs a custom header. That is basic CSRF protection for a one-person lab. It is not login.

I ran two flows, once each:

- "Lower this case's priority to Low." Claude created a proposal. Salesforce stayed unchanged until I approved. Then came the update and one audit record. It passed, but took 52.9 seconds just to produce the proposal. That is slow, and it is one sample.
- "Which high-priority cases are open and older than 7 days?" All 11 cases matched a direct SOQL query, in 10.4 seconds. But the answer called the oldest case "over 30 days" old. It was exactly 30.

8 of 8 security checks behaved as expected, including replayed approvals, a missing header, a missing confirm, a cross-site form post, and no tokens in responses or the JS bundle.

What broke on the way: a blank page from a React effect bug, and a TLS error hidden behind a generic message.

#Salesforce #React #ClaudeAI
