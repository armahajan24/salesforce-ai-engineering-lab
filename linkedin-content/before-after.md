# Before / after (measured pairs only)

Each row is a pair of real measurements from this repo. There are no projected or estimated rows.

| what | before | after | evidence |
|---|---|---|---|
| Same Apex service, 200-record test, real org | SOQL + DML in loop: compiles, test fails `Too many SOQL queries: 101` | aggregate query + one DML: 3/3 tests pass, 14/14 lines covered, deployed | validation/evidence/raw/validate-*.json, deploy-sample-project.json |
| Analyzer on that service | 3 HIGH, 1 MEDIUM, 1 LOW | 0 findings | `node plugins/sf-ai-toolkit/bin/sfai-scan.js validation/*/force-app` |
| Ported Flow analyzer suite on Windows | 26/27 pass | 27/27 pass (CRLF fix) | docs/AI-EXPERIMENT-LOG.md #2 |
| Org guard hook (real process) | allowed every `sf` command (regex bug) | blocks wrong org / missing `--target-org` / RunLocalTests | docs/AI-EXPERIMENT-LOG.md #6, tests/hooks |
| Benchmark T3 hidden acceptance test | unfixed starter: 0/2 | reference fix: 2/2 | benchmarks/results/reference-scores.json |
| Code Analyzer overlap claim | 32/45 (same-line hits, inflated) | 25/45 (equivalent rule) | validation/evidence/code-analyzer-comparison.md |

**Not included on purpose:** "generic Claude vs toolkit" numbers. The benchmark hasn't run yet
(see docs/RESULTS.md). This table gets a row only after it has.
