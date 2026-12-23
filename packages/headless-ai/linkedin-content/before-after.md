# Before and after (measured)

Every row comes from a file in the repo. "Before" values that were not saved as a result file are marked.

| What | Before | After | What changed | Evidence |
|---|---|---|---|---|
| Live functional + security checks (integration user) | 14/18 (4 failed) | 18/18 | Fixes for the Integration license gap and the Flow partial commit (F10) | Before: `docs/ai-experiment-log.md` F10 (that run was not saved as a results file). After: `evals/results/live-checks.md` |
| Agent eval, single run | 13/16 (81.3%), security 3/4 | 16/16, security 4/4 | Eval dataset bugs fixed: preconditions + keyword list. No product or prompt change for this step (F15) | `evals/results/headless-eval-prompt-builder.v1-dataset-bugs.md` -> `evals/results/headless-eval-prompt-builder.v2-single.md` |
| Agent eval, repeated | 16/16 (1 run) | 48/48 (3 runs), security 12/12 | Repetition, same dataset | `evals/results/headless-eval-prompt-builder.repeat3.md` |
| Agent eval p50 latency | 7,546 ms (v1) / 8,030 ms (v2) | 6,493 ms (repeat3) | Not a tuning result. Run-to-run variation; no change was made to speed it up | same three files |
| Agentforce Knowledge grounding | 0/6 | 0/6 | Nothing. Not resolved (F17) | `evals/results/agentforce-knowledge.json` |
| Production guard behaviour when Organization cannot be read | Failed open after the first error | Refuses every call | Guard passes only on a positive non-production signal (F8) | `docs/ai-experiment-log.md` F8; `app/src/salesforce/client.ts`; `app/test/guard.test.ts` (6/6 passed locally on 16 December 2026; run output not saved) |
| Escalation Flow when task creation fails | Case update committed, no task (partial write) | Whole transaction rolls back | Fault connectors removed from write steps; task created by `HalEscalationTaskAction` (F10) | `docs/ai-experiment-log.md` F10; live check UC3 in `evals/results/live-checks.json` |
| Agent runtime on the Models API (Developer Edition) | ~2,000-token prompt rejected (HTTP 429, ~100 tokens/min) | Agent loop moved to Prompt Builder: 48/48 tasks completed | Endpoint change, not a limit change (F14) | `docs/ai-experiment-log.md` F14; repeat3 file |
| Prompt Builder over REST as integration user | "No active template version", then 403 FUNCTIONALITY_NOT_ENABLED | Classification 28/28; agent turns working | Version identifier pinned; PSL + permission set assigned (F13) | `docs/ai-experiment-log.md` F13; `evals/results/classification-prompt-builder.json` |

## How to talk about these

- The eval jump from 13/16 to 16/16 is a **test fix**, not a model improvement. Say that every time.
- 0/6 stays 0/6. Do not frame "0 hallucinated facts" as a win that cancels it. Both are true.
- 48/48 is on 16 tasks and synthetic data. It shows the pattern works in one org. It is not a general accuracy claim.
- The p50 change between runs is noise from the point of view of this project. Do not present it as an optimization.
