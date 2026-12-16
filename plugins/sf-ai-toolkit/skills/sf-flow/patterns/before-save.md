# Before-Save (Fast Field Updates)

`triggerType = RecordBeforeSave`. Runs in the save pipeline before the record is
committed, and updates to the triggering record are free (no second DML, no
re-trigger of the same Flow).

## Use when

- The Flow only sets field(s) on the **same record** that triggered it.
- No related-record writes, no Apex/action calls, no subflow that itself needs
  after-save context, no asynchronous work, no callouts.

## Do not use when

- Anything touches a *different* record or object → use
  [after-save.md](after-save.md).
- The logic calls an Action, sends an email/notification, or invokes a Subflow that
  performs DML on other objects — before-save subflows can only assign values back to
  the triggering record's fields.

## Shape

```
START (before save)
  ↓
Decision (entry-condition-equivalent, if not already on start filters)
  ↓
Assignment(s) — set fields on $Record directly
  (no explicit Update Records element needed — the save pipeline commits it)
```

Never add a `recordUpdates` element targeting `$Record.Id` inside a before-save Flow
— it's redundant (causes an extra, unnecessary DML) and a common anti-pattern; just
assign to `$Record.Field__c` and let the save commit it.

## Migration signal

If a request needs before-save behavior *and* an after-save side effect (e.g. "set a
Risk_Score__c field AND create a follow-up Task"), split it: keep the field
calculation in a before-save Flow, and put the Task creation in the after-save Flow
or its subflow. Explain this split explicitly in your response — it's the most common
before/after-save judgment call and users should see the reasoning, not just the
result.
