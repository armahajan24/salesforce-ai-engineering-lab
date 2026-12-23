# Post 2: Salesforce Hosted MCP vs a custom MCP server

Evidence: `docs/integration-patterns.md`, `evals/results/live-checks.md`. Hosted MCP facts are from Salesforce docs as of December 2026; Hosted MCP was not tested.

---

Salesforce Hosted MCP servers are GA. So why did I build my own MCP server?

Short version: they solve different problems.

Hosted MCP, from the docs (I did not test it):
- Salesforce runs the server. Standard servers cover sObject reads, mutations and deletes, plus Data 360 and Tableau Next.
- Custom servers can expose invocable Apex, Flows, Apex REST and agents.
- Each user signs in with OAuth and PKCE in a browser. The AI then acts as that user, with their CRUD, FLS and sharing.

That is the right default when people work on their own data.

My custom server does something else:
- One least-privilege integration user, not each end user.
- 7 curated tools instead of generic sObject access.
- No write tool at all. The model can only create a proposal. A human approves it outside the model loop.
- Every approved write lands with an audit row in the same transaction.

I measured the custom path: 18/18 live functional and security checks as the integration user.

I did not measure Hosted MCP. Per-user browser OAuth was the step I did not automate. So this is not a benchmark. It is a "which problem are you solving" comparison.

If your users need their own permissions, start with Hosted MCP. If you need a narrow tool surface and a human gate on writes, you will write code.

#Salesforce #MCP #ClaudeAI
