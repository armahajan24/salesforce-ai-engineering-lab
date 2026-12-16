## Requirement Summary

- Escalate a Case automatically when it is High priority, its Account is in the top tier (`Account.Customer_Tier__c` = Platinum) and nobody has responded by the tier's response window (`Case.Response_Due__c`, driven by `Support_Settings__c.Platinum_Response_Hours__c`).
- On escalation: (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account's customer success manager (`Account.CSM__c`), (3) send an alert to the external operations webhook.
- Managers must be able to report on escalations: count, accounts, and time until first response.
- Support agents must not be able to clear an escalation; only managers (leads) can de-escalate. This must be enforced, not just hidden in the UI.
- Volume: about 5,000 Cases/day, up to 50,000/day during incidents, in bursts of 200 records per transaction.
- Alerts must survive a webhook outage of up to 1 hour. Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

What already exists and is reused (all names from the source):

- `Account.Customer_Tier__c` (Picklist: Platinum, Gold, Silver) and `Account.CSM__c` (Lookup to User).
- `Case.Escalation_Status__c` (Picklist: None, Pending, Escalated), `Case.Responded__c` (Checkbox), `Case.Response_Due__c` (DateTime).
- `Support_Settings__c` custom setting with `Platinum_Response_Hours__c`, `Gold_Response_Hours__c`, `Default_Response_Hours__c`.
- `Ops_Alert__e` (HighVolume, PublishAfterCommit) with `Case_Id__c`, `Message__c`, `Severity__c`.
- `OpsAlertCalloutAction` (with sharing, invocable `send`, callout to `Ops_Alerts_API`) and `OpsAlertCalloutActionTest`.
- Named Credential `Ops_Alerts_API` (external credential `Ops_Alerts_Auth`).
- Permission sets `Service_Agent` and `Service_Lead`.

Current automation per affected object (Case is entirely Flow-based; there are no Apex triggers and no validation rules):

- `Case_Before_Save_Set_Response_Due` (RecordBeforeSave, Create, order 10): sets `Response_Due__c` from the tier hours.
- `Case_Before_Save_Mark_Responded` (RecordBeforeSave, Update, order 20): sets `Responded__c` once `Status` is no longer New.
- `Case_Scheduled_Response_Check` (Scheduled, daily at 06:00Z): for open, unresponded Cases with status None and overdue `Response_Due__c`, sets `Escalation_Status__c` = Pending. It has no Priority or tier filter and only runs once a day.
- `Case_After_Save_Escalation_Actions` (RecordAfterSave, Update, order 10): when `Escalation_Status__c` changes to Escalated it calls `Sub_Create_Followup_Task` (owner `Account.CSM__c`) and publishes `Ops_Alert__e`.
- `Ops_Alert_Event_Handler` (PlatformEvent on `Ops_Alert__e`) calls `OpsAlertCalloutAction`.
- `Ops_Alert__e` has one subscriber flow and no triggers.

Gaps found in the source:

1. Nothing ever moves a Case from Pending to Escalated. The existing downstream actions only fire when someone sets Escalated by hand, and `Service_Agent` has edit access to `Case.Escalation_Status__c`. This is the direct cause of the "agents must not clear escalations" violation.
2. No Priority or tier filter, and the daily cadence cannot honour response windows measured in hours.
3. No escalation reason, no escalation timestamp and no first-response timestamp, so the reporting requirement cannot be met.
4. `OpsAlertCalloutAction.send` does one callout per request in a loop (100-callout limit per transaction), never checks the HTTP status, never catches exceptions, and has no retry. A webhook outage loses alerts silently.
5. `Sub_Create_Followup_Task` receives a blank owner if `Account.CSM__c` is empty. `Case_After_Save_Escalation_Actions` does not guard against that.

## Architecture Options

### Option A: Flow-first escalation with scheduled path, plus Apex retry for alert delivery (hybrid)

- Summary: A new record-triggered flow with a scheduled path fires at `Response_Due__c`, re-checks the conditions, and escalates. The existing after-save flow, subflow, platform event and handler are reused. Delivery tracking fields on Case plus a small Apex retry job meet the 1-hour outage requirement.
- Components: `Case_After_Save_Escalate_Overdue` (new flow), new Case fields, modified `OpsAlertCalloutAction`, new `OpsAlertRetryJob`, permission set changes, modified `Case_Before_Save_Mark_Responded`, modified `Case_After_Save_Escalation_Actions`, deprecated `Case_Scheduled_Response_Check`.
- Pros: Stays in the org's Flow style; admin-maintainable; time-precise; reuses most existing assets; delivery is durable.
- Cons: Two automation tools involved (Flow and Apex), though on different objects/concerns; scheduled paths consume the daily interview allocation.
- Risk: Low to medium. Interview counts are far below allocation, and the Apex part is isolated from Case triggers.

### Option B: Extend the existing daily scheduled flow only

- Summary: Change `Case_Scheduled_Response_Check` to set Escalated directly and add filters; keep the callout action as is.
- Components: `Case_Scheduled_Response_Check`, permission sets.
- Pros: Smallest change.
- Cons: Daily granularity means a Case can be escalated up to 24 hours late; does not solve alert loss; one interview per matching Case in bulk runs.
- Risk: High. It fails the "within the tier's response window" and "alerts must not be lost" requirements.

### Option C: Apex-centred (trigger on Case, Batch/Queueable for alerts)

- Summary: New Case trigger framework, Schedulable batch for overdue detection, Queueable callouts.
- Components: new trigger, handler, batch, queueable, tests.
- Pros: Fine control of retries and bulk behaviour.
- Cons: Introduces a second automation tool onto Case, which today has only Flows, and creates order-of-execution complexity with 4 existing flows; much higher maintenance and admins lose control.
- Risk: Medium to high.

## Recommendation

Choose Option A. Case automation in this org is entirely record-triggered Flow, so detection and escalation stay in Flow, using a scheduled path keyed to the existing `Case.Response_Due__c` for hour-level precision. The existing Escalated-driven flow, task subflow, `Ops_Alert__e` and `Ops_Alerts_API` are reused unchanged in shape. Apex is used only where Flow cannot meet the requirement: hardening `OpsAlertCalloutAction` (status checks, callout chunking, failure recording) and a scheduled retry (`OpsAlertRetryJob`) that covers a 1-hour outage. Security is enforced by removing edit on `Case.Escalation_Status__c` from `Service_Agent`.

## Architecture Decision Record

- Title: ADR-001 Platinum SLA escalation via scheduled-path Flow with durable Apex alert retry
- Status: Proposed
- Context: Case automation is Flow-only. The existing chain (Escalated status -> task + platform event -> callout flow) works but nothing sets Escalated, agents can edit the status, reporting data is missing, and the callout loses alerts on failure.
- Decision: Add `Case_After_Save_Escalate_Overdue` (scheduled path at `Response_Due__c`) that sets `Escalation_Status__c` = Escalated, `Escalation_Reason__c`, `Escalated_At__c` and `Alert_Status__c` = Queued. Add `Case.First_Responded_At__c` for reporting. Make `Service_Agent` read-only on `Case.Escalation_Status__c`. Harden `OpsAlertCalloutAction` to write `Case.Alert_Status__c` (Sent or Failed) and add `OpsAlertRetryJob` (Schedulable plus Queueable) that retries Failed alerts every 15 minutes, up to 6 attempts.
- Alternatives considered: Option B (daily scheduled flow only; too coarse, no retry), Option C (Apex trigger framework on Case; second automation tool, higher maintenance).
- Consequences: Positive: precise timing, managed reporting, enforced de-escalation rule, no lost alerts within a 90-minute window. Negative: Apex and Flow both involved in alerting; the scheduled flow `Case_Scheduled_Response_Check` is retired and `Pending` is no longer set; the new fields need backfill for open Cases.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "has"
    Account }o--|| User : "CSM__c"
    Case ||--o{ Task : "WhatId"
    Case ||--o{ Ops_Alert__e : "Case_Id__c (by value)"
    Support_Settings__c {
        number Platinum_Response_Hours__c
        number Gold_Response_Hours__c
        number Default_Response_Hours__c
    }
    Account {
        picklist Customer_Tier__c
        lookup CSM__c
    }
    Case {
        picklist Escalation_Status__c
        checkbox Responded__c
        datetime Response_Due__c
        text Escalation_Reason__c "new"
        datetime Escalated_At__c "new"
        datetime First_Responded_At__c "new"
        picklist Alert_Status__c "new"
        number Alert_Attempts__c "new"
    }
    Ops_Alert__e {
        text Case_Id__c
        text Message__c
        text Severity__c
    }
    Task {
        id OwnerId
        id WhatId
        text Subject
        picklist Priority
    }
```

## Security Model

- Object and field access via permission sets only:
  - `Service_Agent`: change `Case.Escalation_Status__c` from editable to read-only. New fields `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Responded_At__c`, `Case.Alert_Status__c`, `Case.Alert_Attempts__c` are read-only.
  - `Service_Lead`: keeps edit on `Case.Escalation_Status__c` (this is the de-escalation right). New reporting fields read-only except `Case.Alert_Status__c`, which is editable so a manager can requeue a stuck alert by setting it back to Failed. `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Responded_At__c` and `Case.Alert_Attempts__c` are read-only.
- Who may change sensitive fields: field-level security is the enforcement. Because FLS is enforced on every UI, API and report-edit path for users, a validation rule is not needed, and a UI-only restriction is not used. Automation writes the field in system context (record-triggered flows), which is intended.
- Record access: Case OWD is ReadWrite, so agents and leads can see all Cases; Account OWD is Read. Reporting managers have `Service_Lead` with `viewAll` on Case, which covers escalation reports. No sharing change is needed.
- Apex: `OpsAlertCalloutAction` stays `with sharing`. `OpsAlertRetryJob` is `with sharing` with `WITH USER_MODE` is not appropriate for a system job, so it queries Cases in system context as a scheduled job and this is justified because it only reads and updates delivery fields on Cases it selects by `Alert_Status__c`; it never exposes data to users. No `without sharing`.
- Automation context: record-triggered flows run in system context, which is acceptable because the flows only write escalation fields and create the CSM task.
- Integration: Named Credential `Ops_Alerts_API` with external credential `Ops_Alerts_Auth`; no secrets in code or metadata. The principal permission set for the external credential must be available to the user context that runs the retry job (see assumptions); an integration user with minimum permissions is preferred as the scheduled job owner.
- Audit: `Escalated_At__c` and `Escalation_Reason__c` record the escalation; enabling field history on `Case.Escalation_Status__c` is recommended to audit who de-escalated (setup change, not metadata in this design).

## Flow vs Apex Decision

- Overdue detection and escalation: Flow (`Case_After_Save_Escalate_Overdue`, scheduled path). Rules: R1 (Case is Flow-automated, Flow +3), R2 (time-based condition, Flow +1), R6 (admins maintain, Flow +2). No overriding rule applies.
- Task creation and alert publish: unchanged, existing `Case_After_Save_Escalation_Actions` and `Sub_Create_Followup_Task` (Flow).
- First-response timestamp: Flow (`Case_Before_Save_Mark_Responded`, before-save, cheapest way to set a field on the same record).
- Webhook callout and retry: Apex (`OpsAlertCalloutAction`, `OpsAlertRetryJob`). Rules: R3 (retries and state, Apex +2) and R5 (callouts must be async; they already run from a platform-event-triggered flow, and the retry runs in Queueable). I override the Flow-lean for this piece because Flow cannot inspect HTTP status or schedule an hourly retry; the scheduled-flow minimum frequency is daily.
- R4 (peak above 50,000 records/day) applies only to Cases created, not to escalations; only Platinum, High-priority, overdue Cases escalate, a small subset. Overall result: hybrid.
- Order of execution: before-save flows run first (`Case_Before_Save_Set_Response_Due` 10, `Case_Before_Save_Mark_Responded` 20). The new flow's scheduled path runs later as its own transaction. Its update to `Escalation_Status__c` then fires `Case_After_Save_Escalation_Actions` (order 10, entry criteria "changed to Escalated"). The new flow's immediate (create) part uses order 30 so it sits after existing after-save flows. Mark_Responded runs on that update but does not alter an unresponded Case with Status New.

## Impact Analysis

- Modified: `Case_Before_Save_Mark_Responded` (adds `First_Responded_At__c`), `Case_After_Save_Escalation_Actions` (message includes reason; guard against a blank `Account.CSM__c` before calling the subflow), `OpsAlertCalloutAction` (status check, exception handling, writes `Alert_Status__c`/`Alert_Attempts__c`, chunking to stay under the 100-callout limit), `OpsAlertCalloutActionTest`, `Service_Agent`, `Service_Lead`.
- Deprecated: `Case_Scheduled_Response_Check`. Deactivate after the new flow is live to avoid two paths writing `Escalation_Status__c`. The `Pending` value stays in the picklist for history.
- Touched without change: `Sub_Create_Followup_Task`, `Ops_Alert_Event_Handler`, `Case_Before_Save_Set_Response_Due` (still the source of `Response_Due__c`), `Ops_Alerts_API`, `Ops_Alert__e`.
- Data and migration: backfill `Escalated_At__c` and `Escalation_Reason__c` for any Cases already Escalated; set `Alert_Status__c` for open historical Cases to Sent so the retry job ignores them; `First_Responded_At__c` cannot be recovered for old Cases (use `Responded__c` plus CreatedDate approximations in reports).
- Existing tests that must still pass: `OpsAlertCalloutActionTest`. No other Apex exists.
- Governor limits: the escalation flow handles 200-record batches with bulkified elements; scheduled-path interviews are counted against the daily allocation, and even at 50,000 Cases/day only the Platinum/High subset reaches the path. Callout chunking prevents more than 100 callouts per transaction.

## Integration Pattern

- Pattern: Fire and Forget via platform event (`Ops_Alert__e`, publish after commit), with an Apex retry safety net.
- Sync/async: async. The user transaction only publishes the event; the callout runs in the event-triggered flow, and retries run in a scheduled Queueable.
- Retry and error handling: `OpsAlertCalloutAction` records `Alert_Status__c` (Sent for 2xx, otherwise Failed) and increments `Alert_Attempts__c`. `OpsAlertRetryJob` runs every 15 minutes (four cron registrations at :00, :15, :30, :45), selects Failed Cases with `Alert_Attempts__c` below 6 and re-sends in chunks. Six attempts cover at least 90 minutes, longer than the 1-hour requirement. After the cap, set `Alert_Status__c` to Failed with attempts at 6; a manager sees it in a report and can requeue by resetting the status.
- Maximum outage tolerated: 1 hour plus margin (about 90 minutes).
- Idempotency: send `Case_Id__c` as the key in an `Idempotency-Key` header (Case Id plus `Escalated_At__c`) so the ops tool can drop duplicates on resend; one alert per escalation.
- Logging and alerting: failures are visible on the Case (`Alert_Status__c`, `Alert_Attempts__c`) and in a manager report/dashboard on Failed alerts. Who is notified when the cap is hit is an open question.
- Human retry: a lead sets `Alert_Status__c` back to Failed with attempts reset (or uses the Case list view for Failed alerts) so the next job run picks it up.

```mermaid
sequenceDiagram
    participant Case
    participant Flow as Case_After_Save_Escalate_Overdue
    participant Actions as Case_After_Save_Escalation_Actions
    participant PE as Ops_Alert__e
    participant Handler as Ops_Alert_Event_Handler
    participant Apex as OpsAlertCalloutAction
    participant Ops as Ops webhook
    Flow->>Case: set Escalated, reason, timestamp
    Case->>Actions: Escalated entry criteria
    Actions->>PE: publish after commit
    PE->>Handler: event
    Handler->>Apex: send
    Apex->>Ops: POST via Ops_Alerts_API
    Apex->>Case: Alert_Status__c Sent or Failed
```

## Testing Strategy

- `CaseEscalationFlowTest` (new Apex test that fires the flows): positive (Platinum, High, overdue, unresponded escalates with reason and timestamp, Task owner is the CSM, `Ops_Alert__e` published); negative (Gold tier, non-High priority, already responded, closed Case, blank CSM); bulk (200 Cases in one transaction, and a second run of 200 to mimic incident bursts); regression of existing flows (`Response_Due__c` still set on create, `Responded__c` still set on update).
- Flow tests (Flow test definitions) for `Case_After_Save_Escalate_Overdue` and the modified `Case_Before_Save_Mark_Responded`.
- `OpsAlertCalloutActionTest` (changed): add 2xx success, 500 failure, thrown exception, and a 250-request bulk case; use `HttpCalloutMock`.
- `OpsAlertRetryJobTest` (new): `HttpCalloutMock` for success after failure, attempt cap at 6, 200+ Failed Cases bulk, `System.runAs` as the job owner.
- `EscalationPermissionTest` (new): `System.runAs` a user with `Service_Agent` cannot update `Case.Escalation_Status__c` (check with `Schema` describe or an UPDATE using `AccessLevel.USER_MODE` and expect failure); a user with `Service_Lead` can set it back to None.
- Regression: all existing tests, with `OpsAlertCalloutActionTest` the key one.
- Static analysis: `sf code-analyzer run` on `OpsAlertCalloutAction`, `OpsAlertRetryJob` and the changed Flows.

## Deployment Plan

1. Deploy the new `Case` fields (`Escalation_Reason__c`, `Escalated_At__c`, `First_Responded_At__c`, `Alert_Status__c`, `Alert_Attempts__c`).
2. Deploy permission sets `Service_Agent` and `Service_Lead` (new field access, agent read-only on `Escalation_Status__c`).
3. Deploy Apex: `OpsAlertCalloutAction`, `OpsAlertRetryJob`, and the test classes.
4. Deploy Flows, new and modified, with the new flow and modified flows inactive first (`Case_After_Save_Escalate_Overdue`, `Case_Before_Save_Mark_Responded`, `Case_After_Save_Escalation_Actions`). Activate last.
5. Test level: `RunSpecifiedTests` with `OpsAlertCalloutActionTest`, `OpsAlertRetryJobTest`, `CaseEscalationFlowTest`, `EscalationPermissionTest` (then `RunLocalTests` in the final stage).
- Pre-deployment: keep the new flow inactive until the backfill is complete; communicate the agent permission change.
- Post-deployment: register the four `OpsAlertRetryJob` cron schedules; confirm the permission set assignments; run the backfill (existing Escalated Cases and open Cases' `Alert_Status__c`); activate the new flow, then deactivate `Case_Scheduled_Response_Check`; build the escalation reports and dashboard (Cases by Account with Escalated_At__c, time to first response).
- Rollback: deactivate `Case_After_Save_Escalate_Overdue`, reactivate `Case_Scheduled_Response_Check`, abort the retry cron jobs, then redeploy the previous versions of the Apex classes, flows and permission sets.

## Assumptions and Open Questions

- Assumption: `Case.Priority` (standard) has a value `High`, `Case.Status` and `Case.IsClosed` are standard and available; `Case.CreatedDate` is used in report formulas. Not listed in the manifest because they are standard fields.
- Assumption: scheduled paths fire on `Response_Due__c` set by `Case_Before_Save_Set_Response_Due` at creation; it does not recalculate when Priority or the Account tier changes later. The path re-checks all conditions when it fires. Cases changed to High priority after their due time has passed would need a re-evaluation; confirm if that matters.
- Open question: what are the actual values for `Support_Settings__c.Platinum_Response_Hours__c`? If every window is 24 hours or longer, Option B becomes more tolerable.
- Open question: who is notified when an alert exhausts all retries (Task, email, Slack)?
- Open question: what happens when `Account.CSM__c` is empty (fallback owner, e.g. a queue or the Service_Lead)?
- Assumption: the user running `OpsAlertRetryJob` has the external credential principal access for `Ops_Alerts_Auth`; the existing `Ops_Alert_Event_Handler` runs as the Automated Process user.
- Open question: does the ops webhook honour an `Idempotency-Key` header?
- Open question: should "de-escalate" be allowed for managers via a custom permission rather than the whole `Service_Lead` permission set?

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "hybrid",
    "integrationPattern": "fire-and-forget via platform event with scheduled Apex retry"
  },
  "components": [
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.CSM__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Status__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Responded__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Response_Due__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Responded_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Alert_Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Alert_Attempts__c", "status": "new", "action": "create" },
    { "type": "CustomSetting", "name": "Support_Settings__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Support_Settings__c.Platinum_Response_Hours__c", "status": "existing", "action": "reuse" },
    { "type": "PlatformEvent", "name": "Ops_Alert__e", "status": "existing", "action": "reuse" },
    { "type": "NamedCredential", "name": "Ops_Alerts_API", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "OpsAlertCalloutAction", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "OpsAlertCalloutAction.send", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "OpsAlertCalloutActionTest", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "OpsAlertRetryJob", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertRetryJobTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationFlowTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationPermissionTest", "status": "new", "action": "create" },
    { "type": "Flow", "name": "Case_After_Save_Escalate_Overdue", "status": "new", "action": "create", "object": "Case" },
    { "type": "Flow", "name": "Case_After_Save_Escalation_Actions", "status": "existing", "action": "modify" },
    { "type": "Flow", "name": "Case_Before_Save_Mark_Responded", "status": "existing", "action": "modify" },
    { "type": "Flow", "name": "Case_Scheduled_Response_Check", "status": "existing", "action": "deprecate" },
    { "type": "Flow", "name": "Sub_Create_Followup_Task", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Ops_Alert_Event_Handler", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Case_Before_Save_Set_Response_Due", "status": "existing", "action": "reuse" },
    { "type": "PermissionSet", "name": "Service_Agent", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Service_Lead", "status": "existing", "action": "modify" }
  ],
  "impacted": [
    { "type": "NamedCredential", "name": "Ops_Alerts_API", "reason": "retry job calls it from a different execution context" },
    { "type": "PlatformEvent", "name": "Ops_Alert__e", "reason": "message content now includes the escalation reason; volume unchanged" },
    { "type": "Flow", "name": "Ops_Alert_Event_Handler", "reason": "invokes the modified OpsAlertCalloutAction" },
    { "type": "Flow", "name": "Sub_Create_Followup_Task", "reason": "called by the modified escalation actions flow; blank owner case handled upstream" },
    { "type": "Flow", "name": "Case_Before_Save_Set_Response_Due", "reason": "supplies Response_Due__c, which is the scheduled path time source" }
  ]
}
```
