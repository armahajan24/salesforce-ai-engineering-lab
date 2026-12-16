## Requirement Summary

- Escalate a Case automatically when Priority is High, its Account has `Account.Tier__c` = Platinum and no first response exists within the tier's response window.
- On escalation: set `Case.Escalated__c` with `Case.Escalation_Reason__c`; create a follow-up Task for the Account's customer success manager (`Account.Success_Manager__c`); send an alert to the external ops webhook.
- Managers must report on escalations (count, accounts, time to first response). Agents must not be able to clear an escalation; only managers de-escalate.
- Volume: about 5,000 Cases/day, up to 50,000/day in incidents, with bursts of 200 records per transaction.
- Alerts must survive a webhook outage of up to 1 hour.
- Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

Already in the org (seen in source):

- **Fields**: `Case.Escalated__c`, `Case.Escalation_Reason__c`, `Case.First_Response_At__c`, `Case.SLA_Due_At__c`, `Account.Tier__c` (Platinum/Gold/Standard), `Account.Success_Manager__c` (Lookup to User).
- **Validation rule** `Case.Escalation_Reason_Required` (`Escalated__c` requires a reason).
- **SLA config**: `SLA_Policy__mdt` (`Tier__c`, `Priority__c`, `Response_Minutes__c`) with records `SLA_Policy.Platinum_High`, `SLA_Policy.Platinum_Medium`, `SLA_Policy.Gold_High`. `CaseService.applySlaDates` already computes `Case.SLA_Due_At__c` in the before-save trigger via `SlaPolicyService.getResponseMinutes`. `CaseService.markFirstResponse` stamps `Case.First_Response_At__c`.
- **Detection**: `CaseSlaMonitorBatch` (scheduled, every 15 minutes per its comment) already sets `Escalated__c` and a reason on overdue cases using `CaseSelector.queryOverdueWithoutResponse`. It does not notify anyone, create Tasks, or filter by Platinum/High (it escalates every Case that has an `SLA_Due_At__c`, including Gold_High and Platinum_Medium).
- **Outbound alerts**: `CaseService.notifyStatusChanges` enqueues `OutboundNotificationQueueable` (`Database.AllowsCallouts`) which calls `OpsNotificationService.send` via Named Credential `Ops_Webhook`; results are logged by `IntegrationLogger` into `Integration_Log__c`. There is no retry, no per-record success tracking, and a callout exception would abort the loop.
- **Permissions**: `Support_Agent` currently has **edit** on `Case.Escalated__c` and `Case.Escalation_Reason__c`, which contradicts the rule that agents must not clear escalations. `Support_Manager` has edit on both, read on `Integration_Log__c`, view-all on Case and access to `CaseSlaMonitorBatch`.

Current automation per object:

- Case: Apex trigger `CaseTrigger` via trigger framework (`TriggerHandler`, `CaseTriggerHandler`, switch `Trigger_Setting.Case`), no record-triggered Flow (`Case_Quick_Close` is a screen/quick-close Flow touching `Case.Status`), validation rule `Escalation_Reason_Required`.
- Account: `AccountTrigger` via `AccountTriggerHandler` (recalculates SLA when tier changes).

Gaps: no Task creation, no alert on escalation, no durable alert state or retry, no escalation timestamp for reporting, agents can edit escalation fields, monitor batch not scoped to Platinum/High.

## Architecture Options

### Option A: Extend the existing Apex batch with a durable alert outbox on Case (recommended)

- **Summary**: Tighten `CaseSlaMonitorBatch` to Platinum+High, and on escalation create the Task and stamp `Case.Escalated_At__c` in the same transaction. A new retrying batch `CaseEscalationAlertBatch` sends alerts for escalated Cases whose `Case.Escalation_Alert_Sent_At__c` is blank, retrying every cycle.
- **Components**: new fields `Case.Escalated_At__c`, `Case.Escalation_Alert_Sent_At__c`, `Case.Escalation_Alert_Attempts__c`; new classes `CaseEscalationService`, `CaseEscalationAlertBatch`, `CaseEscalationServiceTest`, `CaseEscalationAlertBatchTest`; modify `CaseSlaMonitorBatch`, `CaseSelector`, `OpsNotificationService`, `Support_Agent`, `Support_Manager`; new validation rule `Case.Prevent_Agent_Deescalation`.
- **Pros**: reuses the org's Apex and trigger-framework style, selector pattern and Named Credential; alert state lives in the record so a 1-hour (or longer) outage is absorbed by simple retry; bulk-safe at 200 per scope; no second automation tool on Case.
- **Cons**: detection latency up to the 15-minute schedule; more Apex to maintain; admins cannot tweak logic in Flow.
- **Risk**: Low to medium. Changing the batch selector changes existing behaviour for Gold/Medium Cases.

### Option B: Platform event `Case_Escalated__e` with a subscriber trigger

- **Summary**: Batch publishes an event per escalation; an Apex event trigger creates Tasks and calls the webhook.
- **Components**: new PlatformEvent, new trigger, plus the field and permission changes.
- **Pros**: decouples callout from DML; replay.
- **Cons**: `EventBus.RetryableException` allows at most 9 retries over a short window, which does not reliably cover a 1-hour outage; adds a new automation surface; event allocations at 50,000/day need checking.
- **Risk**: Medium-high for the 1-hour requirement.

### Option C: Scheduled-path record-triggered Flow plus Flow HTTP callout

- **Summary**: Flow on Case with scheduled path at `SLA_Due_At__c`, creates Task, sets fields, callout via async path.
- **Pros**: admin-maintainable.
- **Cons**: introduces a second automation tool on Case which is entirely Apex-framework driven; scheduled-path interview limits at 50,000 Cases/day; no durable retry; duplicates logic already in `CaseSlaMonitorBatch`.
- **Risk**: High.

## Recommendation

Choose Option A. The org already detects SLA breaches in `CaseSlaMonitorBatch` and sends webhooks via `OpsNotificationService`, all in Apex under a trigger framework, so the lowest-risk path is to extend it rather than add a parallel Flow. Persisting alert state on the Case gives a natural outbox: any Case that is escalated but not yet alerted is retried every 15 minutes, which tolerates the 1-hour webhook outage (and longer) without relying on platform event retry limits. Batches process 200 records per scope, matching the bulk profile and daily volume. Security is enforced by field-level security in `Support_Agent`, backed by a validation rule using a custom permission.

## Architecture Decision Record

- **Title**: ADR-001 Platinum SLA escalation via extended monitor batch and Case-based alert outbox.
- **Status**: Proposed.
- **Context**: Existing Apex trigger framework and `CaseSlaMonitorBatch` already flag overdue Cases but do not notify, create Tasks or scope to Platinum/High. Alerts must survive a 1-hour outage and agents must not clear escalations.
- **Decision**: Extend `CaseSlaMonitorBatch` (escalate Platinum+High only, create Tasks via `CaseEscalationService`, stamp `Case.Escalated_At__c`). Add `CaseEscalationAlertBatch` (callout-enabled, scope 100) that sends via a new `OpsNotificationService.sendWithResult`, records success in `Case.Escalation_Alert_Sent_At__c`, increments `Case.Escalation_Alert_Attempts__c` on failure. Remove agent edit access to escalation fields, add custom permission `Can_Deescalate_Case` for managers and a guarding validation rule.
- **Alternatives considered**: Option B (platform event) and Option C (Flow), rejected as above.
- **Consequences**: escalations can lag up to 15 minutes after the SLA time; Gold and Medium Cases are no longer auto-escalated by the batch (needs business confirmation); three new Case fields; the alert state is queryable for reporting and support.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : has
    Case ||--o{ Task : followUp
    Case ||--o{ Integration_Log__c : logs
    Account {
        Picklist Tier__c
        Lookup Success_Manager__c
    }
    Case {
        Checkbox Escalated__c
        Text Escalation_Reason__c
        DateTime First_Response_At__c
        DateTime SLA_Due_At__c
        DateTime Escalated_At__c
        DateTime Escalation_Alert_Sent_At__c
        Number Escalation_Alert_Attempts__c
    }
    Integration_Log__c {
        Picklist Direction__c
        Text Endpoint__c
        LongTextArea Payload__c
        Text Related_Record_Id__c
        Number Status_Code__c
    }
    SLA_Policy__mdt {
        Text Tier__c
        Text Priority__c
        Number Response_Minutes__c
    }
    Task {
        Id WhatId
        Id OwnerId
    }
```

## Security Model

- **Permission sets (not profiles)**:
  - `Support_Agent`: change `Case.Escalated__c` and `Case.Escalation_Reason__c` from editable to **read-only**; new fields `Case.Escalated_At__c`, `Case.Escalation_Alert_Sent_At__c`, `Case.Escalation_Alert_Attempts__c` read-only. Case object access unchanged (no viewAll).
  - `Support_Manager`: keep edit on `Case.Escalated__c`, `Case.Escalation_Reason__c`; add read on the three new fields; add custom permission `Can_Deescalate_Case`; add Apex class access to `CaseEscalationAlertBatch`. Managers already have `viewAllRecords` on Case and read on `Integration_Log__c` for reporting.
- **Enforcement of "only managers de-escalate"**: field-level security is primary (agents cannot edit the field in UI or API). Validation rule `Case.Prevent_Agent_Deescalation`: `AND(ISCHANGED(Escalated__c), PRIORVALUE(Escalated__c), NOT(Escalated__c), NOT($Permission.Can_Deescalate_Case))` guards against system-context writers. The monitor batch only sets true, so it is unaffected.
- **Record access**: Case OWD is ReadWrite, Account OWD Read; the batch's user must be able to read Accounts and create Tasks. Reporting by managers uses viewAll on Case.
- **Apex sharing**: `CaseEscalationService` and `CaseEscalationAlertBatch` are `with sharing`; `CaseSelector` stays `inherited sharing`. The batches run as the scheduling integration/admin user, who needs read on all Cases and Accounts; new queries in user-facing paths use `WITH USER_MODE`; batch queries run in system mode because they operate on all Cases (justified, no user context). `IntegrationLogger` remains `without sharing` as today (Integration_Log__c is Private).
- **Automation context**: no new Flow. Apex batch runs in system mode by design.
- **Integration**: existing Named Credential `Ops_Webhook` with external credential `Ops_Webhook_Auth`; no secrets in code. Payload contains Case Id and event type only (no PII).
- **Audit**: `Case.Escalated_At__c` plus `Integration_Log__c` rows record escalation and alert attempts; recommend enabling field history on `Case.Escalated__c` to capture who de-escalated.

## Flow vs Apex Decision

- **Escalation detection and Task creation**: Apex (extend `CaseSlaMonitorBatch`). Rule R1: Case is automated by a trigger framework with no record-triggered Flow, so Apex leads (+3). R3 (state, retries, reusable service) adds Apex (+2). R4 (peak at or above 50,000/day) adds Apex (+1). R2 (time-based) leans Flow (+1), and R6 (admins maintain) leans Flow (+2); both overridden because the SLA window already lives in `SLA_Policy__mdt` and in a working batch, and the retry requirement cannot be met by scheduled paths. Net: Apex.
- **Alert callout**: Apex `Database.Batchable` with `Database.AllowsCallouts` (R5 neutral; async mandatory). Scope 100 to stay under 100 callouts per transaction.
- **Order of execution**: no new trigger or Flow on Case. The batch update bypasses `CaseTriggerHandler` as the existing batch does, so no recursion; validation rules `Escalation_Reason_Required` and the new `Prevent_Agent_Deescalation` still run and pass. Task insert has no existing automation.
- Roll-up: automation is Apex only; no second tool added.

## Impact Analysis

- **Modified**: `CaseSlaMonitorBatch` (filter to Platinum+High, create Tasks, stamp timestamp), `CaseSelector.queryOverdueWithoutResponse` (add `Account.Tier__c = 'Platinum'`, `Priority = 'High'`; add `Account.Success_Manager__c`-related fields via the batch/selector), `OpsNotificationService` (new `sendWithResult`, existing `send` unchanged), `Support_Agent`, `Support_Manager`.
- **Depends on changed components**: `CaseSlaMonitorBatchTest` (`flagsOverdueCases` must be updated for Platinum+High data), `CaseServiceTest`, `TestDataFactory` (reused for Platinum accounts and High Cases), `CaseService.notifyStatusChanges` and `OutboundNotificationQueueable` (unchanged, still use `OpsNotificationService.send`), `Escalation_Reason_Required` (unchanged, constrains the batch reason), `AccountSelector.selectByIds` (reused to read `Success_Manager__c`), `SlaPolicyService`, `SLA_Policy__mdt` records (unchanged; the window comes from `Case.SLA_Due_At__c`), `TriggerHandler`, `CaseTriggerHandler`.
- **Behaviour change**: Gold_High and Platinum_Medium Cases will stop being auto-escalated.
- **Data/migration**: backfill `Case.Escalated_At__c` for currently escalated open Cases (use `LastModifiedDate` as approximation, or leave blank and set `Escalation_Alert_Sent_At__c` to now to avoid a flood of alerts for historic Cases). Reports: a custom report type "Cases with Accounts" with `Escalated__c`, `Escalated_At__c`, `First_Response_At__c`, `CreatedDate`.

## Integration Pattern

- **Pattern**: Fire and Forget with a persisted outbox (state on Case), asynchronous via Batch Apex.
- **Retry/backoff**: `CaseEscalationAlertBatch` is scheduled every 15 minutes (same registration as the monitor); it selects Cases with `Escalated__c = true`, `Escalation_Alert_Sent_At__c = null`, `Escalation_Alert_Attempts__c < 20`. 20 attempts at 15-minute spacing covers 5 hours, comfortably above the 1-hour tolerance.
- **Idempotency**: payload includes Case Id and eventType `CASE_ESCALATED`; the receiver deduplicates on Case Id. The sent timestamp is written only after a 2xx response. A crash between send and stamp can resend once; acceptable.
- **Error handling**: callout exceptions are caught per record so one failure does not stop the scope; failures increment attempts and are logged through `IntegrationLogger` to `Integration_Log__c` with the status code.
- **Monitoring**: managers report on `Integration_Log__c` and on Cases where attempts are at the cap and sent time is blank; alert the ops mailbox through a report subscription (open question). A human retries a stuck record by resetting `Escalation_Alert_Attempts__c` to 0.

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant M as CaseSlaMonitorBatch
    participant E as CaseEscalationService
    participant A as CaseEscalationAlertBatch
    participant O as OpsNotificationService
    participant W as Ops_Webhook
    S->>M: every 15 min
    M->>E: overdue Platinum High cases
    E->>E: set Escalated, create Task, stamp Escalated_At
    S->>A: every 15 min
    A->>O: sendWithResult(unsent cases)
    O->>W: POST /events
    W-->>O: status
    O-->>A: succeeded ids
    A->>A: stamp sent or increment attempts
```

## Testing Strategy

- **`CaseEscalationServiceTest`**: positive (Platinum+High overdue Case is escalated, reason set, Task owned by `Success_Manager__c`, `Escalated_At__c` stamped); negative (Gold, Medium priority, responded Case, closed Case, no success manager); bulk with 200+ Cases (and 1,000 across batches); permission (`System.runAs` a user with `Support_Agent` cannot set `Escalated__c` false; user with `Support_Manager` can; validation rule blocks without custom permission).
- **`CaseEscalationAlertBatchTest`**: callout mock via `HttpCalloutMock` for 200 success, 500 failure (attempts incremented, no sent stamp), exception; bulk of 200 (scope 100); idempotent rerun; outage simulation (fail then succeed on next run).
- **`CaseSlaMonitorBatchTest`**: update `flagsOverdueCases` and add Platinum+High filter assertions.
- **Regression**: `CaseServiceTest`, `CaseSlaMonitorBatchTest`, plus the whole suite under `RunLocalTests`.
- **Static analysis**: `sf code-analyzer run` on changed Apex.
- No Flow tests (no new Flow).

## Deployment Plan

1. Deploy custom fields on Case (`Escalated_At__c`, `Escalation_Alert_Sent_At__c`, `Escalation_Alert_Attempts__c`) and the custom permission `Can_Deescalate_Case`.
2. Deploy permission set changes (`Support_Agent`, `Support_Manager`).
3. Deploy Apex: `CaseSelector`, `OpsNotificationService`, `CaseEscalationService`, `CaseSlaMonitorBatch`, `CaseEscalationAlertBatch`, and tests.
4. Deploy validation rule `Case.Prevent_Agent_Deescalation` (initially inactive; activate after manager assignment).
5. Test level: `RunSpecifiedTests` with `CaseEscalationServiceTest`, `CaseEscalationAlertBatchTest`, `CaseSlaMonitorBatchTest`, `CaseServiceTest`; production uses `RunLocalTests`.
- **Pre**: deploy with `Trigger_Setting`-style switch kept off: not needed for triggers, so instead leave the new batch unscheduled until data is ready.
- **Post**: assign `Can_Deescalate_Case` via `Support_Manager` to managers; schedule `CaseEscalationAlertBatch`; backfill per Impact Analysis; build report type and dashboards; activate the validation rule.
- **Rollback**: unschedule `CaseEscalationAlertBatch`, deactivate the validation rule, redeploy previous `CaseSlaMonitorBatch`, `CaseSelector`, `OpsNotificationService` and permission sets. New fields can remain.

## Assumptions and Open Questions

- Assumes the "top customer tier" is `Account.Tier__c` = Platinum and the response window is the existing `SLA_Policy.Platinum_High` via `Case.SLA_Due_At__c`.
- Assumes `AccountSelector.selectByIds` returns `Account.Success_Manager__c` (it depends on it per inventory); confirm before coding.
- Fallback owner when `Success_Manager__c` is blank (proposed: Case owner) needs confirmation.
- Is stopping auto-escalation of Gold_High and Platinum_Medium acceptable?
- A 15-minute detection lag acceptable, or should the schedule be tightened?
- Standard Task fields (`WhatId`, `OwnerId`, `Subject`, `ActivityDate`) and the standard `Case.Priority`, `Case.IsClosed` are assumed available.
- Webhook receiver deduplication on Case Id is assumed; confirm with the ops team.
- The cap of 20 attempts and the escalated reason text are proposals.
- Custom report type and custom permission are not in the manifest types and are named in text only.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex",
    "integrationPattern": "fire-and-forget via persisted outbox on Case with retrying Batch Apex"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.First_Response_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.SLA_Due_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Success_Manager__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalation_Alert_Sent_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalation_Alert_Attempts__c", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "Case.Escalation_Reason_Required", "status": "existing", "action": "reuse" },
    { "type": "ValidationRule", "name": "Case.Prevent_Agent_Deescalation", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatch", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseSelector", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSelector.queryOverdueWithoutResponse", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "OpsNotificationService", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "OpsNotificationService.send", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "OpsNotificationService.sendWithResult", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "IntegrationLogger", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "IntegrationLogger.logOutbound", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "IntegrationLogger.flush", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "AccountSelector", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "AccountSelector.selectByIds", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "TriggerHandler", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseEscalationService", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationAlertBatch", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationServiceTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationAlertBatchTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatchTest", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "TestDataFactory", "status": "existing", "action": "reuse" },
    { "type": "PermissionSet", "name": "Support_Agent", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Support_Manager", "status": "existing", "action": "modify" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "Integration_Log__c", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataType", "name": "SLA_Policy__mdt", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataRecord", "name": "SLA_Policy.Platinum_High", "status": "existing", "action": "reuse" }
  ],
  "impacted": [
    { "type": "ApexClass", "name": "CaseServiceTest", "reason": "regression; shares Case SLA data setup" },
    { "type": "ApexClass", "name": "CaseService", "reason": "owns Case SLA logic and enqueues OutboundNotificationQueueable; unchanged" },
    { "type": "ApexClass", "name": "CaseTriggerHandler", "reason": "bypassed by the batch update; unchanged" },
    { "type": "ApexClass", "name": "OutboundNotificationQueueable", "reason": "still calls OpsNotificationService.send, which stays unchanged" },
    { "type": "ApexClass", "name": "SlaPolicyService", "reason": "supplies the response window behind Case.SLA_Due_At__c" },
    { "type": "ApexTrigger", "name": "CaseTrigger", "reason": "Case DML by the batch runs through the trigger framework bypass" },
    { "type": "ApexClass", "name": "AccountTriggerHandler", "reason": "recalculates SLA dates when tier changes" },
    { "type": "Flow", "name": "Case_Quick_Close", "reason": "updates Case.Status; must not conflict with new validation rule" },
    { "type": "CustomMetadataRecord", "name": "Trigger_Setting.Case", "reason": "controls CaseTrigger activation" }
  ]
}
```
