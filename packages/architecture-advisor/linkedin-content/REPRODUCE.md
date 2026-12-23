# Reproduce the numbers in these posts

Requires Node 20+. No Salesforce org or Claude login needed for steps 1-4.

```bash
git clone https://github.com/armahajan24/salesforce-ai-engineering-lab
cd salesforce-ai-engineering-lab/packages/architecture-advisor
npm test                                   # 1. validator, inventory, read-only policy, hook
node scripts/reevaluate-all.mjs            # 2. re-score all 14 stored designs
node scripts/summarize-runs.mjs            # 3. regenerates experiments/RESULTS.md
node scripts/compare-fixtures.mjs REQ-001  # 4. two-org comparison
```

| Post claim | Where it comes from |
|---|---|
| 234 existing claims, 0 hallucinated | `experiments/RESULTS.md` |
| 8 re-created components, 0% impact recall without metadata | `experiments/runs/r07..r10*/validation.md` |
| 100% impact recall, REQ-001 grounded | `experiments/runs/r01..r06*/validation.md` |
| 5 of 11 validator false positives | `experiments/validator-v1/`, `docs/EXPERIMENT-LOG.md` #8 |
| Invented reason | `experiments/runs/r04-req001-flow-grounded/design.md`, EXPERIMENT-LOG #11 |
| Apex 3/3 vs hybrid 3/3 | `experiments/COMPARISON-REQ-001.md` |
| Not-logged-in run | `experiments/failed/f02-cli-not-logged-in/` |
| Read-only guard | `test/hook.test.mjs`, `test/readonly-policy.test.mjs` |

New designs need a logged-in Claude Code CLI: see `docs/SETUP.md`. Your numbers will differ: model output
is not deterministic, and the recorded runs used the subagent harness (see `docs/ACTUAL-RESULTS.md`).
