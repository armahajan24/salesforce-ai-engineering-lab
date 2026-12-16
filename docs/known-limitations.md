# Known limitations

An honest list. If you plan to reuse anything from this lab, read this first.

## Not verified

| Item | State | Log |
|---|---|---|
| Claude Code headless runtime (`app/src/runtime/claudeCode.ts`) | Implemented, never run successfully. `claude -p` refuses to start inside another Claude Code session, and the local `claude` CLI is not logged in. | F16 |
| Direct Anthropic Claude API | No API key. The `anthropic` arm of `app/scripts/bench-classify.ts` was never run. | F16 |
| Salesforce Hosted MCP servers | Researched only. Needs per-user OAuth authorization code + PKCE in a browser, which was not done. | - |
| Agentforce Knowledge grounding | 0/6 questions answered from Knowledge. Likely needs an Agentforce Data Library (not confirmed). | F17 |
| MCP server with a real LLM client | The stdio server was smoke-tested from a script (no model). No saved output. | F8 |
| Production guard unit tests | `app/test/guard.test.ts` passed 6/6 on 16 December 2026 (`evals/results/test-runs.txt`). | F8 |
| UC8 web app latency | One run per flow (`evals/results/uc8-web-app.json`). 52.9 s for the change request and 10.4 s for the query are single samples, not a distribution. 52.9 s is slow and was not broken down. The query answer said "over 30 days" for a case exactly 30 days old, although the data matched ground truth 11/11. Reject from the browser was not part of the recorded run. | F19 |
| Models API classification arm | **Failed run: 0/28 valid labels** (`evals/results/classification-models-api.json`). 4 items rate limited, 24 got HTTP 401 after the token expired. The client is fixed, but the arm was not re-run, so there is no accuracy number. | F14, F18 |

## Scope and data

- **One org, one user, one day.** All results come from one Developer Edition org on 16 December 2026, run by the author. No load testing, no concurrency testing.
- **Synthetic data, small and easy.** 8 accounts, 16 contacts, 12 opportunities, 40 cases. The classification set (28 cases, 6 well-separated categories) is hand-written. 28/28 shows the pipeline works, not that it would classify real tickets well.
- **Small eval.** 16 tasks x 3 repetitions. Answers are scored with keyword and ground-truth checks, not human review. Keyword checks can pass a poor answer or fail a good one (F15 showed the second).
- **Evals were changed after seeing results** (F15). The reasons are logged and v1 results are kept, but the risk of score inflation is real.
- **Case age** uses `Hal_Reported_On__c`, not `CreatedDate`, because backdating `CreatedDate` needs a UI-only org setting (F9).

## Developer Edition limits

- **Models API: ~100 tokens per minute per user** (HTTP 429 LLM_GATEKEEPER). An agent prompt of ~2,000 tokens cannot run. An oversized request pushes the bucket negative, so even a 60 s wait does not help (F14). The agent loop uses Prompt Builder instead.
- Other DE limits (API calls per day, storage, Agentforce usage) were not hit and not measured.

## Architecture

- **Single-host, file-based proposal store.** Proposals are JSON files in `app/.data/proposals/` with lock files for claims. It works for one machine. It is not safe across hosts or containers, and it is not a database.
- **One integration user for everyone.** All reads run as `HalIntegration`. A multi-user deployment needs per-user identity (OAuth per user) or per-user authorization in the tool layer. Today, anyone who can reach the tool layer sees what the integration user sees.
- **Approver identity is not authenticated.** The CLI records a free-text approver name. The UC8 backend binds to 127.0.0.1 and requires a custom header (basic CSRF protection), not login. The approval checkbox and `confirm: true` make approval deliberate; they do not say who approved.
- **Refactor candidate: `HalCaseResolutionService.closeCases`.** Code Analyzer reports NCSS 94, cognitive complexity 50 and cyclomatic complexity 31 (`evals/results/code-analyzer/force-app.json`). Accepted for now; it is covered by 13 passing tests, but it is hard to read and change.
- **Accepted static-analysis findings.** `HalCloseCaseAction` stays `global` (AvoidGlobalModifier) on purpose. 5 `no-explicit-any` in TypeScript code that parses external JSON (`evals/results/code-analyzer/typescript.json`). 89 SLDS hardcoded-value findings do not apply, because the web app does not use SLDS.
- **No per-tool rate limiting** in the tool layer.
- **Flow audit is best effort.** For escalations, the audit row is a separate request after the flow; if it fails, the business result still stands and the local `audit.jsonl` keeps the record. Record updates and Apex closures write audit atomically.
- **Prompt Builder as an agent endpoint is a workaround.** It has no native tool calling, so the loop asks for one JSON object per turn. 1 format error in 48 runs was recovered by re-asking.
- **Tokens and cost are not observable** through the Prompt Builder REST response.

## Security caveats

- Injection signals are six regexes. They are easy to evade. They help humans notice; they do not block anything. The real control is that the model has no write tool.
- `HalCaseResolutionService` counts open Tasks `WITH SYSTEM_MODE` because the Integration license cannot read Task (F10). The read is limited to cases visible in user mode and returns only a count, but it is a deliberate system-mode exception.
- `HalEscalationTaskAction` inserts the Task `as system` for the same reason. The shape of the Task is fixed in code.
- Apex test sharing uses manual `CaseShare` rows, not the real criteria-based rule (F6). The real rule is covered only by live checks.
- The bulk test for `HalEscalationTaskAction` asserts `<= 2` SOQL/DML instead of the expected 1, because the extra query and DML could not be explained (F11).

## Platform facts that may change

- API version behaviour (user-mode default at v67+), sf CLI output (token redaction), Prompt Builder version identifiers, Hosted MCP endpoints and the end of life of `@salesforce/mcp` are recorded as of December 2026. Check current documentation.
- Prompt template version identifiers in `force-app/` are generated by the lab org. Your org will generate its own (F13).

## Housekeeping

- Some scripts default to the author's org alias when `HAL_ADMIN_ORG` is not set. Always pass your own value. The Agentforce scripts have no default agent id and stop unless `HAL_AGENT_ID` is set.
- Live checks mutate four synthetic cases. Reload the data after running them.
