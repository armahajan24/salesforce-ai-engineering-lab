## Requirement Summary

- Escalate a Case automatically when Priority is High, the parent Account has `Account.Tier__c` = Platinum, and no first response has happened within that tier's response window.
- Escalation = (1) set `Case.Escalated__c` with a reason in `Case.Escalation_Reason__c`, (2) create a follow-up Task for the Account's customer success manager (`Account.Success_Manager__c`), (3) alert the external ops webhook.
- Reporting: managers must report on escalations (count, accounts, time to first response).
- Security: support agents must not clear an escalation; only managers can de-escalate.
- Volume: about 5,000 Cases/day, up to 50,000/day during incidents, in bursts of 200 records per transaction.
- Resilience: alerts must survive a webhook outage of up to 1 hour. Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

Already in the org (seen in source):

- **Escalation fields exist**: `Case.Escalated__c`, `Case.Escalation_Reason__c`, `Case.First_Response_At__c`, `Case.SLA_Due_At__c`. Validation rule `Case.Escalation_Reason_Required` blocks `Escalated__c` with a blank reason.
- **Tier and owner data exist**: `Account.Tier__c` (Platinum/Gold/Standard), `Account.Success_Manager__c` (Lookup to User).
- **SLA window is already computed**: `CaseService.applySlaDates` stamps `Case.SLA_Due_At__c` from `SLA_Policy__mdt` (`SlaPolicyService.getResponseMinutes`) in `CaseTriggerHandler.beforeInsert/beforeUpdate`. Records: `SLA_Policy.Platinum_High`, `SLA_Policy.Platinum_Medium`, `SLA_Policy.Gold_High`. `CaseService.recalculateSlaForAccounts` recomputes on tier change via `AccountTriggerHandler.afterUpdate`.
- **Escalation monitor exists**: `CaseSlaMonitorBatch` (every 15 min, scope 200) uses `CaseSelector.queryOverdueWithoutResponse` and sets `Escalated__c` and the reason. Gaps: it does not filter on Priority = High or Tier = Platinum (it would also escalate Platinum Medium and Gold High, because those policies also set `SLA_Due_At__c`), creates no Task, and "does not notify anyone yet". It uses `TriggerHandler.bypass('CaseTriggerHandler')` and `clearBypass` without try/finally.
- **Outbound alerting exists but is not durable**: `OutboundNotificationQueueable` (Queueable, `Database.AllowsCallouts`) calls `OpsNotificationService.send` (named credential `Ops_Webhook`, endpoint `callout:Ops_Webhook/events`), logging through `IntegrationLogger.logOutbound`/`flush` into `Integration_Log__c`. A callout exception aborts the loop, nothing is retried, and no delivery state is stored on the Case.
- **Permission sets**: `Support_Agent` currently has EDIT on `Case.Escalated__c` and `Case.Escalation_Reason__c` (violates the "agents cannot de-escalate" rule). `Support_Manager` has edit on both, plus `Case` viewAll and `Integration_Log__c` read/viewAll.
- **Test assets**: `CaseServiceTest`, `CaseSlaMonitorBatchTest`, `TestDataFactory` (`platinumAccount`, `highPriorityCases`).

Current automation per affected object:

- Case: trigger `CaseTrigger` -> `CaseTriggerHandler` (trigger framework `TriggerHandler`, switchable via `Trigger_Setting__mdt`); no record-triggered flows (the only flow, `Case_Quick_Close`, is not record-triggered on these fields); validation rule `Escalation_Reason_Required`.
- Account: trigger `AccountTrigger` -> `AccountTriggerHandler`; no flows.

Gaps: tier/priority filtering in the monitor, Task creation, durable alert delivery state, an escalation timestamp for reporting, and agent field-level restrictions.

## Architecture Options

### Option A: Extend the existing Apex monitor with a delivery-tracked, retried alert (hybrid-free, Apex only)
- Summary: `CaseSlaMonitorBatch` stays the single escalation engine. It escalates only High + Platinum cases, creates the Task, and in `finish` enqueues alert jobs for every escalated Case whose alert has not been delivered. Delivery is recorded on the Case; undelivered alerts are re-selected every 15 minutes until they succeed.
- Components: `CaseSlaMonitorBatch` (modify), `CaseSelector.queryOverdueWithoutResponse` (modify), `CaseSelector.selectPendingAlert` (new), `CaseService.escalateOverdue` and `CaseService.markAlertsSent` (new), `OpsNotificationService.sendEscalations` (new), `EscalationAlertQueueable` (new), `Case.Escalated_At__c` and `Case.Ops_Alert_Sent_At__c` (new), permission set changes.
- Pros: follows the org's Apex/trigger-framework style, reuses SLA data, named credential and logger; bounded and bulk-safe (never a callout per trigger transaction); retry survives any outage length, including 1 hour; one automation path, no order-of-execution change.
- Cons: escalation latency of up to 15 minutes after the SLA due time; Apex change needs developer skill.
- Risk: low to medium. At-least-once delivery, so the webhook must dedupe.

### Option B: Platform event published on escalation, subscriber trigger does the callout
- Summary: the monitor publishes an event per escalation; an event subscriber calls the webhook with `EventBus.RetryableException`.
- Components: a new platform event, an event trigger, the monitor changes.
- Pros: decouples callout from DML.
- Cons: platform-event retries are capped (up to 9 retries with short back-off), which does not cover a 1-hour outage by itself; adds a second retry mechanism, an extra object and a trigger on a new object; delivery state is harder to report on.
- Risk: medium (outage window not guaranteed).

### Option C: Declarative Flow (scheduled flow plus record-triggered flow on Case)
- Summary: a scheduled flow finds overdue Platinum cases, updates them, creates Tasks, and uses an invocable/HTTP callout action for the alert.
- Pros: admin maintainable.
- Cons: introduces a second automation tool on Case, which is already governed by the trigger framework, with order-of-execution risk and no clear retry story; flow interview limits at 50,000 records/day; duplicates the existing monitor logic.
- Risk: high.

## Recommendation

Choose Option A. The org already has the escalation fields, the SLA dates, a 15-minute monitor, a named credential and an outbound logger, all in Apex behind a trigger framework. Extending `CaseSlaMonitorBatch` with correct tier/priority filtering and a Task adds only what is missing. Storing `Case.Ops_Alert_Sent_At__c` and re-selecting undelivered escalations on every run gives a retry loop that outlasts a one-hour outage, which a platform event's capped retries do not guarantee. Alerts leave the transaction through Queueables in chunks of 100, so the 200-record bursts and the 50,000/day peak stay inside governor limits. Making the two escalation fields read-only for agents enforces the de-escalation rule at the data layer.

## Architecture Decision Record

- **Title**: ADR-001 Platinum High-priority SLA escalation via the existing SLA monitor with tracked alert delivery.
- **Status**: Proposed.
- **Context**: The org escalates by setting `Case.Escalated__c` in `CaseSlaMonitorBatch` but never notifies, escalates the wrong population, and lets agents edit the escalation fields. Alerts must survive a 1-hour webhook outage, at up to 50,000 Cases/day.
- **Decision**: Keep the batch as the sole escalation engine; restrict to Priority = High and `Account.Tier__c` = Platinum; create the Task in the same transaction as the flag (via `CaseService.escalateOverdue`); send alerts via `EscalationAlertQueueable` from the batch's `finish`, recording `Case.Ops_Alert_Sent_At__c` on success and retrying undelivered ones each run. Remove edit access to the escalation fields from `Support_Agent`.
- **Alternatives considered**: Option B (platform event subscriber) and Option C (Flow), rejected for retry-window and dual-automation reasons.
- **Consequences**: Up to 15 minutes escalation latency; at-least-once webhook delivery (receiver dedupes on case id plus `Escalated_At__c`); two new Case fields to deploy and add to permission sets; existing Platinum Medium and Gold High cases previously flagged by the monitor stay flagged (see Impact Analysis).

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "has"
    Case ||--o{ Task : "follow-up"
    Case ||--o{ Integration_Log__c : "logged by Related_Record_Id__c"
    Account {
        Picklist Tier__c
        Lookup Success_Manager__c
    }
    Case {
        Checkbox Escalated__c
        Text Escalation_Reason__c
        DateTime First_Response_At__c
        DateTime SLA_Due_At__c
        DateTime Escalated_At__c "new"
        DateTime Ops_Alert_Sent_At__c "new"
    }
    Task {
        Id WhatId
        Id OwnerId
        Text Subject
    }
    Integration_Log__c {
        Picklist Direction__c
        Text Endpoint__c
        LongTextArea Payload__c
        Text Related_Record_Id__c
        Number Status_Code__c
    }
```

## Security Model

- **Permission sets, not profiles.**
  - `Support_Agent`: change `Case.Escalated__c` and `Case.Escalation_Reason__c` from editable to read-only; new `Case.Escalated_At__c` and `Case.Ops_Alert_Sent_At__c` read-only. Agents keep Case read/create/edit for everything else. Field-level security applies to UI, API and `WITH USER_MODE` DML, so this is real enforcement, not a UI-only rule.
  - `Support_Manager`: keeps edit on `Case.Escalated__c` and `Case.Escalation_Reason__c` (the only path to de-escalate), read on the new fields. Already has `Case` viewAll, which gives reporting access to every Case; `Account.Tier__c` is edit there and read-only for agents. Managers also read `Integration_Log__c` for alert failures.
- **Record access**: Case OWD is ReadWrite and Account is Read; reporting needs no sharing change. Report on Case with Account (Support_Manager has viewAll).
- **Apex**: all new classes `with sharing` (`EscalationAlertQueueable`) or `inherited sharing` (selector method in `CaseSelector`). The monitor deliberately performs system-mode DML (it must escalate regardless of the running user's FLS); this is the documented exception and does not widen access since the batch only runs under the scheduler user. User-facing queries added use `WITH USER_MODE` (as in `CaseSelector.selectOpenByAccountIds`). `IntegrationLogger` stays `without sharing`, unchanged.
- **Automation context**: the trigger framework and batch run in system context; acceptable because the logic is deterministic and no user input drives it.
- **Integration**: callout only through Named Credential `Ops_Webhook` (external credential `Ops_Webhook_Auth`); no secrets in code or custom metadata. The CI/scheduler user needs the existing `Support_Manager` class access to `CaseSlaMonitorBatch` and callout access to the new queueable.
- **Audit**: `Case.Escalated_At__c`, `Case.Escalation_Reason__c`, and `Integration_Log__c` rows (per attempt, with `Status_Code__c`) explain every decision later. Enable field history on `Case.Escalated__c` so a manager de-escalation shows who and when (assumption below).

## Flow vs Apex Decision

- **Escalation, Task, alert (all)**: Apex. Rule R1: Case is already automated by a trigger framework and has no record-triggered flows (+3 Apex). R3: multi-object logic, retry and state (+2 Apex). R4: peak 50,000/day (+1 Apex). R2 (time-based) leans Flow (+1) and R6 (admin maintainability) Flow (+2), but the existing time-based logic is already Apex and the retry state machine is the deciding factor. Net: Apex, margin clear. Rules R2/R6 are overridden for this requirement because a second tool on Case would complicate order of execution.
- **Order of execution**: unchanged. New logic runs in the batch, which calls `TriggerHandler.bypass('CaseTriggerHandler')` around its update (change to try/finally); so `CaseTrigger` does not fire for the batch's own update, the `Case.Escalation_Reason_Required` validation rule still runs (reason is always set together with the flag), and no new trigger or flow is added to Case. Callouts never occur in the trigger transaction; they run in `EscalationAlertQueueable` (`Database.AllowsCallouts`).
- **Limits**: batch scope 200 -> one DML on 200 Cases, one Task insert of up to 200, no callouts. `finish` enqueues at most 10 jobs of 100 records each (limit is 50 per transaction); each Queueable makes at most 100 callouts (limit 100). Overflow is picked up on the next 15-minute run.

## Impact Analysis

- `CaseSlaMonitorBatch`: modified (calls `CaseService.escalateOverdue`, `finish` enqueues alerts, try/finally around bypass). `CaseSlaMonitorBatchTest` must be updated (currently `flagsOverdueCases`).
- `CaseSelector.queryOverdueWithoutResponse`: modified to add `Priority = 'High'` and `Account.Tier__c = 'Platinum'` and select `Account.Success_Manager__c`; `CaseSlaMonitorBatchTest` and `CaseService` consumers are affected. New `CaseSelector.selectPendingAlert`.
- `CaseService`: new methods `escalateOverdue`, `markAlertsSent`; `CaseServiceTest` extended. Existing methods (`applySlaDates`, `markFirstResponse`, `notifyStatusChanges`, `recalculateSlaForAccounts`) unchanged.
- `OpsNotificationService`: new `sendEscalations`; existing `send` unchanged, so `OutboundNotificationQueueable` (CASE_CLOSED path used by `CaseService.notifyStatusChanges`) is untouched but shares the named credential and `IntegrationLogger`.
- `Escalation_Reason_Required` validation rule: still satisfied (reason always set with the flag).
- Permission sets: `Support_Agent` (read-only on escalation fields), `Support_Manager` (new fields). Anyone depending on agents manually escalating (the old edit access) loses that ability; confirm with the business (Open Questions).
- `TestDataFactory`: reused; may need a helper for a Platinum Account with `Account.Success_Manager__c`.
- `TriggerHandler`, `Trigger_Setting__mdt`, `SLA_Policy__mdt`, `AccountTriggerHandler`: unchanged.
- Data/migration: backfill `Case.Escalated_At__c` for already-escalated open Cases and decide whether previously escalated Platinum Medium/Gold High Cases (flagged by the old unfiltered batch) are left as is. Set `Case.Ops_Alert_Sent_At__c` to the current time for existing escalated cases before activation so the first run does not alert on the backlog.

## Integration Pattern

- **Pattern**: Fire and Forget (outbound), implemented as a state-tracked outbox on the Case: Queueable callouts with a persistent "delivered" marker and scheduled re-drive.
- **Sync/async**: async. `CaseSlaMonitorBatch.finish` selects pending escalations (`Escalated__c` = true, `Ops_Alert_Sent_At__c` = null) and enqueues `EscalationAlertQueueable` in chunks of 100.
- **Retry and backoff**: any failed or non-2xx callout leaves `Ops_Alert_Sent_At__c` null, so the Case is picked up again on the next 15-minute run (fixed interval, indefinite). That covers well over the required 1 hour (4 attempts).
- **Maximum outage tolerated**: unbounded for correctness (alerts are held on the Case); delivery resumes within 15 minutes of recovery. Backlog drain capacity is about 1,000 per run, 96,000/day.
- **Idempotency**: delivery is at-least-once; payload carries the case id, `Escalated_At__c` and event type; the ops tool should dedupe on case id plus `Escalated_At__c`.
- **Failure logging**: each attempt is written to `Integration_Log__c` through `IntegrationLogger.logOutbound` with the HTTP status (0 for exceptions), and `IntegrationLogger.flush` is called in a finally block, fixing the abort-on-exception behavior of the older `OpsNotificationService.send`.
- **Alerting**: a Support_Manager report/dashboard on Escalated Cases with a blank `Ops_Alert_Sent_At__c` older than 1 hour; optional subscription to that report.
- **Human retry**: a manager can clear nothing; stuck Cases are retried automatically, and an admin can run `CaseSlaMonitorBatch` on demand (Support_Manager already has class access).

```mermaid
sequenceDiagram
    participant S as Scheduler (15 min)
    participant B as CaseSlaMonitorBatch
    participant CS as CaseService
    participant Q as EscalationAlertQueueable
    participant W as Ops_Webhook
    S->>B: execute
    B->>CS: escalateOverdue(scope of 200)
    CS-->>B: Cases flagged and Tasks created
    B->>Q: finish enqueues pending alerts (100 per job)
    Q->>W: POST callout:Ops_Webhook/events
    W-->>Q: 2xx or error
    Q->>CS: markAlertsSent(successful ids)
```

## Testing Strategy

- **CaseServiceTest** (extended): `escalateOverdue` sets `Escalated__c`, `Escalation_Reason__c`, `Escalated_At__c`; creates a Task owned by `Account.Success_Manager__c`; falls back to the Case owner when it is blank; skips Platinum Medium, Gold High and non-overdue cases (negative); 200-record bulk with one DML and one Task insert; `markAlertsSent` stamps `Ops_Alert_Sent_At__c`.
- **CaseSlaMonitorBatchTest** (updated, keeps `flagsOverdueCases`): full `Test.startTest/stopTest` run with `TestDataFactory.platinumAccount` and `TestDataFactory.highPriorityCases(200)`, asserting escalation, Tasks and enqueued alerts; idempotent second run; bypass cleared after an exception.
- **EscalationAlertQueueableTest** (new): `HttpCalloutMock` for 200, 500 and thrown `CalloutException` cases; asserts the sent marker is set only on success, `Integration_Log__c` rows are written, and a failed Case stays pending for the next run (simulates a 1-hour outage as 4 failed runs then success).
- **OpsNotificationServiceTest** (new): `sendEscalations` payload shape, per-record error isolation, 100-record chunk.
- **Permission tests**: `System.runAs` a user with `Support_Agent` asserting `Escalated__c` cannot be cleared (field-level security via `Database.update(..., AccessLevel.USER_MODE)`), and with `Support_Manager` asserting it can.
- **Regression**: `CaseServiceTest` existing methods (`setsSlaDueOnInsertForPlatinumHigh`, `stampsFirstResponse`) and the CASE_CLOSED path via `OutboundNotificationQueueable`.
- **Static analysis**: `sf code-analyzer run` on changed Apex. No Flow is added or changed, so no flow tests.

## Deployment Plan

1. Deploy fields: `Case.Escalated_At__c`, `Case.Ops_Alert_Sent_At__c`.
2. Deploy permission sets: `Support_Agent` (read-only escalation fields), `Support_Manager` (new field access).
3. Deploy Apex: `OpsNotificationService`, `CaseSelector`, `CaseService`, `EscalationAlertQueueable`, `CaseSlaMonitorBatch`, then tests `CaseServiceTest`, `CaseSlaMonitorBatchTest`, `EscalationAlertQueueableTest`, `OpsNotificationServiceTest`.
4. Test level: `RunSpecifiedTests` with the classes above plus `TestDataFactory`-dependent suites; final promotion with `RunLocalTests`.
5. Pre-deployment: set the `Trigger_Setting.Case` record inactive is not needed (no trigger change); instead keep the monitor unscheduled (or unchanged) until backfill is done. Verify `Ops_Webhook` credentials in the target org.
6. Post-deployment: backfill `Case.Escalated_At__c` and set `Case.Ops_Alert_Sent_At__c` on already-escalated open Cases (one-time anonymous data script reviewed by CI owner), confirm `Support_Agent` and `Support_Manager` assignments, ensure `CaseSlaMonitorBatch` is scheduled every 15 minutes, build the escalation report and dashboard.
7. Rollback: unschedule the monitor (or redeploy the previous `CaseSlaMonitorBatch`), then redeploy previous Apex; the new fields are harmless and can stay. Restore the old permission set only if the business rejects the agent restriction.

## Assumptions and Open Questions

- Assumed that "that tier's response window" equals `SLA_Policy.Platinum_High` as encoded in `Case.SLA_Due_At__c`; confirm minutes and that business hours are not relevant (no `BusinessHours` use today).
- Assumed 15 minutes of escalation latency is acceptable; shorten the schedule if not.
- Assumed the ops webhook can dedupe on case id plus `Escalated_At__c` (at-least-once delivery).
- Assumed `Task` can be inserted by the scheduler user, with `WhatId` set to the Case; Account.Success_Manager__c blank falls back to the Case owner, confirm.
- Assumed field history tracking on `Case.Escalated__c` can be enabled (not verified in source).
- Do agents currently escalate manually, and should they still be able to? The design removes that ability.
- Existing escalated Platinum Medium / Gold High Cases: leave, or clean up?
- Custom permission-based validation was not added: field-level security alone enforces the rule for UI, API and Apex user mode; verify no profile still grants edit on those fields.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex",
    "integrationPattern": "fire-and-forget via Queueable with delivery-state outbox and scheduled retry"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.First_Response_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.SLA_Due_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Ops_Alert_Sent_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Success_Manager__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Direction__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Endpoint__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Payload__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Related_Record_Id__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Status_Code__c", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "Integration_Log__c", "status": "existing", "action": "reuse" },
    { "type": "ValidationRule", "name": "Case.Escalation_Reason_Required", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatch", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseSelector", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSelector.queryOverdueWithoutResponse", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSelector.selectPendingAlert", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseService", "status": "existing", "action": "extend" },
    { "type": "ApexMethod", "name": "CaseService.escalateOverdue", "status": "new", "action": "create" },
    { "type": "ApexMethod", "name": "CaseService.markAlertsSent", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsNotificationService", "status": "existing", "action": "extend" },
    { "type": "ApexMethod", "name": "OpsNotificationService.sendEscalations", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "IntegrationLogger", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "IntegrationLogger.logOutbound", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "IntegrationLogger.flush", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "TriggerHandler", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "SlaPolicyService", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatchTest", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseServiceTest", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "TestDataFactory", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "EscalationAlertQueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsNotificationServiceTest", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Support_Agent", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Support_Manager", "status": "existing", "action": "modify" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataRecord", "name": "SLA_Policy.Platinum_High", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataRecord", "name": "SLA_Policy.Platinum_Medium", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataRecord", "name": "SLA_Policy.Gold_High", "status": "existing", "action": "reuse" }
  ],
  "impacted": [
    { "type": "ApexClass", "name": "CaseTriggerHandler", "reason": "bypassed by the monitor around its update; unchanged" },
    { "type": "ApexTrigger", "name": "CaseTrigger", "reason": "Case trigger framework entry point; not fired by the batch update" },
    { "type": "ApexClass", "name": "OutboundNotificationQueueable", "reason": "shares OpsNotificationService and the webhook; CASE_CLOSED path must keep working" },
    { "type": "ApexClass", "name": "AccountTriggerHandler", "reason": "recalculates SLA dates on tier change, feeding SLA_Due_At__c" },
    { "type": "ApexClass", "name": "AccountSelector", "reason": "selects Account.Tier__c and Account.Success_Manager__c used by SLA logic" },
    { "type": "CustomMetadataType", "name": "SLA_Policy__mdt", "reason": "source of the response window" },
    { "type": "Flow", "name": "Case_Quick_Close", "reason": "Case flow touching Case.Status; no interaction but part of Case automation regression" }
  ]
}
```
