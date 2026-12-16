---
description: Run the 18 live functional and security checks as the integration user, then reset the synthetic data
argument-hint: <admin-alias>
---

Run the Headless AI Lab live checks against the lab Developer Edition org only.

Admin alias: `$ARGUMENTS`. If it is empty, stop and ask for it. Never use the CLI default org and never a production org.

Steps:

1. Confirm the integration user alias works without changing anything:
   `sf org display --target-org HalIntegration --json` (do not print the access token).
2. From `app/`, run:
   `HAL_SF_ORG=HalIntegration HAL_ADMIN_ORG=$ARGUMENTS npx tsx scripts/live-checks.ts`
3. Read `evals/results/live-checks.md` and report: passed/total, the Salesforce REST call count, and any FAIL rows with their `detail` from `evals/results/live-checks.json`.
4. The checks mutate synthetic cases HAL-CASE-02/05/07/11. Reset them from the repo root:
   `node scripts/load-synthetic-data.mjs $ARGUMENTS`
5. If any check failed, do not change the check to make it pass. Find the root cause. If the cause is an AI assumption or a wrong test, add a row with the `salesforce-ai-experiment-log` skill.
6. Before reporting, confirm the results files contain no instance URLs, usernames or full record IDs (IDs should look like `500<id>`).

Previous committed result: 18/18 (`evals/results/live-checks.md`).
