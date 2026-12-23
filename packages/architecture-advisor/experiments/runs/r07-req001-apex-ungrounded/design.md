## Requirement Summary

- Escalate automatically a High-priority Case whose Account is in the top customer tier when no response has occurred within that tier's response window.
- On escalation: (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account's customer success manager, (3) alert the external operations webhook.
- Managers must be able to report on escalations: count, which accounts, time to first response.
- Support agents must not be able to clear an escalation; only managers can de-escalate (must be enforced, not UI-only).
- Volume: about 5,000 Cases/day, up to 50,000/day during incidents, with bursts of 200 records per transaction.
- Webhook alerts must not be lost if the endpoint is down for up to 1 hour; everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

No metadata discovery was run and there is no access to the org or its source. The only input was the team's statement: the org is code-first (Apex triggers with a trigger handler framework, selector and service classes, Queueable and Batch Apex) and Case escalation is "partly automated already".

- Every "existing" claim below is limited to standard Salesforce objects and fields that exist in any org: `Case`, `Account`, `Task`, `User`, `Case.Priority`, `Case.IsEscalated`, `Case.AccountId`, `Case.Status`, `Case.CreatedDate`, `Case.OwnerId`, `Task.WhatId`, `Task.OwnerId`.
- The name of the trigger handler framework, the existing Case trigger, existing selector/service classes and the existing partial escalation logic are unknown. I do not name them. Whatever "partly automated" means (it may already set `Case.IsEscalated` or send notifications) must be inspected before build, because it could duplicate or conflict with this design.
- Gaps (all treated as new): customer tier field on Account, customer success manager lookup on Account, first-response timestamp on Case, escalation reason, SLA window configuration, escalation log/outbox object, webhook Named Credential, de-escalation custom permission, reporting permission set.
- Current automation per affected object: Case = Apex trigger plus handler framework (assumed, per the team's statement); Account, Task = unknown.

## Architecture Options

### Option A: Apex-only, scheduled sweep plus outbox with Queueable delivery
- Summary: a scheduled Apex job (Schedulable launching Batch Apex) finds overdue candidate Cases, an escalation service applies the escalation and writes an `Escalation_Log__c` outbox row; a Queueable delivers the webhook and a retry job re-drives failed rows.
- Components: `Case_SLA_Escalation_Batch`, `Case_SLA_Escalation_Service`, `Escalation_Log__c`, `Escalation_Webhook_Queueable`, `Escalation_Retry_Schedulable`, `SLA_Tier_Config__mdt`, a Case validation rule guarding de-escalation, a Named Credential.
- Pros: fits the code-first org; bulk-safe at 50,000/day; durable outbox survives a 1-hour outage; one automation tool; unit-testable.
- Cons: polling latency (job interval); more custom code to maintain; admins cannot adjust logic without a developer (window values are configurable via custom metadata).
- Risk: medium. Interaction with the unknown existing escalation automation.

### Option B: Apex trigger evaluation plus platform event for alerts
- Summary: Case trigger evaluates on insert/update, a platform event `Escalation_Alert__e` is published and a subscriber trigger calls the webhook.
- Components: Case trigger handler extension, `Escalation_Alert__e`, event subscriber trigger and callout Queueable.
- Pros: decoupled from the user transaction; event replay.
- Cons: the requirement is time-based ("nobody has responded within the window"), and a record trigger only fires on a change, so the overdue condition needs a time-driven component anyway; event retention (72 hours) and the retry cap (`EventBus.RetryableException`, up to 9 retries) make a guaranteed 1-hour-outage tolerance fragile without an outbox; the event gives no reportable record.
- Risk: medium-high.

### Option C: Record-triggered Flow with scheduled paths
- Summary: a scheduled-path Flow on Case performs escalation, Task creation and an HTTP callout action.
- Pros: admin-maintainable; native time-based support.
- Cons: contradicts the org's code-first style (a second automation tool on Case with order-of-execution risk); weak retry/backoff and outbox control; scheduled-path interview limits at incident volume; flow tests and CI fit less well.
- Risk: high for volume and reliability.

## Recommendation

Option A. The condition is time-based, so a scheduled sweep is needed in any case, and the org is code-first with Batch/Queueable already in use. An `Escalation_Log__c` outbox gives durable delivery (retry with backoff for at least 1 hour), idempotency and the reporting data in one object, and keeps all Case logic in Apex. The de-escalation rule is enforced by a validation rule using a custom permission plus the handler, not by UI. Each Case escalates once and the batch is scoped at 200 per execute, matching the burst size. Before building, the existing partial escalation automation must be reviewed and either extended or retired.

## Architecture Decision Record

- Title: ADR-001 Platinum SLA escalation via scheduled Apex sweep and outbox-based webhook delivery
- Status: Proposed
- Context: Time-based escalation of High-priority Cases for top-tier Accounts, with Task creation, an external webhook alert that must survive a 1-hour outage, manager-only de-escalation, reporting, and volumes up to 50,000 Cases/day in bursts of 200. The org is code-first. Org metadata was not available, so existing automation is unverified.
- Decision: Implement a Schedulable (every 15 minutes) that runs a Batch Apex job (scope 200) selecting open, High-priority, non-escalated Cases for Accounts in the top tier whose response window (from `SLA_Tier_Config__mdt`) has elapsed with no first response. The service sets `Case.IsEscalated`, `Case.Escalation_Reason__c`, creates a Task for the Account's customer success manager, and inserts an `Escalation_Log__c` row (Pending). A Queueable posts the webhook via a Named Credential; failures are retried by a Schedulable with exponential backoff until success or a max age, then flagged for human action. De-escalation is blocked by a validation rule unless the user has the custom permission `Can_Deescalate_Case`.
- Alternatives considered: Option B (platform event subscriber) and Option C (scheduled-path Flow), rejected as above.
- Consequences: new objects/fields/jobs to maintain; up to 15 minutes of detection latency; a single outbox gives reporting and retry visibility; the new automation must be reconciled with any existing escalation logic; a bypass switch is needed for safe rollout.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "has"
    Account }o--|| User : "Customer_Success_Manager__c"
    Case ||--o{ Escalation_Log__c : "Case__c"
    Account ||--o{ Escalation_Log__c : "Account__c"
    Case ||--o{ Task : "WhatId"
    SLA_Tier_Config__mdt {
        string DeveloperName
        number Response_Window_Minutes__c
        boolean Is_Top_Tier__c
    }
    Account {
        string Customer_Tier__c
        id Customer_Success_Manager__c
    }
    Case {
        string Priority
        boolean IsEscalated
        string Escalation_Reason__c
        datetime Escalated_Date__c
        datetime First_Response_Date__c
        string Status
        id AccountId
    }
    Escalation_Log__c {
        id Case__c
        id Account__c
        datetime Escalated_Date__c
        number Minutes_To_First_Response__c
        string Delivery_Status__c
        number Attempt_Count__c
        datetime Next_Attempt_Date__c
        string Idempotency_Key__c
        string Last_Error__c
    }
    Task {
        id WhatId
        id OwnerId
    }
```

## Security Model

- Object and field access (permission sets, not profiles): new `Support_Agent_Escalation_Access` (assumed new name; read on `Escalation_Log__c`, read-only on `Case.IsEscalated`, `Case.Escalation_Reason__c`, `Case.Escalated_Date__c`; no edit on these fields); new `Support_Manager_Escalation_Access` (read on log, edit on escalation fields, grants custom permission `Can_Deescalate_Case`); new `Escalation_Integration_Access` for the batch/queueable run-as/integration user.
- Who may change sensitive fields: the rule "agents cannot clear an escalation" is enforced by (1) field-level security making `Case.IsEscalated` read-only for agents where the platform permits, and (2) a Case validation rule `Case.Block_Deescalation_Without_Permission` that fires when `PRIORVALUE(IsEscalated) = TRUE && IsEscalated = FALSE && NOT($Permission.Can_Deescalate_Case)`, which also covers API/Apex/Flow DML in user context. Setting FLS alone is not sufficient for standard `IsEscalated`, which is why the validation rule is the enforcement.
- Record access: OWD for Case/Account unknown (open question). Managers need read access to `Escalation_Log__c` records for reporting; if the log is Controlled by Parent via a lookup rather than master-detail, sharing rules or a Private/Public Read Only OWD must be set.
- Apex: all classes `with sharing` by default; the batch service runs system-context as the integration user and `without sharing` only for the sweep selector (justified: it must see all cases to enforce the SLA), while user-facing actions use `WITH USER_MODE`/`AccessLevel.USER_MODE`. Selector classes use `inherited sharing`.
- Automation context: the batch and Queueable run in system context; acceptable because they are non-interactive and run only as the integration user.
- Integration: Named Credential and External Credential `Ops_Webhook` (new), dedicated integration user with minimum permissions, no secrets in code or custom metadata.
- Audit: `Escalation_Log__c` is the audit record (who/what/when, delivery status); field history tracking on `Case.IsEscalated` to record de-escalations.

## Flow vs Apex Decision

- Escalation sweep, Task creation, outbox, webhook: Apex (R1 Apex +3 because the org is code-first; R3 complex logic with retries/state Apex +2; R4 peak >= 50,000/day Apex +1; R2 time-based Flow +1; R6 admin maintenance Flow +2 mitigated by putting window values and tier flags in custom metadata). Net: Apex. Rule R6 is partially overridden: admins can change windows without code.
- De-escalation guard: declarative validation rule (platform-native, enforced for all entry points).
- Callouts (R5): neutral; delivered via Queueable with `Database.AllowsCallouts`, never in trigger context.
- Order-of-execution impact: the sweep updates `Case` from a batch, so the existing Case trigger and handler framework will fire. The handler must recognize the escalation write (via a bypass or a static context flag) to avoid recursion, and any existing before-save automation on Case could conflict with `IsEscalated`. Validation rules run after before triggers, so the guard applies to this update only when de-escalating (it does not block setting true).

## Impact Analysis

- Existing Case trigger and handler framework (unknown names): must be reviewed; the escalation write fires them. Add a bypass switch.
- The existing partial escalation automation (unknown): must be identified and extended or deprecated to avoid double escalation or duplicate Tasks and alerts.
- Existing Case test classes and data factories: must keep passing; the new validation rule and required fields can break tests that set `IsEscalated`.
- Existing permission sets and page layouts on Case/Account: add new fields; review sharing of `Escalation_Log__c`.
- Existing reports/dashboards using escalation fields, if any.
- Existing email-to-case routing: at 50,000 Cases/day bursts the sweep adds SOQL load; the selector must be selective (index on `Priority`, `Status`, `CreatedDate`; consider a custom indexed `Case.SLA_Due_Date__c`).
- Data/migration: backfill `Account.Customer_Tier__c` and `Account.Customer_Success_Manager__c`; open Cases already overdue at go-live should be reviewed to avoid a storm of escalations (cutover date filter).

## Integration Pattern

- Pattern: Fire and Forget with a transactional outbox (durable queue in `Escalation_Log__c`), delivered by Queueable.
- Sync/async: asynchronous; the callout runs outside the escalation transaction.
- Retry and error handling: on HTTP 5xx or timeout, `Attempt_Count__c` is incremented and `Next_Attempt_Date__c` set with exponential backoff (1, 2, 5, 10, 15 minutes, then every 15 minutes); a 4xx marks the row Failed for human review. Maximum tolerated outage: at least 1 hour (about 7 attempts inside the hour); the retry window is extended to 24 hours before the row is marked Dead.
- Idempotency: `Idempotency_Key__c` (Case Id + escalation timestamp) is sent as a header, so the receiver can ignore duplicates.
- Monitoring: failed/dead rows visible in a report and a list view; an email alert (or Task) to the support operations queue when attempts exceed a threshold; Apex job monitoring for the schedulables. A human can retry a stuck row by resetting `Delivery_Status__c` to Pending.

```mermaid
sequenceDiagram
    participant S as Escalation_Schedulable
    participant B as Case_SLA_Escalation_Batch
    participant C as Case
    participant L as Escalation_Log__c
    participant Q as Escalation_Webhook_Queueable
    participant W as Ops Webhook
    S->>B: execute every 15 min
    B->>C: set IsEscalated, reason; create Task
    B->>L: insert Pending row
    B->>Q: enqueue
    Q->>W: POST alert (Named Credential)
    alt success
        Q->>L: Delivered
    else failure
        Q->>L: Retry with backoff
    end
```

## Testing Strategy

- `Case_SLA_Escalation_ServiceTest`: positive (overdue High-priority top-tier Case is escalated, reason set, Task created for the CSM, log row created); negative (non-High priority, non-top tier, already responded, already escalated); bulk with 200+ Cases (and a 1,000 Case batch run) asserting no limit failures and exactly one Task per Case.
- `Case_SLA_Escalation_BatchTest`: scope boundaries and idempotent re-run.
- `Escalation_Webhook_QueueableTest`: `HttpCalloutMock` for 200, 5xx, timeout and 4xx; backoff schedule; duplicate suppression via `Idempotency_Key__c`.
- `Escalation_Retry_SchedulableTest`: outage simulation of 1 hour followed by recovery.
- `CaseDeescalationPermissionTest`: `System.runAs` an agent (blocked from de-escalating) and a manager with `Can_Deescalate_Case` (allowed); also via API-style DML.
- Regression: all existing Case trigger, handler and service test classes (names to be confirmed), including paths that set `IsEscalated`.
- Static analysis: `sf code-analyzer run` on the new and changed Apex; the CI pipeline runs `RunSpecifiedTests` for the new classes and `RunLocalTests` for release.

## Deployment Plan

1. Pre-deployment: confirm the existing escalation automation, framework names, OWD and the webhook contract; create a switch `Escalation_Settings__mdt` (default Disabled) to keep new automation off.
2. Deploy objects and fields: `Escalation_Log__c`, `Case.Escalation_Reason__c`, `Case.Escalated_Date__c`, `Case.First_Response_Date__c`, `Account.Customer_Tier__c`, `Account.Customer_Success_Manager__c`, `SLA_Tier_Config__mdt` and records.
3. Deploy custom permission `Can_Deescalate_Case`, permission sets and the Named Credential/External Credential (credentials configured per environment, not in source).
4. Deploy Apex (service, batch, Queueable, schedulables, tests, handler extension), then the validation rule `Case.Block_Deescalation_Without_Permission`.
5. Test level: `RunSpecifiedTests` with the new test classes plus existing Case tests; `RunLocalTests` on production.
6. Post-deployment: assign permission sets, register scheduled jobs, backfill Account tier and CSM, set the cutover date, then enable the switch in a sandbox first and observe a full cycle.
7. Rollback: set the switch to Disabled (bypass handler and sweep), abort scheduled jobs, deactivate the validation rule if needed, then redeploy the previous version.

## Assumptions and Open Questions

- Assumed: the org has a Case trigger and handler framework (not verified); no component names from the org are known.
- Open: what does the "partly automated" escalation do today, and does it already use `Case.IsEscalated`, milestones or entitlements?
- Open: does a customer tier field already exist on Account? If so, reuse instead of creating `Account.Customer_Tier__c`; likewise for the customer success manager and a first-response timestamp.
- Open: how is "responded" defined (first outbound email, public comment, status change)? How is the response window measured (business hours, holidays)?
- Open: OWD and sharing for Case, Account and the new log object; whether Case and Account standard fields used here are enabled (e.g., `Case.IsEscalated` exposed on layouts).
- Open: webhook contract (auth, payload, expected idempotency support) and the allowed maximum duplicate rate.
- Open: whether the sweep interval of 15 minutes meets the business tolerance.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex",
    "integrationPattern": "fire-and-forget via transactional outbox (Escalation_Log__c) and Queueable with retry"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Priority", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.IsEscalated", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.AccountId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Status", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.CreatedDate", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Task.WhatId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Task.OwnerId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalated_Date__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Response_Date__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Success_Manager__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Escalation_Log__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Case__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Account__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Escalated_Date__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Minutes_To_First_Response__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Delivery_Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Attempt_Count__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Next_Attempt_Date__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Idempotency_Key__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Last_Error__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "SLA_Tier_Config__mdt", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "Escalation_Settings__mdt", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Case_SLA_Escalation_Service", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Case_SLA_Escalation_Batch", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Case_SLA_Escalation_Schedulable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Escalation_Webhook_Queueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Escalation_Retry_Schedulable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Case_SLA_Escalation_ServiceTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Case_SLA_Escalation_BatchTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Escalation_Webhook_QueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "Escalation_Retry_SchedulableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseDeescalationPermissionTest", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "Case.Block_Deescalation_Without_Permission", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Support_Agent_Escalation_Access", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Support_Manager_Escalation_Access", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Escalation_Integration_Access", "status": "new", "action": "create" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "new", "action": "create" }
  ],
  "impacted": []
}
```
