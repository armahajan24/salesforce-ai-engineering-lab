# Record-Triggered Flow

The default entry point for object-based automation. Every record-triggered Flow
should be thin: entry conditions decide *whether* to run, then it immediately hands
off to an orchestrator or subflow (see [orchestrator.md](orchestrator.md)) rather
than containing business logic itself.

## Anatomy

```
START (object, trigger moment, entry conditions)
  ↓
Orchestrator / Subflow(s)
```

## Trigger moment

| `triggerType` | `recordTriggerType` | Use for |
|---|---|---|
| `RecordBeforeSave` | `Create` / `Update` / `CreateAndUpdate` | Fast field updates on the triggering record only — see [before-save.md](before-save.md) |
| `RecordAfterSave` | `Create` / `Update` / `CreateAndUpdate` | Related records, actions, subflows, notifications, external calls — see [after-save.md](after-save.md) |
| `PlatformEvent` | n/a | Reacting to platform events |
| `Scheduled` | n/a | Batch-style scheduled processing |

## Entry conditions

Put the entry condition on the Flow's `start` element (`filterLogic` / `filters`),
not as the first Decision element inside the Flow. This is a governor-limit and
clarity win: Salesforce evaluates entry conditions before the Flow interview is even
built, so records that don't match never pay for element execution.

```xml
<start>
  <object>Case</object>
  <triggerType>RecordAfterSave</triggerType>
  <recordTriggerType>Update</recordTriggerType>
  <filterLogic>and</filterLogic>
  <filters>
    <field>Status</field>
    <operator>EqualTo</operator>
    <value><stringValue>Closed</stringValue></value>
  </filters>
</start>
```

For "only when a field changed," compare `{!$Record.Field__c}` to
`{!$Record__Prior.Field__c}` in a filter or the first Decision — see
[recursion.md](recursion.md), this is also the primary recursion guard.

## One trigger per object per moment (usually)

Prefer a single before-save and a single after-save record-triggered Flow per object,
each fanning out to orchestrators/subflows, over multiple independent record-triggered
Flows on the same object/moment. Multiple Flows on the same trigger moment run in an
undefined-to-the-admin order and make behavior hard to reason about. If the repo
already has several and consolidating is out of scope for the current request, note
it as a recommendation rather than doing it unasked.
