# Reproduce every claim in these posts

The toolkit is part of the public lab repository.

```bash
git clone https://github.com/armahajan24/salesforce-ai-engineering-lab && cd salesforce-ai-engineering-lab/packages/engineering-toolkit
npm test                                                       # 99 tests
claude plugin validate . && claude plugin validate plugins/sf-ai-toolkit
node plugins/sf-ai-toolkit/bin/sfai-scan.js validation/defective-project/force-app   # 3 HIGH
node plugins/sf-ai-toolkit/bin/sfai-scan.js validation/sample-project/force-app      # 0 findings
```

With your own Developer Edition org (put its alias in `validation/*/.sfai.json` first):

```bash
cd validation/defective-project
sf project deploy validate --source-dir force-app --test-level RunSpecifiedTests \
  --tests TkContactRollupServiceTest --target-org <alias> --wait 20 --json   # expect LimitException: 101 SOQL
cd ../sample-project
sf project deploy validate --source-dir force-app --test-level RunSpecifiedTests \
  --tests TkContactRollupServiceTest --target-org <alias> --wait 20 --json   # expect 3/3 pass
```

Code Analyzer comparison:

```bash
sf code-analyzer run --workspace tests/fixtures --rule-selector Recommended \
  --output-file validation/evidence/code-analyzer-fixtures.json
node validation/compare-code-analyzer.js
```

Benchmark: see `benchmarks/README.md` (needs a logged-in `claude` CLI; about 24 runs).
