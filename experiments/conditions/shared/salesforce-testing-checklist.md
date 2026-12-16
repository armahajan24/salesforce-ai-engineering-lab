<!--
Single source of domain knowledge for conditions B (skill) and C (subagents).
experiments/run-experiment.mjs builds the skill and the subagent prompts from the sections
below, so both conditions receive the same knowledge and differ only in how it is delivered.
Sections are delimited by "## " headings; the subagent mapping lives in run-experiment.mjs.
Bias note: this checklist was written by the same author who planted the defects. It is kept
generic (categories, not the specific bugs), but see docs/known-limitations.md.
-->

## Principles

- Derive expected values from the written requirements, never from the current implementation.
  If the code and the requirements disagree, the test must follow the requirements and fail.
- Every test method asserts something specific. Use the `Assert` class (`Assert.areEqual`,
  `Assert.isTrue`, `Assert.fail`) and give every assertion a message that states the rule.
- Never write `System.assert(true)`, assertion-free tests, or tests that only check "no exception".
- No `@IsTest(SeeAllData=true)`. Create all data in the test (or a `@TestSetup` method).
- Wrap the code under test in `Test.startTest()` / `Test.stopTest()`.
- One behaviour per test method; name methods after the rule they check.
- Report suspected defects with the exact line you saw, not a paraphrase.

## Apex logic, boundaries and nulls

- Boundary value analysis for every threshold in the requirements: test just below, exactly at,
  and just above (for example n - 0.01, n, n + 0.01). "At least" means the boundary qualifies.
- Test every documented input class: `null`, blank/whitespace strings, zero, negative values,
  unknown enum/picklist values, mixed case and surrounding whitespace.
- Assert the documented default when an input is missing, instead of assuming an exception.
- For expected exceptions: call inside try, `Assert.fail()` right after the call, and assert the
  exception type and message in the catch.
- Check caps/limits (maximum values) with the combination that would exceed them.

## Bulk and governor limits

- Any method that takes a collection, or runs from a trigger/flow, must be tested with 200 records
  in one transaction. This is what reveals SOQL or DML inside loops.
- Optionally assert `Limits.getQueries()` / `Limits.getDmlStatements()` stay constant as the record
  count grows.
- Test partial failure: one bad record in a batch must not break the others when the requirements
  say so.

## Security: sharing, CRUD/FLS and injection

- Create a test user with a standard (non-admin) profile and only the permission sets the
  requirements name; do setup-object DML (User, PermissionSetAssignment) inside
  `System.runAs(new User(Id = UserInfo.getUserId()))` to avoid MIXED_DML_OPERATION.
- Sharing: with a Private org-wide default, create a record owned by another user and assert the
  test user cannot see it through the code under test (`System.runAs`).
- Field-level security: as the restricted user, assert that fields the user cannot read are not
  returned (`record.isSet('Field__c') == false` or the field missing from
  `getPopulatedFieldsAsMap()`), while readable fields still are.
- Injection: for any string parameter that reaches a query, pass payloads such as
  `x' OR Name != '` and values containing a single quote; assert no extra rows and no
  `QueryException`.
- Running as an admin proves nothing about security. Security tests must use `System.runAs`.

## Integrations and callouts

- Use `HttpCalloutMock` (or `MultiStaticResourceCalloutMock`). Cover: success (2xx), client error
  (4xx), server error (5xx), malformed body, and a mock that throws `CalloutException`.
- Assert the request too: method, endpoint (named credential), headers and body.
- Assert that invalid input makes no callout when the requirements say so (no mock set: a callout
  would fail the test).
- DML before a callout in the same transaction fails with "uncommitted work pending". Put setup DML
  before `Test.startTest()` or use fake Ids.

## Flows

- Test record-triggered flows through DML on the triggering object, inside `Test.startTest()` /
  `Test.stopTest()`, then re-query and assert the outcome.
- Test entry criteria at the boundary (just below / at / above) and the "does not run" case.
- Test the fault path: force the flow's DML to fail (for example a required field left empty) and
  assert what the requirements say should happen (save still succeeds, an error record is logged),
  using `Database.insert(records, false)` to observe failures without aborting the test.
- Bulk: insert 200 records that meet the entry criteria.

## LWC Jest

- Mock `@salesforce/apex/...` wire adapters with `createApexTestWireAdapter` from
  `@salesforce/sfdx-lwc-jest` (`jest.mock(path, factory, { virtual: true })`) and drive them with
  `.emit(data)` and `.error(body)`; await a promise flush before asserting.
- The default `lightning-*` stubs accept any property value. They will not catch a wrong data
  shape. Assert the exact shape of data passed to base components (option lists, table data
  and columns) against the documented base-component contract.
- Test empty states (empty array), missing fields, and error states, not only the happy path.
- Assert rendered text and DOM, and assert wire parameters with `getLastConfig()` after a change
  event.
- Clean up the DOM in `afterEach`.
