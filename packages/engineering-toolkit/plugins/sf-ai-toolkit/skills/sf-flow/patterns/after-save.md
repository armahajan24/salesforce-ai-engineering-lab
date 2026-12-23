# After-Save (Actions and Related Records)

`triggerType = RecordAfterSave`. Runs after the triggering record is committed.

## Use when

- Updating **related** records (parent, child, other objects).
- Creating records (Tasks, child records, logs).
- Calling an Action, Apex-invocable method, or Subflow that needs the record's final
  committed state (e.g. formula/rollup fields that only resolve post-commit).
- Sending notifications, emails, or platform events.
- Anything that could plausibly be asynchronous or external (callouts happen only in
  after-save/autolaunched context, never before-save).

## Shape

```
START (after save, entry conditions on start.filters)
  ↓
Orchestrator (Decision fan-out by scenario)
  ├── Subflow: Update_Related_Account
  ├── Subflow: Create_Followup_Task
  └── Subflow: Send_Customer_Notification
```

Keep the after-save Flow itself as a thin orchestrator — see
[orchestrator.md](orchestrator.md). Business logic belongs in subflows so it's
independently testable and reusable.

## Recursion caution

After-save Flows that write back to the **same object** they trigger on can
re-invoke themselves. Always pair related-record updates on the same object with an
entry condition or Decision that checks `{!$Record.Field__c} != {!$Record__Prior.Field__c}`
(or the equivalent for the specific field being changed) — see
[recursion.md](recursion.md).

## Don't create an after-save Flow when a before-save one would do

If every branch of the requirement only ever sets fields on the triggering record,
an after-save Flow is unnecessary overhead (extra DML, extra recursion risk surface).
Flag this if you see it, per the "unnecessary after-save Flow" anti-pattern.
