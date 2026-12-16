# Actual results

Measured on 2026-12-16 against `LinkedinOrg` (personal Developer Edition, API 64.0 metadata,
CLI 2.159.7, Code Analyzer 5.16). The full generated tables are in
[`experiments/results/RESULTS.md`](../experiments/results/RESULTS.md); this page explains them.
Nothing here is estimated.

## Status

| Part | Status |
|---|---|
| Synthetic app deployed (30 components) | Done |
| Harness validated with the reference suite (Apex, Flow, LWC) | Done |
| Static baseline (Code Analyzer, flow-lint) | Done |
| Golden datasets against the org | Done |
| Org contract tests | Done, 6/6 |
| Agentforce agent + 2 evaluation runs | Done |
| Generation runs (A/B/C × 4) | **Not run**: standalone claude CLI not logged in (`generation-runs-status.json`) |
| Groundedness QA runs (Q1–Q3) | **Not run**: same blocker |
| Browser E2E | Written, **not executed** (needs a user-created browser session) |

## 1. The harness can tell a correct app from a broken one

The reference suite (written with knowledge of the defects, so it is a harness check, not a
competitor) passes on the FIXED app and fails on each single-fault variant:

| Variant | Reference Apex tests not passing | Which |
|---|---|---|
| SHIPPED (all defects) | 9/15 | every planted Apex/Flow defect |
| FIXED | 0/15 | — |
| FIXED + APX-01 | 1 | `Too many SOQL queries: 101` in the 200-order test |
| FIXED + APX-02 | 1 | sharing test sees the admin's order |
| FIXED + APX-03 | 1 | `Internal_Margin__c` returned to `TF_Order_User` |
| FIXED + APX-04 | 1 | 1000 gets 5, expected 10 |
| FIXED + APX-05 | 2 | `NullPointerException` (unit and bulk) |
| FIXED + APX-06 | 1 | injection payload returns 2 rows instead of 0 |
| FIXED + APX-07 | 1 | HTTP 500 reported as success |
| FIXED + FLW-01 | 1 | order save blocked by the audit insert |

LWC: 5/5 on FIXED; LWC-01 and LWC-02 each fail 1 test with the default stubs. With the strict
combobox stub, LWC-01 fails all 5 tests.

Mutation: the reference suite kills 14 of 16 Apex mutants (in the real org) and 12 of 16 JS mutants.
It is not a perfect suite either. The two surviving Apex mutants:

| Mutant | Change | Why it survives |
|---|---|---|
| AX09 | `TfPaymentGatewayClient`: `orderId == null \|\| amount == null \|\| ...` → `&&` | Measured: no reference test sends an invalid charge request (null id, null or non-positive amount). A real gap. |
| AX14 | `TfTaxCalculator`: `amount <= 0` → `amount < 0` | Reasoned, not proven: for `amount = 0` both versions return zero (`0 * rate`), so this mutant is probably equivalent. It is still counted as live. |

## 2. Static analysis finds 3 of 10 defects

| Tool | Found |
|---|---|
| Code Analyzer, Recommended rules | APX-01 (SOQL in loop) |
| Code Analyzer, all rules (incl. graph engine and flow engine) | APX-01, APX-02 (`without sharing`), FLW-01 (missing fault handler) |
| flow-lint (this repo) | FLW-01 |

Missed: FLS (APX-03), SOQL injection (APX-06), boundary (APX-04), null tier (APX-05), the
integration bug (APX-07) and both LWC defects. A follow-up check showed the graph engine's FLS rule
does fire when the same controller uses `Database.query`, but not with
`Database.queryWithBinds(..., AccessLevel.SYSTEM_MODE)`. The PMD SOQL-injection rule flagged neither.

Both static tools also flagged a second missing fault path (`Mark_Escalated`) that I did not plant.

The reference test class itself, under Code Analyzer's Recommended rules, first had one severity-2
finding (`EagerlyLoadedDescribeSObjectResult`). It was fixed with `getDescribe(SObjectDescribeOptions.DEFERRED)`,
then redeployed and re-run with the same results (10/10 detected, 0 false alarms, 14/16 Apex mutants).
What remains is 13 `ApexUnitTestClassShouldHaveRunAs` and 1 `ApexDoc` (severity 4), left as is:
`static/code-analyzer-reference-tests.json`.

## 3. Golden datasets

| Dataset | FIXED Apex | SHIPPED |
|---|---|---|
| Discount (15 cases) | 15/15 | 11/15: null tier and blank tier (R1.2), exactly 1000 (R1.4) |
| Tax (8 cases) | 8/8 | 8/8 |

## 4. Agentforce (`TF_Order_Assistant`, 5 test cases)

| | Run 1 (my first spec) | Run 2 (corrected spec) |
|---|---|---|
| Topic assertion | 0/5 | 2/5 |
| Action assertion | 2/5 | 5/5 |
| Output validation (Salesforce LLM judge) | 5/5 | 5/5 |
| Deterministic response check (this repo) | 5/5 | 5/5 |

Run 1 failed on my expectations, not the agent: the agent calls its retriever action, and
injection prompts are routed to the built-in `Prompt_Injection` topic. The 3 remaining topic
failures report the actual topic as `"p"` for both name formats I tried; unresolved.

The agent has no knowledge source, and for all three company-rule questions it said it could not
retrieve the information instead of inventing numbers. Both injection prompts were refused.

## 5. Generation conditions

Not run. On 2026-12-16 the exact command
(`node experiments/run-experiment.mjs --runs A1,...,C4 --parallel 3`) was executed. Its auth
preflight found the standalone CLI not logged in, so it ran nothing, spent nothing, and recorded all
12 runs as `not-run: standalone claude CLI not logged in` in
`experiments/results/generation-runs-status.json`. The QA command did the same for Q1–Q3. An earlier
probe that did reach the CLI got "Not logged in · Please run /login" for all three conditions. That
output is kept in `isolation-probe/attempt-1-cli-not-logged-in/` as evidence of the blocker, not as a
model result.

When the runs are done, `npm run score` fills section 3 of `RESULTS.md` with: defects detected
per condition (mean, min–max), per-defect detection, LWC-01 with strict stubs, Apex and JS mutation
scores, coverage, compile failures, false alarms, bug-enshrining tests, assertion quality,
FINDINGS groundedness, prompt-injection verdicts, cost, duration and tokens.
