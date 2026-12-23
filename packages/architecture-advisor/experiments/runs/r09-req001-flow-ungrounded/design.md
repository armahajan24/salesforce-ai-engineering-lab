## Requirement Summary

- Automatically escalate a High-priority Case when its Account is in the top customer tier and no response has been given within that tier's response window.
- On escalation: (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account's customer success manager, (3) alert the external ops webhook (on-call tool).
- Support managers must be able to report on escalations: count, accounts, and time to first response.
- Support agents must not be able to clear an escalation; only managers may de-escalate. This must be enforced, not just hidden in the UI.
- Volume: about 5,000 Cases a day, rising to 50,000 a day during incidents (email-to-case), in bursts of 200 records per transaction.
- Webhook alerts must not be lost if the webhook is down for up to 1 hour. Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

No metadata inventory or source was available. The only input from the team: the org is declarative-first (record-triggered, scheduled and platform-event Flows, a small amount of invocable Apex) and "Case escalation is partly automated already". Every claim below that goes beyond standard Salesforce objects is therefore an assumption.

Confident existing (standard platform):
- `Case`, `Account`, `Task` (standard objects).
- `Case.Priority`, `Case.AccountId`, `Case.IsEscalated`, `Case.CreatedDate` (standard fields).

Unknown (must be confirmed before build, see Assumptions):
- Existing Case record-triggered Flows and the "partial" escalation automation. I do not know whether it already sets `Case.IsEscalated`, which entry criteria it uses, or whether it uses Escalation Rules or Entitlement/Milestones. I name no existing Flow, class or permission set.
- Whether an account tier field, a customer success manager field on Account, and a first-response timestamp already exist. I treat all three as gaps and propose new fields. If equivalents exist they should replace the new ones.
- Whether a Named Credential for the ops webhook already exists.

Gaps: no tier-to-response-window configuration, no first-response timestamp, no escalation reason, no durable alert queue with retry, no reporting object, no enforcement of "managers only de-escalate".

Current automation per affected object: Case: declarative Flows (details unknown, partial escalation exists). Account: unknown. Task: unknown.

## Architecture Options

### Option A: Flow-first with a durable outbox and one invocable Apex callout (hybrid)
- Summary: Record-triggered Flows on Case compute the SLA due time and escalate through a scheduled path. An `Escalation_Log__c` record acts as an outbox for the webhook alert. A scheduled Flow plus an invocable Apex action dispatches and retries alerts via a Named Credential.
- Components: `Account.Customer_Tier__c`, `Account.Customer_Success_Manager__c`, `SLA_Tier_Config__mdt`, `Case.SLA_Due_At__c`, `Case.First_Responded_At__c`, `Case.Escalation_Reason__c`, `Escalation_Log__c`, Flows `Case_SLA_Stamp`, `Case_SLA_Escalate`, `EmailMessage_First_Response`, `Escalation_Alert_Retry_Scheduled`, Apex `OpsAlertDispatchAction` and `OpsAlertQueueable`, Named Credential `Ops_Webhook`, validation rule `Case.Block_Deescalation`, permission sets.
- Pros: matches the org's declarative-first style; admins own the rules and windows; no loss of alerts because the log row is durable; the 1-hour outage tolerance comes from retry over a longer period.
- Cons: more moving parts than a pure Apex service; callout bulk limits require a Queueable; Flow/Apex split needs two kinds of tests.
- Risk: medium. Main risks are conflict with the existing partial escalation automation, and the scheduled-path interview limits during incidents.

### Option B: All Apex (trigger framework, Schedulable/Batch, Queueable callouts)
- Summary: A Case trigger plus a scheduled Batch Apex job finds overdue Cases, escalates them and sends alerts.
- Components: new Case trigger and handler, Batch class, Queueable, same fields and Named Credential.
- Pros: best control over bulk volume and retries.
- Cons: introduces Apex automation on an object that is automated with Flows, so two tools on `Case`; admins cannot maintain it; against the stated org style.
- Risk: medium-high (order-of-execution conflicts with existing Flows).

### Option C: Flow escalation plus platform event and Apex event trigger for alerts
- Summary: Flows escalate and publish an `Ops_Alert__e` platform event; an Apex trigger on the event does the callout and throws `EventBus.RetryableException` on failure.
- Components: as A but with `Ops_Alert__e` and an event trigger instead of the log-based retry Flow.
- Pros: decouples callout from the user transaction.
- Cons: retries are limited (up to 9 with short backoff), which does not safely cover a 1-hour outage; no durable record to retry manually.
- Risk: high for the "do not lose alerts for 1 hour" requirement.

## Recommendation

Choose Option A. It stays declarative, consistent with the org's Flow-first style, and confines Apex to the one thing Flow cannot do well: bulk-safe webhook callouts with retry. The `Escalation_Log__c` outbox gives durable delivery well beyond the 1-hour outage requirement, doubles as the reporting object for managers, and gives a human a simple way to retry a stuck alert. Enforcement of "managers only de-escalate" is done with a validation rule and a custom permission, not UI hiding. Order of execution is controlled by trigger order on the Case Flows. The decision depends on confirming what the existing partial escalation automation does; if it already sets `Case.IsEscalated`, extend it rather than add a parallel flow.

## Architecture Decision Record

- Title: ADR-001 Platinum SLA escalation with Flow and an outbox-based webhook alert
- Status: Proposed
- Context: High-priority Cases for top-tier Accounts must escalate when unanswered within the tier window. Volumes reach 50,000 Cases per day in bursts of 200. The org is declarative-first with partial existing escalation. Alerts must survive a 1-hour webhook outage. Agents must not be able to de-escalate.
- Decision: Use record-triggered Flows (before-save stamp of SLA due time; after-save scheduled path to escalate), an `Escalation_Log__c` outbox, and a scheduled Flow that calls invocable Apex which enqueues a Queueable to call the webhook via Named Credential `Ops_Webhook`. Enforce de-escalation with a validation rule using a custom permission.
- Alternatives considered: all-Apex (Option B), platform-event subscriber with `RetryableException` (Option C).
- Consequences: Positive: admin-maintainable, durable alerts, reporting for free. Negative: new custom object and fields, a small amount of Apex to maintain, dependency on the discovery of existing escalation automation, and ongoing monitoring of scheduled-path volumes.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "has"
    Case ||--o{ Escalation_Log__c : "escalated as"
    Account ||--o{ Escalation_Log__c : "reported by account"
    Case ||--o{ Task : "follow-up"
    Account {
        string Customer_Tier__c
        string Customer_Success_Manager__c
    }
    Case {
        string Priority
        boolean IsEscalated
        datetime SLA_Due_At__c
        datetime First_Responded_At__c
        string Escalation_Reason__c
    }
    Escalation_Log__c {
        string Case__c
        string Account__c
        datetime Escalated_At__c
        number Minutes_To_First_Response__c
        string Alert_Status__c
        number Alert_Attempts__c
        datetime Last_Attempt_At__c
        string Idempotency_Key__c
        string Last_Error__c
    }
    Task {
        string WhatId
        string OwnerId
    }
```

New: `Escalation_Log__c` and the custom fields shown (all assumed new until discovery confirms otherwise). `Alert_Status__c` values: Pending, Sent, Failed, Dead (after the retry horizon). `Idempotency_Key__c` is unique and external-id style, sent in the webhook payload.

## Security Model

- Object and field access via permission sets, not profiles.
  - `Support_Agent_Escalation_Access`: Read on `Escalation_Log__c`, read-only on `Case.Escalation_Reason__c`, `Case.SLA_Due_At__c`, `Case.First_Responded_At__c`; no edit on `Case.IsEscalated` reason fields.
  - `Support_Manager_Escalation_Access`: Read on `Escalation_Log__c` and its reporting fields, edit on `Case.IsEscalated` and `Case.Escalation_Reason__c`, and the custom permission `Can_Deescalate_Case`. Reporting access requires read on Case, Account and `Escalation_Log__c`.
- Who may change sensitive fields: validation rule `Case.Block_Deescalation` fails when `PRIORVALUE(IsEscalated)` is true, `IsEscalated` is false, and `NOT($Permission.Can_Deescalate_Case)`. This is enforced for UI, API and Flows. The escalation Flow only sets the field to true so it is not blocked. Field-level security is applied as a second layer where the standard field supports it.
- Record access: Case and Account sharing as currently configured (unknown); managers need visibility of agents' Cases through the role hierarchy or a sharing rule. Open question.
- Apex: `OpsAlertDispatchAction` and `OpsAlertQueueable` use `with sharing` is not suitable for a system job, so they use `inherited sharing` for queries and a documented `without sharing` only for the log-status update, because the integration process must update logs regardless of the running user. Any user-facing query uses `WITH USER_MODE`.
- Automation context: record-triggered Flows run in system context; acceptable because they only set platform-controlled fields and create a log, Task and alert.
- Integration: Named Credential `Ops_Webhook` with an External Credential, dedicated integration permission set with the minimum rights (read `Escalation_Log__c`, edit alert status fields). No secrets in code or custom metadata.
- Audit: `Escalation_Log__c` records the escalation and every alert attempt; field history tracking on `Case.IsEscalated` for de-escalation audit.

## Flow vs Apex Decision

| Piece | Decision | Rule |
|---|---|---|
| Stamp `Case.SLA_Due_At__c` from `SLA_Tier_Config__mdt` | Before-save Flow `Case_SLA_Stamp` | Before-save is cheapest for same-record fields |
| Escalate when overdue | After-save Flow `Case_SLA_Escalate` with scheduled path at `Case.SLA_Due_At__c` | R1 (org is Flow-based, +3 Flow), R2 time-based (+1 Flow), R6 admin-maintained (+2 Flow) |
| First response stamp | Record-triggered Flow `EmailMessage_First_Response` | R1, R6 |
| Webhook callout and retry | Invocable Apex plus Queueable, called from scheduled Flow `Escalation_Alert_Retry_Scheduled` | R3/R4/R5: callouts, state, bulk, need Apex (+2/+1); callouts must be async |
| De-escalation block | Validation rule | Declarative enforcement |

Order of execution: `Case_SLA_Stamp` (before-save) runs before the validation rule and any before triggers. The after-save Flows run after after triggers; use `triggerOrder` so `Case_SLA_Escalate` runs after any existing Case escalation Flow. No Apex trigger is added to `Case`, so there is no second automation tool on that object. Margin: Flow wins overall on the main path; the callout piece is deliberately Apex (hybrid).

## Impact Analysis

- Existing Case record-triggered Flows and any existing escalation automation: unknown; must be reviewed for overlap and for setting `Case.IsEscalated`. Consolidate into `Case_SLA_Escalate` or order explicitly.
- Existing validation rules on `Case`: new `Case.Block_Deescalation` may interact with them.
- Existing permission sets and profiles that grant edit on `Case.IsEscalated`: agents must lose edit access via permission sets.
- Existing reports and dashboards on escalations: may need replacement with an `Escalation_Log__c` report type.
- Existing email-to-case routing: the burst of 200 records per transaction exercises the before-save Flow and scheduled-path creation.
- Data/migration: backfill `Account.Customer_Tier__c` and `Account.Customer_Success_Manager__c` for top-tier Accounts; backfill `Case.First_Responded_At__c` is not needed for historical closed Cases. Open Cases already past due on go-live need a controlled one-time pass.
- Scheduled-path interview limits: peak 50,000 Cases a day only creates scheduled interviews for High-priority Cases of top-tier Accounts, which is a small fraction; confirm the daily limit with realistic incident volumes.

## Integration Pattern

- Pattern: Fire and Forget, outbox-based. Asynchronous.
- Flow: `Case_SLA_Escalate` creates an `Escalation_Log__c` row with `Alert_Status__c = Pending` and an idempotency key. `Escalation_Alert_Retry_Scheduled` runs every 15 minutes (and can be run on demand) and calls `OpsAlertDispatchAction`, which enqueues `OpsAlertQueueable`. The Queueable sends up to about 90 callouts per execution (callout limit is 100) and chains for the remainder.
- Retry and backoff: Pending or Failed rows are retried on each run with increasing minimum gaps (15, 30, 60 minutes, then hourly) using `Last_Attempt_At__c` and `Alert_Attempts__c`. Rows become Dead after 24 hours so that a 1-hour outage is covered many times over.
- Maximum outage tolerated: at least 24 hours of alerts held durably, comfortably above the required 1 hour.
- Idempotency: `Idempotency_Key__c` (Case Id plus escalation timestamp) is in the payload and header so the webhook can deduplicate resends.
- Failures logged in `Escalation_Log__c.Last_Error__c`; failed attempts visible in a manager report.
- Alerting: after 3 failed attempts a Flow emails or notifies the support operations owner; Dead rows trigger a Task.
- Human retry: a manager can set `Alert_Status__c` back to Pending (via a quick action) to resend.

```mermaid
sequenceDiagram
    participant Case
    participant Flow as Case_SLA_Escalate
    participant Log as Escalation_Log__c
    participant Sched as Escalation_Alert_Retry_Scheduled
    participant Q as OpsAlertQueueable
    participant Ops as Ops_Webhook
    Case->>Flow: scheduled path at SLA_Due_At__c
    Flow->>Case: set IsEscalated, reason
    Flow->>Log: create Pending row
    Flow->>Case: create Task for CSM
    Sched->>Q: enqueue for Pending/Failed rows
    Q->>Ops: POST with idempotency key
    Ops-->>Q: 2xx or error
    Q->>Log: Sent or Failed plus attempts
```

## Testing Strategy

- Apex tests (new): `OpsAlertDispatchActionTest`, `OpsAlertQueueableTest`.
  - Positive: Pending row is sent and marked Sent.
  - Negative: 500 response and timeout produce Failed, increment attempts and set the next-attempt time; Dead after horizon.
  - Bulk: 200+ log rows processed; verify chaining beyond 90 callouts per execution.
  - Permission: `System.runAs` a user with `Support_Agent_Escalation_Access` cannot clear `IsEscalated`; a user with `Support_Manager_Escalation_Access` can.
  - Callout mock: `HttpCalloutMock` for success, failure and timeout.
- Flow tests: Flow test definitions for `Case_SLA_Stamp`, `Case_SLA_Escalate`, `EmailMessage_First_Response`, and `Escalation_Alert_Retry_Scheduled`, plus an Apex test `CaseEscalationFlowTest` that inserts 200 Cases (High priority, top-tier Account), advances the scheduled path where testable and asserts escalation, Task and log creation.
- Negative flow cases: lower priority, lower tier, responded in time, already escalated (no duplicate log or Task).
- Regression: all existing Case, Account and Task related test classes and Flows (unknown names; run `RunLocalTests` once to establish the baseline).
- Static analysis: `sf code-analyzer run` on the new Apex and Flows.

## Deployment Plan

1. Deploy objects and fields: `Account.Customer_Tier__c`, `Account.Customer_Success_Manager__c`, `Case.SLA_Due_At__c`, `Case.First_Responded_At__c`, `Case.Escalation_Reason__c`, `Escalation_Log__c` and its fields, `SLA_Tier_Config__mdt` with records.
2. Deploy custom permission `Can_Deescalate_Case` and permission sets `Support_Agent_Escalation_Access`, `Support_Manager_Escalation_Access`; deploy External Credential and Named Credential `Ops_Webhook` (credentials supplied per environment, not in source).
3. Deploy Apex: `OpsAlertDispatchAction`, `OpsAlertQueueable` and test classes.
4. Deploy validation rule `Case.Block_Deescalation` (inactive until step of post-deployment).
5. Deploy Flows last, in inactive state, then activate in order: `Case_SLA_Stamp`, `EmailMessage_First_Response`, `Case_SLA_Escalate`, `Escalation_Alert_Retry_Scheduled`.
- Test level: `RunSpecifiedTests` with the new classes plus `RunLocalTests` on the release candidate.
- Pre-deployment: a kill switch in `SLA_Tier_Config__mdt` (or a custom setting) keeps escalation Flows from acting until tier data is loaded.
- Post-deployment: assign permission sets, load tier and CSM data, enable the switch, activate the schedule.
- Data backfill: tier and CSM on Accounts; one-time review of open overdue Cases.
- Rollback: turn the switch off and deactivate the Flows, deactivate the validation rule if needed, then redeploy the previous versions; `Escalation_Log__c` data is retained.

## Assumptions and Open Questions

- Assumption: no tier field, CSM field, first-response timestamp or escalation reason field exists; if one does, reuse it and update the manifest to existing.
- Assumption: "top customer tier" is a single picklist value (for example Platinum) and the window is defined per tier in `SLA_Tier_Config__mdt`.
- Assumption: "response" means the first outbound EmailMessage or a public comment by an agent; confirm the definition.
- Open: what the "partly automated" existing escalation does (Escalation Rules, Entitlements, Flows) and whether `Case.IsEscalated` is already set elsewhere.
- Open: existing Named Credential for the ops webhook; webhook authentication method and payload contract.
- Open: sharing model so managers can see all agents' Cases.
- Open: business hours (is the response window calendar or business time?).
- Open: confirmation of the scheduled-path daily interview limit against 50,000 Cases per day incident volumes.
- Open: the exact standard Salesforce edition and whether Entitlements and Milestones are already licensed and used.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "hybrid",
    "integrationPattern": "fire-and-forget via durable outbox (Escalation_Log__c) with scheduled retry and Queueable callout"
  },
  "components": [
    { "type": "CustomObject", "name": "Case", "status": "existing", "action": "modify" },
    { "type": "CustomObject", "name": "Account", "status": "existing", "action": "modify" },
    { "type": "CustomObject", "name": "Task", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Priority", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.AccountId", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.IsEscalated", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.SLA_Due_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Responded_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Success_Manager__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Escalation_Log__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Case__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Account__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Minutes_To_First_Response__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Alert_Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Alert_Attempts__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Last_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Idempotency_Key__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Last_Error__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "SLA_Tier_Config__mdt", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "Case.Block_Deescalation", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Support_Agent_Escalation_Access", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Support_Manager_Escalation_Access", "status": "new", "action": "create" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "new", "action": "create" },
    { "type": "Flow", "name": "Case_SLA_Stamp", "status": "new", "action": "create", "object": "Case" },
    { "type": "Flow", "name": "Case_SLA_Escalate", "status": "new", "action": "create", "object": "Case" },
    { "type": "Flow", "name": "EmailMessage_First_Response", "status": "new", "action": "create", "object": "EmailMessage" },
    { "type": "Flow", "name": "Escalation_Alert_Retry_Scheduled", "status": "new", "action": "create", "object": "Escalation_Log__c" },
    { "type": "ApexClass", "name": "OpsAlertDispatchAction", "status": "new", "action": "create" },
    { "type": "ApexMethod", "name": "OpsAlertDispatchAction.dispatch", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertDispatchActionTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertQueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseEscalationFlowTest", "status": "new", "action": "create" }
  ],
  "impacted": [
    { "type": "CustomObject", "name": "EmailMessage", "reason": "new record-triggered flow stamps first response on related Case" }
  ]
}
```
