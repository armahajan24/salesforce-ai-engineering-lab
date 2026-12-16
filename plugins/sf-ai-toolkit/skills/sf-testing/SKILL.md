---
name: sf-testing
description: Design and write Salesforce tests that verify behaviour, not just coverage - Apex unit tests with @TestSetup data factories, Assert class, bulk (200 records), negative and permission (System.runAs) cases, Test.startTest/stopTest for async, HttpCalloutMock; Flow tests; LWC Jest. Use for "write tests for X", "raise coverage", "test class", failing tests, coverage analysis.
---

# Salesforce testing

Coverage is a deployment gate (75% org-wide, every trigger covered), not the goal.
A test that asserts nothing is flagged HIGH by the analyzer (`test-without-assertions`).

## Every Apex test class

- `@isTest private class <Class>Test` next to the class it tests (naming lets
  `sfai-preflight` compute `RunSpecifiedTests` automatically).
- Data from `@TestSetup` + a factory; synthetic names prefixed so they are recognisable.
  **Never `SeeAllData=true`.** Never hardcoded Ids.
- Use `Assert.areEqual(expected, actual, 'message')` / `Assert.isTrue` with messages.
- Cover four paths per public method:
  1. **Positive**: the happy path produces the expected records/values.
  2. **Negative**: invalid input raises the expected exception / `addError` message.
  3. **Bulk**: 200 records through the trigger or service in one transaction.
     This is the test that proves the code is bulkified.
  4. **Security**: `System.runAs(user)` with a minimal-permission user shows that
     `WITH USER_MODE` or sharing restricts access as intended.
- Async: wrap in `Test.startTest()` / `Test.stopTest()` so queueables/batches/futures run.
- Callouts: `Test.setMock(HttpCalloutMock.class, new MyMock())`; never hit a real endpoint.

## Running tests safely

Run only *your* tests, always with an explicit org:

```bash
sf apex run test --tests MyServiceTest --test-level RunSpecifiedTests \
  --code-coverage --result-format human --wait 10 --target-org <alias>
```

`RunLocalTests` / `RunAllTestsInOrg` run other teams' tests on shared orgs. The org-guard
hook can block them per project (`blockRunAllTests` in `.sfai.json`).

## Reporting

Report what ran and the real numbers from the CLI output (pass/fail counts, coverage %).
If tests were not run, say so. Never estimate coverage.

## Flow and LWC

Flow testing: see the `sf-flow` skill (`testing/flow-testing.md`). LWC Jest: see `sf-lwc`.
