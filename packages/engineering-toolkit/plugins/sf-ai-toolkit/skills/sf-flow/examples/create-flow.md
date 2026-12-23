# CREATE Mode — Procedure

Triggered by requests like "Create a record-triggered Flow for Opportunity" or
"Create a Flow and generate tests for it."

```
Understand requirement
↓
Generate test scenarios
↓
Choose Flow architecture
↓
Generate Flow metadata
↓
Run static validation (analyzer)
↓
Validate against Salesforce metadata rules (dependency check — §3 below)
↓
Run org validation if connected (sf project deploy validate)
↓
Return result
```

## 1. Understand the requirement

Restate it in one or two sentences and identify: triggering object, trigger moment
(create/update/both), the condition that should fire the logic, and every side
effect (field update on the same record vs. related record vs. external action).
If any of these is genuinely ambiguous, ask — don't guess a trigger condition that
materially changes behavior.

## 2. Generate test scenarios first

Follow [../testing/regression-testing.md](../testing/regression-testing.md)'s CREATE
section: write the scenario table (happy path, no-op path, bulk path, missing-data
path, failure path) before writing any metadata.

## 3. Verify referenced metadata exists

For every Object/Field/Record Type/Apex class/Subflow/Email Alert/Custom
Notification Type/Platform Event the design will reference, Grep/Glob the repo to
confirm it exists (see `SKILL.md` §3). If something needed doesn't exist (e.g. a
field the requirement implies but that isn't in the object's metadata), tell the
user it needs to be created first (and, only if asked, help create it via the
admin/development agent for that metadata type — this skill only covers Flow) —
never invent an API name.

## 4. Choose architecture

- Before-save vs after-save: [../patterns/before-save.md](../patterns/before-save.md) /
  [../patterns/after-save.md](../patterns/after-save.md).
- Single Flow vs orchestrator+subflows: [../patterns/orchestrator.md](../patterns/orchestrator.md)
  — don't over-decompose a simple requirement.
- Bulk-safe shape from the start: [../patterns/bulkification.md](../patterns/bulkification.md).
- Recursion guard if writing back to the trigger object: [../patterns/recursion.md](../patterns/recursion.md).
- Fault handling per [../patterns/error-handling.md](../patterns/error-handling.md).
- Naming per [../rules/naming.md](../rules/naming.md), or the repo's existing
  convention if one is already established.

## 5. Generate the metadata

Write the `.flow-meta.xml` (and any subflow files) directly — don't hand-wave a
description of the Flow instead of the actual file. Match the surrounding repo's
existing Flow files for formatting conventions (indentation, element ordering) so
the new file looks native to the repo, and place it in the correct package
directory per `sfdx-project.json`.

## 6. Validate

Run, in order, stopping to report honestly if a step can't run:
1. `node "${CLAUDE_PLUGIN_ROOT}/bin/flow-check.js" <new file>`
2. `sf project deploy validate --source-dir <path> --target-org <alias>` (if `sf`
   and an org are available)
3. Flow Tests for the scenarios from step 2, if Flow Tests are supported in this
   environment.

## 7. Report

Use the CREATE/REFACTOR report format from `SKILL.md` §7. State plainly which
validation steps ran.
