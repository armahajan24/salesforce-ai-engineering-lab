# Reproducible examples

Every example runs from a clean clone with Node only, unless marked.

## 1. Catch planted hallucinations (no model, no org)

```bash
node scripts/validate-design.mjs test/designs/apex-hallucinated.md \
  --source fixtures/apex-heavy-org --other flow-heavy-org=fixtures/flow-heavy-org
```

Expected (also asserted by `test/validate.test.mjs`): 5 of 7 "existing" claims HALLUCINATED, two of them
flagged "exists in flow-heavy-org"; `Integration_Log__c` CONFLICT_ALREADY_EXISTS; `Case.Is_Escalated__c`
NEW_POSSIBLE_DUPLICATE of `Case.Escalated__c`; `Ghost__c.Name__c` NEW_ON_UNKNOWN_PARENT; ERD entity
`SLA_Breach__c` unverified.

## 2. A clean design passes, and fails CI if it does not

```bash
node scripts/validate-design.mjs test/designs/apex-clean.md --source fixtures/apex-heavy-org --fail-on-hallucination; echo $?
```

Exit code 0. Edit one `existing` component name in the manifest and run again: exit code 1.

## 3. Same validator, real model output

```bash
node scripts/validate-design.mjs experiments/runs/r01-req001-apex-grounded/design.md --source fixtures/apex-heavy-org
node scripts/validate-design.mjs experiments/runs/r08-req001-apex-ungrounded/design.md --source fixtures/apex-heavy-org
```

r01 (grounded): 26 existing claims verified, impact recall 7/7.
r08 (ungrounded): 13 existing claims verified (all standard objects and fields), 3 conflicts (`Case.Escalated__c`,
`Case.Escalation_Reason__c`, `Ops_Webhook` declared new although they exist), impact recall 0/15.

## 4. Same requirement, two architectures

```bash
node scripts/compare-fixtures.mjs REQ-001
```

Reads the stored designs, prints automation choice vs baseline, components reused by every run, and
run-to-run stability. Output committed as `experiments/COMPARISON-REQ-001.md`.

## 5. Re-score everything after changing the validator

```bash
node scripts/reevaluate-all.mjs && node scripts/summarize-runs.mjs
```

Designs never change; only scores do. `experiments/validator-v1/` keeps the first validator's output for
four runs so the effect of the fixes in EXPERIMENT-LOG #8 can be checked.

## 6. New run (needs a logged-in Claude Code CLI)

```bash
node scripts/advise.mjs --requirement requirements/REQ-002-tier-sync-to-erp.md \
  --target fixtures/flow-heavy-org --mode grounded --run-id my-r01 \
  --other apex-heavy-org=fixtures/apex-heavy-org --model sonnet
```

## 7. Your own org (needs `sf` and an approved Developer Edition alias)

See SETUP section 5. Then try the guard:

```bash
ADVISOR_APPROVED_ORGS=my-dev-org node -e "import('./src/lib/readonly-policy.mjs').then(p => console.log(p.checkShellCommand('sf project deploy start --target-org my-dev-org', ['my-dev-org'])))"
```

`allowed: false`, reason: not on the read-only allowlist.
