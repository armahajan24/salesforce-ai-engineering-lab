# Post 10: The full headless architecture, in one post

Evidence: `docs/architecture.md`, `evals/results/live-checks.md`, `evals/results/headless-eval-prompt-builder.repeat3.md`, `evals/results/deploy-summary.txt`

---

Here is the whole Salesforce + Claude headless setup from my lab, layer by layer.

1. Identity. One integration user with the Salesforce Integration license, logged in with a JWT. No password exists. Case sharing is Private; a criteria rule shares only Standard cases.
2. Tool layer. 7 tools. Reads use a structured query builder, so the model never writes SOQL. Fields and picklist values come from a live describe as that user.
3. Untrusted text. Customer-written fields are wrapped and flagged before the model sees them.
4. Model. Claude through Prompt Builder, one JSON tool call per turn. The same tools are exposed over MCP.
5. Proposals. Change tools only create proposals with a before-snapshot and a 15-minute expiry.
6. Human approval. A CLI, or a small React app whose local backend holds the Salesforce session.
7. Execution. Stale check, then either a Composite update with an audit row, a Flow, or an Apex action with business rules.
8. Guard. The client refuses any org it cannot prove is non-production.

Measured in one Developer Edition org:
- 18/18 live functional and security checks
- 48/48 agent eval tasks, 12/12 security
- 13 Apex tests, 0 failures

Not verified: Claude Code as the runtime, the direct Claude API, Hosted MCP, Knowledge grounding.

Diagrams and evidence are in the repo.

#Salesforce #ClaudeAI #Architecture
