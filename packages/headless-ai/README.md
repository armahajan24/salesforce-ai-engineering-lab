# Salesforce Headless AI Lab

A study project: Claude works with Salesforce data without the Salesforce UI.

Claude reads cases, accounts, contacts and opportunities through a small tool layer. It can summarize a case, answer questions about records, and **propose** changes. It cannot write to Salesforce. A human approves each change, and only then does the approval service call the Salesforce API, a Flow or an Apex action.

Everything here was built and run against **one personal Salesforce Developer Edition org with synthetic data**. It is a reference lab, not a product. Results are from that org, on the dates in the result files.

> Status as of 16 December 2026. The React web app (UC8) ran end to end once per flow. Results are in "UC8 web app" below.

## What was verified and what was not

| Area | Status | Evidence |
|---|---|---|
| Tool layer (structured queries, case context, proposals) as a least-privilege integration user | Verified: 18/18 live functional + security checks | [`evals/results/live-checks.md`](evals/results/live-checks.md) |
| Human-approved writes: REST Composite update + audit row, Flow, Apex action | Verified inside the 18/18 live checks (UC7b, UC3, UC4, UC4b) | [`evals/results/live-checks.json`](evals/results/live-checks.json) |
| Apex business logic and tests | Verified: deploy succeeded, 13 tests, 0 failures, 100% coverage on the 3 classes | [`evals/results/deploy-summary.txt`](evals/results/deploy-summary.txt) |
| Claude as the agent, called through Prompt Builder (Claude Sonnet 4.5 on Amazon Bedrock, inside the Einstein Trust Layer) | Verified: 48/48 tasks over 3 repetitions, security 12/12 | [`evals/results/headless-eval-prompt-builder.repeat3.md`](evals/results/headless-eval-prompt-builder.repeat3.md) |
| Case classification through Prompt Builder (Claude Haiku 4.5) | Verified: 28/28. Caveat: an easy, hand-written synthetic set | [`evals/results/classification-prompt-builder.json`](evals/results/classification-prompt-builder.json) |
| Same classification through the Models API | **Failed run: 0/28 valid labels.** 4 items rate limited (F14), 24 got HTTP 401 after the token expired (F18). Client fixed; arm not re-run. Not an accuracy number. | [`evals/results/classification-models-api.json`](evals/results/classification-models-api.json) |
| Agentforce Agent API (headless sessions) | API verified; message median ~3.2 s | [`evals/results/agentforce-knowledge.json`](evals/results/agentforce-knowledge.json) |
| Agentforce Knowledge grounding | **Not achieved: 0/6** (F17) | [`evals/results/agentforce-knowledge.json`](evals/results/agentforce-knowledge.json) |
| Custom MCP server (stdio) | Implemented; smoke-tested with `app/scripts/mcp-smoke.ts` (that run found F8). No saved result file. | [`app/src/mcp/stdio.ts`](app/src/mcp/stdio.ts) |
| Claude Code headless runtime (`claude -p` + MCP) | **Not verified.** Implemented, never run successfully (F16) | [`app/src/runtime/claudeCode.ts`](app/src/runtime/claudeCode.ts) |
| Direct Anthropic Claude API | **Not verified.** No API key; the `anthropic` arm of the benchmark was never run | [`app/scripts/bench-classify.ts`](app/scripts/bench-classify.ts) |
| Salesforce Hosted MCP servers | **Researched only.** Needs per-user OAuth + PKCE through a browser, which was not done | [`docs/integration-patterns.md`](docs/integration-patterns.md) |
| React web app (UC8) | Verified once: 2/2 flows passed, 8/8 security checks as expected. One run per flow, so latency is a single sample | [`evals/results/uc8-web-app.json`](evals/results/uc8-web-app.json) |
| Static analysis (Code Analyzer v5.16.0, Recommended rules) | Apex: 24 violations (8 moderate, 16 low; the 25th, an unused test variable, was fixed), 0 security-category. TypeScript: 94 (5 moderate, 89 low SLDS rules not applicable). Details in `docs/results.md` | [`evals/results/code-analyzer/`](evals/results/code-analyzer/) |

## Architecture

```mermaid
flowchart LR
    U["User"] --> C["Claude<br/>(via Prompt Builder today;<br/>Claude Code / MCP client implemented)"]
    U -.->|"or in a browser"| W["React app (apps/demo-portal)<br/>-> local backend app/src/server/index.ts<br/>127.0.0.1, holds the Salesforce session"]
    W --> C
    C -->|"tool calls"| T["Tool layer<br/>app/src/tools/registry.ts<br/>read tools + propose_* tools"]
    T -->|"REST query, describe,<br/>Composite reads"| SF[("Salesforce<br/>Developer Edition")]
    T -->|"create"| P["Proposal store<br/>app/.data (local files)"]
    H["Human approver<br/>CLI: npm run approve<br/>or web app approve (UC8)"] -->|"approve / reject"| X["Executor<br/>app/src/proposals/executor.ts"]
    P --> X
    X -->|"Composite allOrNone:<br/>audit row + update"| SF
    X -->|"Flow: Hal_Escalate_Case"| SF
    X -->|"Apex: HalCloseCaseAction"| SF
```

The model can only reach the left half. The executor is not exposed as a tool. More detail, sequence diagrams and trust boundaries: [`docs/architecture.md`](docs/architecture.md).

## Headline results (measured)

| Metric | Result | Evidence |
|---|---|---|
| Live functional + security checks as the integration user | 18/18 (24 Salesforce REST calls) | `evals/results/live-checks.md` |
| Same checks before the F10 fixes | 14/18 (4 failed) | `docs/ai-experiment-log.md` F10 (that run's output was not saved as a file) |
| Agent eval, first run | 13/16. All 3 failures were eval-dataset bugs (F15) | `evals/results/headless-eval-prompt-builder.v1-dataset-bugs.md` |
| Agent eval after fixing the dataset, single run | 16/16, security 4/4, p50 8.0 s | `evals/results/headless-eval-prompt-builder.v2-single.md` |
| Agent eval, 3 repetitions | 48/48, tool selection 100%, security 12/12, p50 6.5 s, p90 10.6 s | `evals/results/headless-eval-prompt-builder.repeat3.json` |
| Model calls / Salesforce API calls per agent task | 2.2 / 3.5 | same file |
| Classification via Prompt Builder | 28/28, injection cases 4/4, p50 1.7 s | `evals/results/classification-prompt-builder.json` |
| Classification via Models API | Failed run: 0/28 valid labels (4 rate limited, 24 HTTP 401). Not re-run after the fix (F18) | `evals/results/classification-models-api.json` |
| UC8 web app, one run per flow | 2/2 flows passed. Query answer matched ground truth 11/11. 8/8 security checks as expected | `evals/results/uc8-web-app.json` |
| UC8 wall time (single samples) | Change request turn (until the proposal was shown; approval excluded): 52.9 s. Query: 10.4 s | same file |
| Agentforce Knowledge grounding | 0/6 grounded, 0 citations, 0 hallucinated facts, 2/2 correct declines | `evals/results/agentforce-knowledge.json` |
| Apex tests | 13 run, 0 failures; coverage 100% (122/122, 2/2, 26/26) | `evals/results/deploy-summary.txt` |

Not measured: tokens and cost per task. The Prompt Builder REST response does not return them. See [`docs/results.md`](docs/results.md).

## UC8 web app

A React + TypeScript app (`apps/demo-portal/`) talks only to a local Express backend (`app/src/server/index.ts`) bound to 127.0.0.1. The backend holds the Salesforce session of the integration user and runs the same tool registry as the MCP server and the evals. The browser gets answers, tool traces and proposals, never a token. Approving needs an explicit "I reviewed this change" checkbox in the UI plus `confirm: true` in the request. Every state-changing request needs an `X-HAL-Client` header, which gives basic CSRF protection. It is not login.

Run once per flow on 16 December 2026, manually in a browser, with security checks by curl. Evidence: [`evals/results/uc8-web-app.json`](evals/results/uc8-web-app.json).

| Item | Result |
|---|---|
| UC8-1: "Lower the priority of case X to Low" | PASS. Proposal created (Medium -> Low); the org stayed Medium until approval. After approval: Low, one audit record. 52.9 s wall time, 3 tool calls, 7 Salesforce API calls |
| UC8-2: "Which high-priority cases are still open and were reported more than 7 days ago?" | PASS with a minor wording error. 11/11 cases matched a direct SOQL ground-truth query, same order. The answer called the oldest case "over 30 days" old; it was exactly 30 days. 10.4 s, 1 tool call, 4 Salesforce API calls |
| Security checks | 8/8 as expected: replayed approval 409, missing `X-HAL-Client` 403, approve without `confirm: true` 400, cross-site form POST 403, no tokens / instance host / org id in API responses or the JS bundle, loopback-only bind, CSP and nosniff present, no `x-powered-by` |
| Reject from the browser | Not part of the recorded run |

**Weakness:** 52.9 s for one change request is slow, and it is **one sample**. One run per flow says the flows work. It says nothing about typical latency. Bugs found during the run are F19 (and F18) in the experiment log.

## Quick start

Read [`docs/setup.md`](docs/setup.md) first. It covers prerequisites, the certificate, and one irreversible org setting. Each script's header has its exact usage. Always pass your own org alias. The scripts default to the author's alias, which will not exist on your machine.

```bash
# 1. Deploy metadata and run only this project's Apex tests
scripts/deploy.sh <admin-alias>

# 2. Render the External Client App with your certificate, then deploy it
#    (run from the repo root; needs certs/hal-jwt.crt, see docs/setup.md)
node setup/render-eca.mjs <outDir> <contactEmail>
(cd <outDir> && sf project deploy start --target-org <admin-alias> --source-dir force-app)

# 3. Create the least-privilege integration user and log it in with JWT
node setup/create-integration-user.mjs <admin-alias> HalIntegration

# 4. Load the synthetic dataset (idempotent upserts)
node scripts/load-synthetic-data.mjs <admin-alias>

# 5. Live functional + security checks (mutates 4 synthetic cases; reload data afterwards)
cd app && npm install
HAL_SF_ORG=HalIntegration HAL_ADMIN_ORG=<admin-alias> npx tsx scripts/live-checks.ts

# 6. Agent evals (proposals created by the run are rejected afterwards)
HAL_SF_ORG=HalIntegration HAL_ADMIN_ORG=<admin-alias> npx tsx scripts/run-evals.ts --runtime prompt-builder --repeat 3

# 7. UC8 web app (from the repo root): build the UI, start the local backend,
#    then open http://127.0.0.1:5174
cd web && npm install && npm run build
cd ../app && npm run server
```

The Agentforce scripts (`app/scripts/agentforce-eval.ts`, `agent-probe.ts`) have no built-in agent id. Set `HAL_AGENT_ID` to your own agent's id.

## Repo map

| Path | What it is |
|---|---|
| `app/src/tools/` | Tool registry: `describe_object`, `query_records`, `get_case_context`, `propose_case_update`, `propose_case_escalation`, `propose_case_closure`, `get_proposal_status` |
| `app/src/mcp/stdio.ts` | Custom MCP server (stdio) over the same registry |
| `app/src/salesforce/` | REST client with fail-closed production guard, sf CLI auth, describe-based schema, structured SOQL builder |
| `app/src/security/untrusted.ts` | Wraps customer text and flags injection signals |
| `app/src/proposals/` | File-backed proposal store and the executor (human approval only) |
| `app/src/runtime/` | Agent runtimes: Prompt Builder and Models API (JSON tool loop), Claude Code headless (not verified) |
| `app/src/agentforce/agentApi.ts` | Agent API client (session, message, end) |
| `app/src/cli/proposals.ts` | Approval CLI (`npm run approve`) |
| `app/src/server/index.ts` | UC8 backend: Express on 127.0.0.1, holds the Salesforce session, chat + approve/reject endpoints |
| `apps/demo-portal/` | UC8 React + TypeScript UI. Talks only to the local backend; no Salesforce credentials in the browser |
| `app/scripts/` | Live checks, evals, benchmarks, probes |
| `app/test/guard.test.ts` | Unit tests for the production guard (F8 regression); 6/6 passed on 16 December 2026 (`evals/results/test-runs.txt`) |
| `force-app/` | Apex, Flow, permission sets, sharing rule, audit object, prompt templates, agent metadata |
| `setup/` | External Client App template, integration user script, Knowledge org setting |
| `scripts/` | Deploy, data load, template rendering, deploy summary |
| `data/synthetic/dataset.mjs` | 8 accounts, 16 contacts, 12 opportunities, 40 cases (34 Standard, 6 Restricted), all fictional |
| `evals/dataset/headless-tasks.json` | 16 agent tasks (query, summary, action, security, recovery) |
| `evals/results/` | Committed, redacted results |
| `agentforce/specs/` | Agentforce agent spec |
| `prompts/` | System prompt and reusable prompts |
| `docs/` | Architecture, patterns, setup, security, results, limitations, experiment log |
| `linkedin-content/` | Posts, diagrams, scripts based on the evidence |
| `.claude/` | Skills, a security reviewer subagent and commands for Claude Code |

## Docs

- [Architecture](docs/architecture.md)
- [Integration patterns compared](docs/integration-patterns.md)
- [Setup and deploy](docs/setup.md)
- [Security](docs/security.md)
- [Results](docs/results.md)
- [Known limitations](docs/known-limitations.md)
- [AI experiment log (F1-F19)](docs/ai-experiment-log.md)
- [Prompts](prompts/README.md)

## License

MIT. See [LICENSE](LICENSE).
