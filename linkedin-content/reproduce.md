# Reproduce the claims in these posts

| Claim | Command | Where to look |
|---|---|---|
| Code Analyzer finds 1/10 (Recommended), 3/10 (all) | `sf code-analyzer run --workspace apps/order-pricing/force-app --rule-selector all --output-file experiments/results/static/code-analyzer-all.json` then `npm run score` | RESULTS.md §1 |
| FLS rule fires for `Database.query` but not `queryWithBinds(SYSTEM_MODE)` | see method in `experiments/results/static/query-api-check.json` | same file |
| Strict stub: 1/5 → 5/5 failing on LWC-01 | `node framework/jest/run-matrix.mjs --only-reference --force` | `experiments/results/jest-matrix/fixed+LWC-01__*.json` |
| Reference suite detects 10/10 | `npm run apex:prepare && npm run apex:deploy && npm run apex:matrix` + Jest matrix + `npm run score` | RESULTS.md §2 |
| Agentforce results | `agentforce/` steps in docs/setup.md §5 | `experiments/results/agentforce/` |
| Golden data: SHIPPED discount 11/15 | `npm run golden -- --label shipped` | `experiments/results/golden/shipped.json` |
| "No local changes to deploy" from a git-ignored folder | put an SFDX project under a git-ignored path and run `sf project deploy start --source-dir force-app --dry-run` | docs/experiment-log.md row 1 |

You need your own Developer Edition org for anything that touches an org. See docs/setup.md.
