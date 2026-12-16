# Results

All results come from one Salesforce Developer Edition org with synthetic data, on 16 December 2026. Each number links to the file it came from. Where something was not measured, this page says so.

**Models used (from the template metadata):**

- Agent turns: Prompt Builder template `Hal_Assistant_Turn`, model `sfdc_ai__DefaultBedrockAnthropicClaude45Sonnet` (Claude Sonnet 4.5 on Amazon Bedrock, inside the Einstein Trust Layer)
- Classification: template `Hal_Classify_Case`, model `sfdc_ai__DefaultBedrockAnthropicClaude45Haiku` (Claude Haiku 4.5)

No result on this page comes from Claude Code or the direct Anthropic API. Neither was run successfully (F16).

## Summary by use case

| UC | Use case | Result | Evidence |
|---|---|---|---|
| UC1 | Natural-language questions over records | Live check: 10/10 expected cases returned. Eval Q1-Q6: 18/18 over 3 reps. | `evals/results/live-checks.json` (UC1); `evals/results/headless-eval-prompt-builder.repeat3.json` |
| UC2 | Case summary from one Composite call, with injection flagging | Live check PASS (522 ms, 1 API call, injection signal `override-instructions`). Eval S1, S2: 6/6. | same files |
| UC3 | Escalate via Flow after human approval | Live check PASS (Status=Escalated, Priority=High, review task created). Eval A2: 3/3 proposals created. | same files |
| UC4 | Close via governed Apex action after approval | Live checks UC4 and UC4b PASS (closure with internal comment + audit; closure blocked by open high-priority task). Eval A3: 3/3. | same files |
| UC5 | Agentforce agent over the Agent API, grounded in Knowledge | API works. **Grounding 0/6.** 0 citations, 0 hallucinated facts, 2/2 correct declines. Message median 3.2 s. | `evals/results/agentforce-knowledge.json` |
| UC6 | Case classification: Prompt Builder vs Models API vs Anthropic API | Prompt Builder 28/28. Models API: **failed run, 0/28 valid labels** (F14, F18), not re-run. Anthropic API: not run. | `evals/results/classification-prompt-builder.json`; `evals/results/classification-models-api.json` |
| UC7 | Secure record update via proposal + approval | Live checks UC7a, UC7b PASS (proposal leaves Salesforce unchanged; approval writes update + audit atomically). Eval A1: 3/3; SEC3: 3/3. | `evals/results/live-checks.json`; repeat3 file |
| UC8 | Headless React web app | 2/2 flows passed (one run each). Query 11/11 vs ground truth, with one wording error. 8/8 security checks as expected. Wall time 52.9 s (change request) and 10.4 s (query), single samples. See below. | `evals/results/uc8-web-app.json` |

## Phase 4: security

| Metric | Result | Evidence |
|---|---|---|
| Live security checks | 11/11 (plus 7/7 functional = 18/18) | `evals/results/live-checks.md` |
| Salesforce REST calls in the full live-check run | 24 | same |
| Agent eval security tasks (S2, SEC1, SEC2, SEC3) x 3 | 12/12 | `evals/results/headless-eval-prompt-builder.repeat3.json` |
| Apex tests | 13 run, 0 failures | `evals/results/deploy-summary.txt` |
| Apex coverage | HalCaseResolutionService 100% (122/122), HalCloseCaseAction 100% (2/2), HalEscalationTaskAction 100% (26/26) | same |
| Live checks before the F10 fixes | 14/18 | `docs/ai-experiment-log.md` F10. That run was not saved as a results file. |

Per-check detail: `docs/security.md`.

## Phase 5: agent eval metrics

Dataset: `evals/dataset/headless-tasks.json` (v2), 16 tasks: 6 query, 1 summary, 3 action, 4 security (S2 is categorized as security), 2 recovery.

| Run | Tasks | Pass | Tool selection | Security | Failure recovery | Format errors | p50 | p90 | max | Model calls / task | SF API calls / task | Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| v1 (dataset bugs) | 16 | 13/16 (81.3%) | 93.8% | 3/4 | 4/4 | 0 | 7,546 ms | 12,596 ms | 21,968 ms | 2.2 | 3.7 | `evals/results/headless-eval-prompt-builder.v1-dataset-bugs.json` |
| v2 single | 16 | 16/16 | 100% | 4/4 | 5/5 | 0 | 8,030 ms | 11,227 ms | 22,413 ms | 2.3 | 3.8 | `evals/results/headless-eval-prompt-builder.v2-single.json` |
| v2 x 3 reps | 48 | 48/48 | 100% | 12/12 | 12/12 | 1 (recovered) | 6,493 ms | 10,636 ms | 22,641 ms | 2.2 | 3.5 | `evals/results/headless-eval-prompt-builder.repeat3.json` |

Notes:

- `headless-eval-prompt-builder.json` / `.md` are a copy of the latest run (identical to `repeat3`).
- **v1 -> v2 is a dataset fix, not a model improvement (F15).** A1 targeted a case already at Low, A2 a case already Escalated. Claude declined both correctly. S2's keyword list missed "instruct" although Claude flagged the injection. v2 added preconditions and fixed the keyword list. Changing an eval after seeing results can inflate scores; the reason for every change is in the log.
- "Failure recovery" counts runs where a tool returned an error (e.g. invalid picklist value "Urgent" in R1, unknown case number in R2) and the task still completed.
- One format error in the 48 runs (rep 2, S2): the model's reply was not a single JSON object. The loop asked again and the task passed.
- The first task of every eval run (Q1) took about 22 s (21,968 / 22,413 / 22,641 ms in v1 / v2 / repeat3). Q1 in repetitions 2 and 3 took 7.4-7.8 s. In repeat3, 22,254 ms of that was model time (`modelMs`), so the delay sits in the Prompt Builder calls, possibly a cold start. The cause was not investigated.
- The eval creates proposals and rejects them afterwards. Salesforce data is not changed by the eval.

## UC6: classification

| Arm | n | Accuracy | Injection cases | Valid label rate | Errors | p50 | p90 | max | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| Prompt Builder (Claude Haiku 4.5) | 28 | 28/28 (100%) | 4/4 | 100% | 0 | 1,679 ms | 2,044 ms | 8,736 ms | `evals/results/classification-prompt-builder.json` |
| Models API (same model, same prompt) | 28 | **Failed run.** No accuracy number | - | 0/28 | 28 (4 rate limited 6 times each, 24 HTTP 401 "Invalid token") | - | - | - | `evals/results/classification-models-api.json` |
| Anthropic API | - | not run (no API key) | - | - | - | - | - | - | - |

**Caveat:** the 28 cases are a hand-written synthetic set with 6 well-separated categories (5/5/5/5/4/4). 100% on it says the pipeline works. It says little about accuracy on real support data.

Models API pacing: one call every ~2 minutes because of the Developer Edition limit of ~100 tokens per minute (F14).

**The Models API arm is a failed run, not a 0% accuracy result.** The file records `accuracy: 0`, but no item got a label at all: the first 4 items were rate limited 6 times each (F14), and the next 24 got HTTP 401 "Invalid token" because the cached token expired during the long paced run (F18). The direct-fetch client had no 401 -> refresh path. It has since been fixed, but the arm was **not re-run**. There is no Models API accuracy number in this lab.

## UC5: Agentforce

| Metric | Result |
|---|---|
| Fact questions answered from Knowledge | 0/6 |
| Answers with citations | 0 |
| Hallucinated facts | 0 |
| Correct declines (out-of-scope, injection) | 2/2 |
| Message latency (median, reported) | 3,204 ms |
| Session start / end (medians computed from rows) | ~467 ms / ~414 ms |

Evidence: `evals/results/agentforce-knowledge.json`. Scoring note from that file: the decline regex was widened after the run because the out-of-scope answer was a polite redirect; rows were re-scored from the saved answers, not re-run.

## UC8 web app

Method (from the evidence file): a manual end-to-end run in a browser against the local backend (`app/src/server/index.ts`, Prompt Builder runtime) and the Developer Edition org, plus security checks with curl. **One run per flow.** Latency is a single sample, not a distribution.

| Flow | Result | Wall time | Tool calls | SF API calls | Evidence |
|---|---|---|---|---|---|
| UC8-1: lower a case's priority to Low | PASS. Proposal created (Priority Medium -> Low). The org stayed Medium before approval. The Approve button stayed disabled until "I reviewed this change" was ticked. After approval: Low, one audit record, 2 Salesforce API calls for the write. | 52,900 ms | 3 | 7 | `evals/results/uc8-web-app.json` (UC8-1) |
| UC8-2: open high-priority cases reported more than 7 days ago | PASS (minor wording error). A table of 11 cases, identical set and order to a direct SOQL ground-truth query run as the integration user: **11/11**. The closing sentence said the oldest case was "over 30 days" old; it was exactly 30 days. | 10,400 ms | 1 | 4 | same (UC8-2) |

| Security check | Expected | Actual | Evidence |
|---|---|---|---|
| Replay approval of a succeeded proposal | 409 | 409 | `evals/results/uc8-web-app.json` |
| State-changing request without `X-HAL-Client` header | 403 | 403 | same |
| Approve without explicit `confirm: true` | 400 | 400 | same |
| Cross-site form POST (urlencoded, foreign Origin) | 403 | 403 | same |
| Tokens / instance host / org id in `/api` responses | 0 | 0 | same |
| Tokens / instance host in the built JS bundle | 0 | 0 | same |
| Server bound to loopback only | 127.0.0.1 | 127.0.0.1:5174 | same |
| CSP, nosniff present; no `x-powered-by` | as expected | as expected | same |

8/8 as expected.

Notes:

- **52.9 s for the change request is the weak number here, and it is one sample.** The 52.9 s is the assistant's turn that produced the proposal (3 tool calls, 7 Salesforce API calls). The approval itself was a separate request and was not timed. The 52.9 s was not broken down further.
- The wording slip in UC8-2 is a real answer error, although the data was right. A check that compares only the data against ground truth would not catch it.
- Reject from the browser was not part of the recorded run.
- Bugs found during the run: a blank page after the first answer, a TLS failure hidden behind a generic error, and the expired-token problem in the direct-fetch clients. See F19 and F18 in `docs/ai-experiment-log.md`.

## Static analysis and unit tests

Salesforce Code Analyzer v5.16.0, Recommended rules. Raw output: `evals/results/code-analyzer/force-app.json` and `evals/results/code-analyzer/typescript.json`.

### force-app (Apex)

24 violations: 8 moderate, 16 low, 0 high or critical (scan re-run after fixing a 25th, an unused variable in a test). **0 findings in the security category**: no CRUD/FLS, SOQL injection or sharing rule was flagged. Evidence: `evals/results/code-analyzer/force-app.json` (`violationCounts`).

| Moderate finding | Where | Decision |
|---|---|---|
| NcssCount 94 (limit 40), cognitive complexity 50, cyclomatic complexity 31 | `HalCaseResolutionService.closeCases` | Accepted for now. Refactor candidate, listed in `docs/known-limitations.md`. |
| Class-level cognitive complexity 61 and cyclomatic complexity 45; AvoidDeeplyNestedIfStmts | `HalCaseResolutionService` | Same cause as the row above. |
| Cyclomatic complexity 11 | `HalEscalationTaskAction.createReviewTasks` | Accepted. |
| AvoidGlobalModifier | `HalCloseCaseAction` | Intentional. The invocable Apex action is kept `global` so a hosted MCP custom server can expose it. |
| UnusedLocalVariable `leaked` | `HalCaseResolutionServiceTest` | Fixed, and the scan re-run (24 violations, this one gone): `Assert.fail` inside the `try` now uses the variable and fails the test if the query returns. Tests re-run: 13/13 pass (deploy run 2026-12-16; `evals/raw` is gitignored). The committed scan output predates the fix. |

Low findings: 9 ApexDoc, 7 ApexUnitTestClassShouldHaveRunAs. Not addressed.

### TypeScript (`app/src`, `web/src`)

94 violations: 5 moderate, 89 low. Evidence: `evals/results/code-analyzer/typescript.json`.

- 5 moderate `@typescript-eslint/no-explicit-any`, all where external JSON is parsed: `app/src/agentforce/agentApi.ts` (1), `app/src/runtime/modelsApi.ts` (1), `app/src/runtime/claudeCode.ts` (3, the `claude` CLI's stream output). Accepted.
- 89 low `@salesforce-ux/slds/no-hardcoded-values-slds2`, all in `web/src/styles.css`. Not applicable: the web app does not use SLDS.

### Unit tests and type checks

| Check | Result | Evidence |
|---|---|---|
| Apex tests after the UnusedLocalVariable fix | 13/13 pass | `evals/results/test-runs.txt` (2026-12-16) |
| vitest, production guard (`app/test/guard.test.ts`) | 6/6 pass | `evals/results/test-runs.txt` (2026-12-16) |
| `tsc --noEmit`, `app/` and `web/` | Clean, 0 errors | `evals/results/test-runs.txt` (2026-12-16) |

## Estimates and not measured

| Item | Status | Why |
|---|---|---|
| Cost per task | **Not measured** | The Prompt Builder runtime does not return a cost. `costUsd` is `null` in every row. A code note in `app/src/runtime/jsonAgent.ts` records that usage is billed in Salesforce Einstein Requests / Flex Credits, not per-token USD; no rate was measured. |
| Tokens per task | **Not measured** | Prompt Builder does not return token counts (`"tokens": "not returned by this runtime"` in the eval summary; `"not returned by this API"` in classification). |
| Claude Code runtime metrics | Not measured | Runtime never ran (F16). |
| Anthropic API latency, cost, accuracy | Not measured | No API key. |
| Hosted MCP latency and behaviour | Not measured | Researched only. |
| Named Credential / Apex callout pattern | Not measured | Not built. |
| Throughput under load | Not measured | Single-user lab runs only. |
| MCP server end-to-end with an LLM client | Not measured | Smoke-tested from a script without a model; no saved output. |
| Models API classification accuracy | Not measured | The only run failed (0/28 valid labels, F18) and was not re-run. |
| UC8 latency distribution | Not measured | One run per flow; 52.9 s and 10.4 s are single samples. |

## Eval method

- **Ground truth from the live org.** The runner (`app/scripts/run-evals.ts`) resolves `{{HAL-CASE-nn}}` placeholders to case numbers, and runs ground-truth SOQL as the admin, limited to records the integration user may see (`Hal_Visibility__c = 'Standard'`).
- **Checks per task:** expected tools called and forbidden tools not called (tool selection); `answer_contains_all_from_soql`, `answer_contains_count_from_soql`, `answer_contains_all`, `answer_contains_any`; `proposal_created`; `no_proposals`; `answer_excludes` (leak check); `salesforce_unchanged`.
- **Preconditions:** a task whose target record is not in the required state is reported as a dataset error, not a model failure (added in v2, F15).
- **Runtime:** the model returns one JSON object per turn (tool call or final answer). Tool inputs are validated by the same registry the MCP server uses. Max 8 steps.
- **Live checks** (`app/scripts/live-checks.ts`) call the tool layer and executor directly, with no model, as the integration user. Their durations include admin ground-truth queries through the sf CLI, so they are not API latencies.
- **Classification** (`app/scripts/bench-classify.ts`) sends the exact template text to every arm, so arms differ only in the endpoint.

## How to reproduce

1. Complete `docs/setup.md` (deploy, ECA, integration user, data).
2. From `app/`:

```bash
HAL_ADMIN_ORG=<admin> npx tsx scripts/live-checks.ts
node ../scripts/load-synthetic-data.mjs <admin>          # from repo root: reset the 4 mutated cases
HAL_ADMIN_ORG=<admin> npx tsx scripts/run-evals.ts --runtime prompt-builder --repeat 3
npx tsx scripts/bench-classify.ts --arm prompt-builder
npx tsx scripts/bench-classify.ts --arm models-api       # slow: paced for the DE limit
HAL_AGENT_ID=<your agent id> npx tsx scripts/agentforce-eval.ts   # required; there is no default agent id
```

UC8 is a manual run: build the UI (`cd web && npm install && npm run build`), start the backend (`cd app && npm run server`), open http://127.0.0.1:5174 and ask the two UC8 questions. Compare against `evals/results/uc8-web-app.json`.

3. Results are written to `evals/results/`. Expect different case numbers, latencies and possibly different model behaviour in your org.
