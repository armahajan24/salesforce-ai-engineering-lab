# Setup and reproduction

## Prerequisites

- Node 22 LTS or newer (tested on 23.6; CI uses 22. The sf CLI crashed on Node 20.20), Java 17+ for Code Analyzer (tested on 23)
- Salesforce CLI (tested on 2.159) with `code-analyzer` (5.16) and `agent` (2.4) plugins
- Claude Code CLI, **logged in** (`claude auth status` must say `"loggedIn": true`), for the
  generation and groundedness runs only
- A Salesforce org **you own** that is safe to deploy to: a personal Developer Edition or a scratch
  org. Never a production org or anyone else's sandbox. Agentforce tests also need Agentforce enabled.

## 1. Install and run what needs no org

```bash
npm ci
npm test                 # framework unit tests + strict stub tests + harness self-check
npm run validate:manifest
npm run lint:flow        # exits 1: the shipped flow has the planted defect
```

## 2. Point the framework at your org

The harness refuses every alias except `LinkedinOrg` (the author's own Developer Edition org).
For your own org:

```bash
sf org login web --alias my-dev-org
export TF_TARGET_ORG=my-dev-org TF_ALLOW_OTHER_ORG=1      # PowerShell: $env:TF_TARGET_ORG='my-dev-org'; $env:TF_ALLOW_OTHER_ORG='1'
```

Every component is prefixed `TF_`/`Tf`. All data created by tests is rolled back; the only
persistent records are the optional E2E seed rows (`TF-E2E-*`, `TF_Synthetic__c = true`).

## 3. Deploy the app and validate the harness

```bash
sf project deploy start --source-dir apps/order-pricing/force-app --target-org $TF_TARGET_ORG
npm run apex:prepare && npm run apex:deploy      # reference suite only, at this point
npm run apex:matrix                               # SHIPPED, FIXED and 8 single-fault variants
node framework/jest/run-matrix.mjs --only-reference
npm run mutants
npm run score
```

Expected: the reference suite passes on FIXED and fails on every single-fault variant
(`experiments/results/RESULTS.md` section 2 shows 10/10).

## 4. Run the generation experiment

```bash
claude auth status                                # must be logged in
node experiments/run-experiment.mjs --probe       # checks each condition sees only its own tools
node experiments/run-experiment.mjs --runs A1,B1,C1,A2,B2,C2,A3,B3,C3,A4,B4,C4 --parallel 3
```

Each run gets a fresh workspace in `%TEMP%/tf-work/runs/<id>` with only the app and
`REQUIREMENTS.md`. Raw output lands in `experiments/runs/<id>/` (`claude-result.json`,
`run-meta.json`, `generated/`).

The runner checks `claude auth status` first. If the CLI is not logged in it runs nothing, spends
nothing, exits with code 3 and records each requested run as `not-run` in
`experiments/results/generation-runs-status.json`. If a run's output is an auth failure
("Not logged in", "Invalid API key", ...), it is recorded as `blocked-auth`, gets no
`experiments/runs/<id>/` folder and is never scored. Only `completed` runs are scored.

Then execute and score:

```bash
npm run apex:prepare && npm run apex:deploy
node framework/apex/run-matrix.mjs --force --mutants --coverage-per-run --restore-shipped
node framework/jest/run-matrix.mjs --force --mutants
node experiments/run-experiment.mjs --qa Q1,Q2,Q3 && node evals/groundedness/score-qa.mjs
npm run score
```

## 5. Golden datasets, contract tests, Agentforce

```bash
npm run golden -- --label shipped                 # anonymous Apex, nothing persisted
TF_ORG_TESTS=1 npm run test:org                   # read-only SOQL checks

cd agentforce
sf agent generate agent-spec --target-org $TF_TARGET_ORG --type internal --role "..." --company-name "TF Synthetic Co" --company-description "..." --max-topics 2 --output-file specs/tfOrderAssistantSpec.yaml
sf agent create --spec specs/tfOrderAssistantSpec.yaml --name "TF Order Assistant" --api-name TF_Order_Assistant --target-org $TF_TARGET_ORG
sf agent activate --api-name TF_Order_Assistant --target-org $TF_TARGET_ORG
# edit expectedTopic values in specs/tfOrderAssistantTests.yaml to your generated topic names
sf agent test create --spec specs/tfOrderAssistantTests.yaml --api-name TF_Order_Assistant_Tests --target-org $TF_TARGET_ORG
sf agent test run --api-name TF_Order_Assistant_Tests --target-org $TF_TARGET_ORG --wait 14 --result-format json --json > ../experiments/results/agentforce/run-N.json
cd .. && node evals/agentforce/check-responses.mjs experiments/results/agentforce/run-N.json
```

## 6. Browser E2E (optional, manual sign-in)

The E2E tests never handle credentials. You sign in once yourself and save a browser session:

```bash
npx playwright install chrome                     # or use your installed Chrome (channel: chrome)
sf project deploy start --source-dir e2e/force-app --target-org $TF_TARGET_ORG
node e2e/seed.mjs                                 # 3 synthetic orders
npx playwright codegen --channel chrome --save-storage=playwright/.auth/org.json https://<your-domain>.lightning.force.com
# sign in in the window that opens, then close it
TF_E2E_BASE_URL=https://<your-domain>.lightning.force.com TF_E2E_STORAGE=playwright/.auth/org.json npm run test:e2e
node e2e/seed.mjs --clean
```

`playwright/.auth/` is git-ignored. Delete it when you are done.

## 7. CI

`.github/workflows/ci.yml` runs unit tests, the strict-stub tests, the harness self-check, a
re-score of the committed raw results (must not change anything) and Code Analyzer on every push.
The org job runs only on manual dispatch and needs a `SFDX_AUTH_URL` secret for an org you own
(placeholder only; nothing is configured in this repo).
