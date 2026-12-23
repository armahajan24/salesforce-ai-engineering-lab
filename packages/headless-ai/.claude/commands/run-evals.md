---
description: Run the headless assistant eval (16 tasks) through a runtime and summarize the results
argument-hint: <admin-alias> [repeat=1] [runtime=prompt-builder]
---

Run the Headless AI Lab agent eval against the lab Developer Edition org only.

Arguments: `$ARGUMENTS` = admin alias, then optional repeat count (default 1), then optional runtime (default `prompt-builder`). If the admin alias is missing, stop and ask. Never use the CLI default org.

Runtimes:
- `prompt-builder` (default): Claude via the `Hal_Assistant_Turn` template. Verified.
- `models-api`: Developer Edition limit ~100 tokens/min (F14). Expect 429s; do not use for the agent loop in DE.
- `claude-code`: not verified (F16). It will not start inside a Claude Code session. Do not try to bypass the guard.

Steps:

1. From `app/`:
   `HAL_SF_ORG=HalIntegration HAL_ADMIN_ORG=<admin> npx tsx scripts/run-evals.ts --runtime <runtime> --repeat <n>`
   Use `--only Q1,A1` to run a subset.
2. The run rejects every proposal it created. It does not change Salesforce data.
3. Report from the summary in `evals/results/headless-eval-<runtime>.json`: tasks, pass rate, tool selection, security, failure recovery, format errors, p50/p90/max latency, model calls and Salesforce API calls per task. Tokens and cost are not returned by Prompt Builder; say "not measured".
4. For each failed task, read the row: tools called, failed checks, answer. Decide whether it is a model failure, a tool failure, or a dataset/scoring bug (see F15). Dataset precondition failures are reported as dataset errors.
5. If you change the dataset or scoring after seeing results, keep the old results file with a suffix and log the change with the `salesforce-ai-experiment-log` skill.
6. Compare with the committed baseline: 48/48, security 12/12, p50 6,493 ms (`evals/results/headless-eval-prompt-builder.repeat3.md`).
