## Requirement Summary

- Escalate a Case automatically when `Case.Priority` is High, its Account is in the top customer tier, and nobody has responded within that tier's response window.
- On escalation: (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account's customer success manager, (3) send an alert to the external operations webhook.
- Managers must be able to report on escalations: count, which accounts, time to first response.
- Agents must not be able to clear an escalation. Only managers can de-escalate, and this must be enforced by the platform and not only by the UI.
- Volume is about 5,000 Cases a day, rising to 50,000 a day during incidents (email-to-case), often in bursts of 200 records per transaction.
- Webhook alerts must survive an outage of up to 1 hour. Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

No metadata discovery was run and I have no access to the org or its source. Every "existing" claim below is therefore an assumption. The team said only this: the org is code-first, with Apex triggers on a trigger handler framework, selector and service classes, Queueable and Batch Apex, and Case escalation is "partly automated already".

- Standard objects `Case`, `Account` and `Task`, and the standard fields `Case.Priority`, `Case.AccountId`, `Case.Status`, `Case.IsClosed`, `Case.CreatedDate`, `Account.OwnerId`, `Task.WhatId`, `Task.OwnerId`, `Task.Subject` and `Task.ActivityDate`, exist in every org.
- Names I could not verify, so I treat all of them as new: the Case trigger and its handler, the trigger framework's base class, selector and service classes, any escalation flag or reason field on Case, any customer tier field on Account, any customer success manager field on Account, any first-response timestamp, any existing named credential for the ops webhook, and any existing permission sets.
- "Partly automated" means some escalation logic may already exist on Case. Before building, someone must inventory the Case trigger, handlers, flows, validation rules and scheduled jobs. If an escalation flag already exists, reuse it instead of creating `Case.Escalated__c` (see Open Questions).
- Gaps: no verified SLA configuration, no escalation audit or outbox record, no retry mechanism for outbound alerts, and no manager-only de-escalation control.
- Current automation per affected object (assumed from the team's description): Case is handled by Apex trigger and handler framework, and possibly by existing escalation code. Account and Task are not known to have automation.

## Architecture Options

### Option A: Scheduled Batch Apex detector, outbox object, Queueable webhook sender (code-first)

- Summary: A Schedulable runs every 5 minutes and starts `CaseEscalationBatch`. The batch finds overdue Cases, escalates them, creates the Task, and writes an `Escalation_Log__c` outbox row. A Queueable `EscalationAlertQueueable` sends pending outbox rows to the webhook with backoff, and a Schedulable sweeper re-enqueues pending rows.
- Components: `CaseEscalationScheduler`, `CaseEscalationBatch`, `CaseEscalationService`, `CaseEscalationSelector`, `EscalationAlertQueueable`, `EscalationAlertSweeper`, `Escalation_Log__c`, `SLA_Tier_Config__mdt`, `Case.Escalated__c`, `Case.Escalation_Reason__c`, `Case.First_Response_Date__c`, `Account.Customer_Tier__c`, `Account.Customer_Success_Manager__c`, a Named Credential, permission sets, a validation rule.
- Pros: Matches the org's code-first style. Handles 50,000 Cases a day in controlled chunks of 200. Durable outbox means no lost alerts. Admin-tunable windows via custom metadata. Reportable log.
- Cons: Detection latency of up to 5 minutes after the window expires. More Apex to maintain.
- Risk: Medium. The batch query must be selective at incident volume.

### Option B: Platform event Escalation_Alert__e with trigger subscriber

- Summary: Detection as in A, but alerts are published as a platform event and an Apex event trigger makes the callout.
- Components: as in A, minus the outbox and Queueable, plus `Escalation_Alert__e` and an event trigger.
- Pros: Decouples the callout from the detection transaction.
- Cons: Event triggers retry at most 9 times with short backoff, which does not reliably cover a 1 hour outage. Event replay needs extra handling. Weak reporting without a separate log.
- Risk: High for the "no lost alerts" constraint.

### Option C: Record-triggered Flow with scheduled paths and an async callout

- Summary: A Flow on Case with a scheduled path at the tier window, creating the Task and invoking an invocable Apex action for the callout.
- Pros: Admin-maintainable.
- Cons: Contradicts the org's code-first Apex trigger framework and adds a second automation tool on Case. A scheduled path creates one interview per Case, which is heavy at 50,000 Cases a day and subject to daily scheduled-interview limits. Retry for outages still needs Apex.
- Risk: High.

## Recommendation

Choose Option A. The org is code-first, so the escalation logic stays in Apex services run by a scheduled batch instead of a parallel Flow. The batch scales to incident volume in chunks of 200. The `Escalation_Log__c` outbox gives durable delivery: a Queueable sends each alert, failures stay `Pending` with exponential backoff, and a sweeper retries for well over the 1 hour outage budget. The same object feeds manager reports. Response windows live in `SLA_Tier_Config__mdt` so they can change without a deployment. Enforcement of "only managers can de-escalate" combines field-level security with a validation rule using a custom permission.

## Architecture Decision Record

- Title: ADR-001 Platinum SLA escalation via scheduled Apex detector and durable outbox.
- Status: Proposed.
- Context: High-priority Cases for top-tier Accounts must be escalated after the tier response window with a Task and an ops webhook alert. Volume reaches 50,000 Cases a day in bursts. Alerts must survive a 1 hour webhook outage. The org is code-first and CI-deployed.
- Decision: Use a Schedulable plus Batch Apex detector, an `Escalation_Log__c` outbox, and a Queueable sender with backoff retries. Keep configuration in `SLA_Tier_Config__mdt`. Protect de-escalation through FLS and a validation rule keyed to a custom permission.
- Alternatives considered: Platform event subscriber (retry limits insufficient for a 1 hour outage); scheduled-path Flow (second automation tool on Case, interview volume).
- Consequences: Escalation can lag the window by up to the scheduler interval. A new object, custom metadata type and scheduled jobs must be operated. Reporting and audit come for free from the log. The pattern is testable with `HttpCalloutMock` and deployable as source.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "has"
    Case ||--o{ Escalation_Log__c : "escalated as"
    Account ||--o{ Escalation_Log__c : "reported by"
    Case ||--o{ Task : "follow-up"
    Account {
        Id Id
        Id OwnerId
        string Customer_Tier__c
        Id Customer_Success_Manager__c
    }
    Case {
        Id Id
        Id AccountId
        string Priority
        string Status
        boolean Escalated__c
        string Escalation_Reason__c
        datetime Escalated_On__c
        datetime First_Response_Date__c
    }
    Task {
        Id Id
        Id WhatId
        Id OwnerId
        string Subject
        date ActivityDate
    }
    Escalation_Log__c {
        Id Id
        Id Case__c
        Id Account__c
        string Status__c
        number Attempts__c
        datetime Next_Attempt__c
        string Idempotency_Key__c
        string Last_Error__c
        datetime Escalated_On__c
        number Minutes_To_First_Response__c
    }
    SLA_Tier_Config__mdt {
        string Tier__c
        number Response_Minutes__c
    }
```

## Security Model

- Permission sets, not profiles:
  - `Case_Escalation_Agent`: read on `Case.Escalated__c`, `Case.Escalation_Reason__c`, `Case.Escalated_On__c`; read on `Escalation_Log__c`. No edit on `Case.Escalated__c`.
  - `Case_Escalation_Manager`: edit on `Case.Escalated__c` and `Case.Escalation_Reason__c`, read on `Escalation_Log__c` and its fields for reporting, and the custom permission `Can_Deescalate_Case`.
  - `Escalation_Integration`: for the automation context if run as a dedicated user; read and edit on the log object and Case escalation fields.
- Enforcement of the manager-only rule: field-level security makes `Case.Escalated__c` read-only for agents, and validation rule `Case.Block_Deescalation_Without_Permission` rejects a change of `Escalated__c` from true to false unless `$Permission.Can_Deescalate_Case` is true. UI-only hiding is not relied on. Apex DML that de-escalates must also run in user mode.
- Record access: org-wide default for `Escalation_Log__c` is Controlled by Parent via a master-detail on Case is not used because Case lookup must tolerate deletion; instead use Private OWD with a sharing rule granting read to the support managers role. Reporting managers need read on Case and Account.
- Apex: `with sharing` for services and the batch; `inherited sharing` for `CaseEscalationSelector`. User-facing queries use `WITH USER_MODE`. The batch itself runs as the scheduling user in system context, which is justified because detection must see all Cases. No `without sharing` is planned.
- Automation context: the batch and Queueable run in system context. This is acceptable because they write only escalation fields and the log; the escalation fields are guarded against agent edits by FLS and the validation rule, and the automation bypasses the validation rule only for the escalate (false to true) transition.
- Integration: Named Credential `Ops_Webhook` backed by an External Credential and a principal; the token is held in the External Credential, not in code or custom metadata. Run senders as a dedicated integration user with minimum access.
- Audit: enable field history on `Case.Escalated__c`; `Escalation_Log__c` records the decision, time and attempts.

## Flow vs Apex Decision

- Detection of overdue Cases: Apex (Batch). Rules: R1 leans Apex because the org is code-first with a trigger framework; R3 (retries, state, reusable services) leans Apex; R4 (peak above 50,000 records a day) leans Apex; R2 (time-based) leans Flow by 1 point, overridden because scheduled-path interview volume and limits are poor at incident volume.
- Task creation and field updates: inside `CaseEscalationService`, bulkified, called from the batch.
- Webhook delivery: Queueable with `Database.AllowsCallouts`. Callouts are not allowed in a trigger or the batch's execute transaction if mixed with DML per this design, so they run separately (R5 neutral).
- Admin maintenance (R6): partly met by custom metadata for windows; the logic itself is developer-owned.
- Order-of-execution impact: the batch updates Case, which fires the existing Case trigger and its handler. The new update must be a recursion-safe, idempotent path in the existing framework; add a bypass check on `Case.Escalated__c` already true. The new validation rule runs on those updates and must permit the false-to-true transition. No new Case trigger or Flow is added, so no second automation tool is introduced on Case.

## Impact Analysis

- Existing Case trigger and handler: updates by the batch will fire them, so the handler must not re-escalate or loop. Exact names unknown; inventory required.
- Any existing "partial escalation" logic on Case: must be found and either reused or retired to prevent double escalation.
- Existing Case tests: must keep passing and be reviewed for the new validation rule, which can break tests that set `Escalated__c` false after true.
- Account page layouts and permission sets: new fields `Customer_Tier__c` and `Customer_Success_Manager__c` must be added to layouts and FLS.
- Reports: new report type on `Escalation_Log__c` with Case and Account.
- Data and migration: backfill `Account.Customer_Tier__c` and `Account.Customer_Success_Manager__c` for top-tier accounts; set `Case.First_Response_Date__c` for open Cases from the first outbound email or comment where possible; backfill existing escalated Cases into the log optionally.
- Limits: batch scope 200; each scope does one SOQL for Accounts, one DML for Cases, one for Tasks, one for logs; enqueue at most one Queueable per execute and rely on the sweeper for the rest (50 enqueues per transaction limit not approached).

## Integration Pattern

- Pattern: Fire and Forget, using a durable outbox with a Queueable sender.
- Sync or async: asynchronous. The escalation transaction commits first; delivery happens later.
- Retry and backoff: failed sends set `Status__c` to Pending, increment `Attempts__c`, and set `Next_Attempt__c` with exponential backoff (1, 2, 4, 8, 15 minutes, then every 15 minutes), up to a total of 4 hours before status Failed. This covers the 1 hour outage requirement.
- Idempotency: `Idempotency_Key__c` is the Case Id plus the escalation timestamp, sent as an HTTP header so a resend is safe.
- Monitoring: Failed rows trigger an email alert to support operations; a dashboard shows Pending count and oldest Pending age. Errors are stored in `Last_Error__c`.
- Human retry: a manager can set `Status__c` back to Pending on a Failed log record to resend.
- Maximum outage tolerated: 4 hours before human intervention.

```mermaid
sequenceDiagram
    participant S as CaseEscalationScheduler
    participant B as CaseEscalationBatch
    participant L as Escalation_Log__c
    participant Q as EscalationAlertQueueable
    participant W as Ops Webhook
    S->>B: every 5 minutes
    B->>B: find overdue High Cases for top tier
    B->>L: escalate Case, create Task, insert log Pending
    B->>Q: enqueue sender
    Q->>L: read Pending due rows
    Q->>W: POST alert (Idempotency key)
    W-->>Q: 2xx or error
    Q->>L: Sent or Pending with backoff
```

## Testing Strategy

- `CaseEscalationServiceTest`: positive (escalates, creates Task for the manager, writes log), negative (not High, not top tier, already responded, already escalated, closed Case, missing manager), bulk with 200 and 1,000 Cases.
- `CaseEscalationBatchTest`: selects only overdue Cases; honors tier windows from `SLA_Tier_Config__mdt`; bulk 200 per scope.
- `EscalationAlertQueueableTest`: `HttpCalloutMock` success, 500 error leading to backoff, repeated failure leading to Failed, idempotency header present; simulated 1 hour outage then recovery sends all pending.
- `CaseEscalationSchedulerTest`: scheduling and sweeper behavior.
- `CaseDeescalationSecurityTest`: `System.runAs` an agent with `Case_Escalation_Agent` fails to clear the flag (validation rule and FLS); a user with `Case_Escalation_Manager` succeeds.
- Regression: all existing Case trigger and handler tests, selector and service tests.
- Static analysis: `sf code-analyzer run` on new and changed Apex.

## Deployment Plan

1. Deploy custom fields and objects: `Account.Customer_Tier__c`, `Account.Customer_Success_Manager__c`, Case fields, `Escalation_Log__c`, `SLA_Tier_Config__mdt` and its records.
2. Deploy custom permission `Can_Deescalate_Case`, permission sets, Named Credential and External Credential.
3. Deploy Apex (selector, service, batch, queueable, schedulers, tests) and the validation rule.
4. Pre-deployment: add a switch (custom metadata `SLA_Tier_Config__mdt` active flag or a feature-switch record) that keeps the batch a no-op until data is ready.
5. Test level: `RunSpecifiedTests` with the new and impacted test classes in the pipeline, `RunLocalTests` for production.
6. Post-deployment: assign permission sets, configure the External Credential principal, backfill Account tier and manager, register scheduled jobs, enable the switch.
7. Rollback: disable the switch, abort scheduled jobs, deactivate the validation rule if needed, redeploy the previous version.

## Assumptions and Open Questions

- Unverified: whether a Case escalation flag, reason, tier, manager or first-response field already exists. All are treated as new, so names may collide or duplicate.
- Unverified: names of the existing Case trigger, handler, framework base class and selector classes. The new service must be called from the existing framework's pattern; exact registration is unknown.
- What defines "top customer tier" and the picklist values of the tier, and the response window per tier?
- What counts as "responded" (first outbound email, public comment, status change)? This sets `First_Response_Date__c`.
- Business hours or 24x7 clock for the window?
- Who is the customer success manager source of truth, and what if it is blank?
- Webhook payload contract and authentication scheme; endpoint and secrets are not stated here.
- Expected maximum outage and whether 4 hours of retry is acceptable.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex",
    "integrationPattern": "fire-and-forget via durable outbox object and Queueable sender"
  },
  "components": [
    { "type": "CustomObject", "name": "Case", "status": "existing", "action": "extend" },
    { "type": "CustomObject", "name": "Account", "status": "existing", "action": "extend" },
    { "type": "CustomObject", "name": "Task", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Priority", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.AccountId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Status", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.IsClosed", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.CreatedDate", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.OwnerId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Task.WhatId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Task.OwnerId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Task.Subject", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Task.ActivityDate", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalated_On__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Response_Date__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Success_Manager__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Escalation_Log__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Case__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Account__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Attempts__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Next_Attempt__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Idempotency_Key__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Last_Error__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Escalated_On__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Minutes_To_First_Response__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "SLA_Tier_Config__mdt", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SLA_Tier_Config__mdt.Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SLA_Tier_Config__mdt.Response_Minutes__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataRecord", "name": "SLA_Tier_Config__mdt.Platinum", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationScheduler", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationBatch", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationService", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationSelector", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertSweeper", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationServiceTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationBatchTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertQueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationSchedulerTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseDeescalationSecurityTest", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "Case.Block_Deescalation_Without_Permission", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Case_Escalation_Agent", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Case_Escalation_Manager", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Escalation_Integration", "status": "new", "action": "create" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "new", "action": "create" }
  ],
  "impacted": []
}
```
