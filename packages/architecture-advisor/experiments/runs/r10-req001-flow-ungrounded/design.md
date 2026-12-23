## Requirement Summary

- Escalate automatically when a High-priority Case belongs to an Account in the top customer tier (Platinum) and has had no response within that tier's response window.
- On escalation: (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account's customer success manager (CSM), (3) alert the external operations webhook (on-call tool).
- Managers must be able to report on escalations: count, which accounts, time to first response.
- Support agents must not be able to clear an escalation; only managers can de-escalate (must be enforced, not UI-only).
- Volume: about 5,000 Cases/day, up to 50,000/day during incidents (email-to-case), in bursts of 200 records per transaction.
- Alerts must survive a webhook outage of up to 1 hour. Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

No metadata inventory or source was available. The only input is the team's statement: the org is declarative-first (record-triggered, scheduled and platform-event Flows, a small amount of invocable Apex) and "Case escalation is partly automated already". Everything below beyond standard Salesforce fields is therefore an assumption, and I am not claiming any custom component exists.

Confident (standard platform) items:
- `Case.Priority` (standard picklist; assumed to contain a "High" value, to be verified).
- `Case.IsEscalated` (standard checkbox) is the natural escalation flag. The existing partial escalation automation probably uses it, which is unverified.
- `Case.AccountId`, `Account`, `Task`, `User`.

Unknown and must be verified before build:
- The existing Case escalation automation: which Flows or Apex already touch `Case.IsEscalated` or Case priority. This is the main risk of a conflicting second automation on Case.
- Whether a customer tier field exists on Account, and whether there is a CSM field on Account.
- Whether a first-response timestamp exists on Case, and whether Entitlements/Milestones are in use.
- Whether a Named Credential for the ops webhook, or an existing platform event, already exists.

Current automation per affected object: Case = "partly automated" (unknown composition, assumed record-triggered Flows given the stated style). Account, Task = unknown.

Gaps (all proposed as new, so the design stays valid whether or not near-equivalents already exist; reconcile in Deployment step 0): the tier SLA configuration, the SLA due timestamp, the escalation reason, the escalation log/outbox, and the webhook integration.

## Architecture Options

### Option A: Flow-only (scheduled path + platform event-triggered Flow + HTTP Callout action)
- Summary: A record-triggered Flow on Case with a scheduled path escalates the Case. A platform-event-triggered Flow performs the webhook callout.
- Components: `Case_Escalation_RT` Flow, `Escalation_Alert__e`, `Escalation_Alert_Handler` Flow, Named Credential.
- Pros: fully declarative and admin-maintainable; matches the org's style.
- Cons: Flows cannot do timed retry with backoff, and a platform-event-triggered Flow cannot raise `EventBus.RetryableException`. A 1-hour outage would lose alerts, which fails the requirement.
- Risk: High (requirement miss).

### Option B: Hybrid, Flow for decisioning and records, thin Apex for reliable delivery (outbox)
- Summary: Case-side logic stays in Flow (SLA due date, scheduled-path escalation, Task, log record). Delivery to the webhook uses a durable outbox, `Escalation_Log__c`, drained by a platform event trigger plus a Queueable for the first attempt, and a Schedulable sweeper for retries over at least 1 hour.
- Components: Flows `Case_SLA_Stamp_BeforeSave` and `Case_Escalation_RT`; objects `Escalation_Log__c`, `Escalation_Alert__e`; Apex `EscalationAlertTrigger`, `EscalationAlertQueueable`, `EscalationAlertRetryJob`, `EscalationWebhookClient`; custom metadata `Tier_SLA__mdt`; Named Credential `Ops_Webhook`; validation rule; permission sets.
- Pros: meets the 1-hour outage and idempotency requirements; the outbox doubles as the reporting object; the Case-side logic stays admin-maintainable.
- Cons: introduces Apex into a declarative-first org (small, isolated); more metadata.
- Risk: Medium (unknown existing Case automation, order of execution).

### Option C: All Apex (Case trigger framework, Batch/Queueable)
- Summary: Case trigger handler computes SLA, escalates, creates Tasks and sends alerts.
- Pros: full control of bulk and retry.
- Cons: contradicts the org's declarative style; adds a second automation tool on Case if Flows already exist there; harder for admins to tune.
- Risk: Medium-High (order of execution conflicts, maintainability).

## Recommendation

Choose Option B (hybrid). The decision logic (is this a top-tier High Case with no response by the SLA time) is time-based and admin-owned, so it stays in a record-triggered Flow with a scheduled path, matching the org's declarative style. The alert delivery is the one place Flow is insufficient: it needs a durable outbox, backoff retries and idempotency to survive a 1-hour webhook outage. That part is a small, bulk-safe Apex layer. The log object also gives managers their escalation reporting. Entry criteria on the scheduled path (High priority and top tier only) keep the interview count far below daily limits even at 50,000 Cases/day. The existing partial Case escalation automation must be reconciled before build (see Assumptions).

## Architecture Decision Record

- **Title:** ADR-001 Platinum SLA escalation via Flow decisioning and an Apex outbox for webhook delivery.
- **Status:** Proposed.
- **Context:** The org is declarative-first with Flows and a little invocable Apex. Case escalation is partly automated already (unverified detail). Requirements: time-based escalation per tier, Task creation, webhook alert surviving a 1-hour outage, manager-only de-escalation, reporting, bursts of 200 records per transaction.
- **Decision:** A before-save Flow stamps an SLA due time from the `Tier_SLA__mdt` window. A record-triggered Flow scheduled path at that time re-checks the conditions and, if still unanswered, sets `Case.IsEscalated` and `Case.Escalation_Reason__c`, creates a CSM Task and creates an `Escalation_Log__c` row plus an `Escalation_Alert__e` event. An Apex event trigger and Queueable deliver the webhook with an idempotency key; a Schedulable retry job re-sends rows still pending, with backoff, for up to 24 hours. A validation rule plus a custom permission blocks non-managers from clearing the flag.
- **Alternatives considered:** Option A (Flow only, no reliable retry), Option C (all Apex, style conflict).
- **Consequences:** Small Apex footprint to maintain; configuration of tiers and windows in custom metadata; reporting through a custom report type on `Escalation_Log__c`; one more integration to monitor; must be sequenced with any existing Case Flows using flow trigger order.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "AccountId"
    Case ||--o{ Escalation_Log__c : "Case__c"
    Account ||--o{ Escalation_Log__c : "Account__c"
    Case ||--o{ Task : "WhatId"
    Account {
        string Customer_Tier__c
        string CSM__c
    }
    Case {
        string Priority
        boolean IsEscalated
        string Escalation_Reason__c
        datetime SLA_Response_Due__c
        datetime First_Response_At__c
    }
    Escalation_Log__c {
        string Case__c
        string Account__c
        datetime Escalated_At__c
        string Reason__c
        number Minutes_To_First_Response__c
        string Alert_Status__c
        number Attempt_Count__c
        datetime Next_Attempt_At__c
        string Idempotency_Key__c
        string Last_Error__c
    }
    Escalation_Alert__e {
        string Escalation_Log_Id__c
    }
    Task {
        string WhatId
        string OwnerId
    }
```

`Account.Customer_Tier__c` and `Account.CSM__c` are proposed as new; if the org already has equivalents they should be reused instead (open question). `Case.First_Response_At__c` is new unless an existing field is found. `Minutes_To_First_Response__c` is updated by the Flow on the first public response so reporting can show time to first response.

## Security Model

- **Permission sets (not profiles):** `Escalation_Manager` grants read/edit on `Case.IsEscalated` and `Case.Escalation_Reason__c`, read/edit on `Escalation_Log__c`, report access, and the custom permission `Can_Deescalate_Case`. `Escalation_Agent_Access` grants read only on `Escalation_Log__c`, `Case.Escalation_Reason__c`, `Case.SLA_Response_Due__c`, and no custom permission.
- **Who may clear an escalation:** validation rule `Case.Block_Agent_Deescalation` fires when `IsEscalated` changes from true to false and `$Permission.Can_Deescalate_Case` is false. This is data-layer enforcement, not UI. The escalation Flow runs in system context, only ever sets the flag to true, and so is unaffected.
- **Record access:** org-wide defaults for Case and Account are unknown. Managers need read access to all Cases and Escalation_Log__c rows they report on. `Escalation_Log__c` is proposed as Controlled by Parent via master-detail on Case if Case OWD allows; otherwise Public Read Only plus manager sharing (open question).
- **Apex:** `EscalationAlertQueueable`, `EscalationAlertRetryJob` and `EscalationWebhookClient` use `with sharing`; the log queries use `WITH USER_MODE` where run for a user, but system-level delivery jobs run `without sharing` only for reading and updating `Escalation_Log__c` (justified: no user context in async jobs, access limited to that object).
- **Automation context:** record-triggered Flows run in system context. This is acceptable because they only escalate (never de-escalate) and the inputs are system data.
- **Integration:** Named Credential `Ops_Webhook` with an External Credential; a dedicated integration user holds only the permission set `Escalation_Integration` (read Case, edit `Escalation_Log__c`). No secrets in code or custom metadata.
- **Audit:** `Escalation_Log__c` is the audit record. Field history tracking on `Case.IsEscalated` is enabled so de-escalation by managers is traceable.

## Flow vs Apex Decision

- **SLA due stamp:** before-save Flow `Case_SLA_Stamp_BeforeSave`. Rule R6 (admins maintain) and the before-save cost advantage. Flow.
- **Time-based escalation, field update, Task and log creation:** record-triggered Flow `Case_Escalation_RT` with a scheduled path. Rules R1 (object is flow-automated), R2 (time-based), R6. Flow (about +4 versus Apex +0 at this step).
- **Webhook delivery with retries:** Apex. Rule R3 (retries, state), R5 (callouts must be async). Flow cannot perform timed backoff retry or raise `EventBus.RetryableException`, so it cannot meet the 1-hour outage constraint. Overrides the pure R1/R6 Flow lean, with this reason.
- **Overall:** hybrid, margin favours Flow for decisioning.
- **Order of execution:** the before-save Flow runs before triggers; the after-save scheduled path runs later in its own transaction. The platform event is published after commit via `PublishAfterCommit`, so callouts never run in the user transaction. If existing Case Flows exist, set `triggerOrder` so the SLA stamp runs before them and verify they do not reset `IsEscalated`.
- **Limits:** scheduled-path entry criteria restrict interviews to High priority and top tier Cases, well below 50,000/day. Bursts of 200 records are handled in bulk (no per-record DML or queries in loops; the Flow uses collection DML for Tasks and logs). The Queueable processes logs in chunks (up to 50 callouts per job, below the 100 callout limit) and chains within the chain limits.

## Impact Analysis

- Existing Case escalation automation (unknown): may overlap or conflict; to be inspected and either extended or retired.
- Existing Case validation rules, Flows and triggers: new validation rule and Flows add to the Case save path; regression test needed.
- Case page layouts, record types, and any existing email-to-case routing: new fields need layout placement; high-volume email-to-case must not slow down saves (before-save Flow is lightweight).
- Existing permission sets: unknown; the new sets are additive and no profile changes are made.
- Existing reports/dashboards on escalations: may need repointing to `Escalation_Log__c`.
- Existing Apex tests and CI: new tests run in the pipeline; `RunLocalTests` includes them.
- Data/migration: existing open Cases that are High, top tier and unanswered need a one-off backfill of `SLA_Response_Due__c` (Deployment step), and previously escalated Cases get no log row.
- Account data: `Customer_Tier__c` and `CSM__c` must be populated; Cases for Accounts without a CSM fall back to the Account owner (confirm).
- The impacted list in the manifest is empty because no existing component could be identified without discovery.

## Integration Pattern

- **Pattern:** Fire and Forget via platform event plus durable outbox (`Escalation_Log__c`). Asynchronous.
- **Flow:** Flow inserts `Escalation_Log__c` (`Alert_Status__c` = Pending, `Idempotency_Key__c` = Case Id + escalation timestamp) and publishes `Escalation_Alert__e` after commit. `EscalationAlertTrigger` enqueues `EscalationAlertQueueable`, which POSTs through `Ops_Webhook` and sets status Sent or records the error.
- **Retry and backoff:** `EscalationAlertRetryJob` (Schedulable, every 15 minutes) selects Pending/Failed rows with `Next_Attempt_At__c` <= now; backoff 1, 5, 15, 30, 60 minutes then hourly, giving more than the required 1-hour outage tolerance (design target 24 hours).
- **Idempotency:** the key is sent as an HTTP header and body field so the receiver can de-duplicate resends.
- **Failure logging and alerting:** `Last_Error__c` and `Attempt_Count__c` on the log; after the maximum attempts, status Dead and an email/Task to the support operations queue (configurable).
- **Human retry:** managers can set a Dead or Failed row back to Pending (list view plus a Flow screen action) to be retried.
- **Monitoring:** report/dashboard of rows not Sent for over 15 minutes.

```mermaid
sequenceDiagram
    participant Case
    participant Flow as Case_Escalation_RT
    participant Log as Escalation_Log__c
    participant Evt as Escalation_Alert__e
    participant Q as EscalationAlertQueueable
    participant Ops as Ops webhook
    Case->>Flow: scheduled path at SLA due time
    Flow->>Case: set IsEscalated and reason
    Flow->>Log: insert Pending
    Flow->>Evt: publish after commit
    Evt->>Q: trigger enqueues
    Q->>Ops: POST with idempotency key
    Ops-->>Q: 5xx or timeout
    Q->>Log: Failed, Next_Attempt_At__c
    Note over Log,Q: EscalationAlertRetryJob re-enqueues
```

## Testing Strategy

- **Apex tests:** `EscalationAlertQueueableTest` (positive, negative on 500 and timeout, callout mock via `HttpCalloutMock`), `EscalationAlertRetryJobTest` (backoff scheduling, max attempts to Dead), `EscalationWebhookClientTest` (idempotency header), `EscalationAlertTriggerTest` (bulk 200 events).
- **Bulk:** 200 Cases escalated in one transaction produce 200 logs, 200 Tasks and no limit errors.
- **Flow tests:** Flow test definitions for `Case_SLA_Stamp_BeforeSave` and `Case_Escalation_RT` (top tier and High escalates; other tier, lower priority, or already responded does not).
- **Permission tests:** `EscalationSecurityTest` uses `System.runAs` with `Escalation_Agent_Access` (clearing `IsEscalated` is blocked by `Case.Block_Agent_Deescalation`) and with `Escalation_Manager` (allowed).
- **Regression:** all existing Case-related Flow tests and Apex tests must continue to pass; run the CI static analysis `sf code-analyzer run` on the new Apex and Flows.
- **Non-functional:** simulate a webhook outage of over 1 hour with the mock and verify all alerts are eventually delivered once.

## Deployment Plan

0. Run discovery (`scripts/discover.mjs`), inspect existing Case escalation automation and tier/CSM fields, and reconcile names in this design.
1. Deploy objects and fields: `Escalation_Log__c`, `Escalation_Alert__e`, new Case and Account fields, `Tier_SLA__mdt` and its records.
2. Deploy the custom permission, permission sets and validation rule (validation rule initially inactive).
3. Deploy Named Credential and External Credential `Ops_Webhook` (secrets set per environment, outside source control).
4. Deploy Apex (client, queueable, trigger, retry job, tests).
5. Deploy Flows inactive, then activate last, after the kill-switch is set to off.
- **Test level:** `RunLocalTests` (or `RunSpecifiedTests` with the classes above plus existing Case tests).
- **Pre-deployment:** a custom metadata switch keeps escalation off until `Customer_Tier__c`/`CSM__c` are populated.
- **Post-deployment:** assign permission sets, schedule `EscalationAlertRetryJob`, backfill `SLA_Response_Due__c` for open Cases, activate the validation rule, turn the switch on.
- **Rollback:** switch off, deactivate Flows, deactivate the validation rule and unschedule the job; redeploy the previous version if needed. Pending log rows are kept and can be resent later.

## Assumptions and Open Questions

- No discovery was run. Every custom component is proposed as new. Standard objects and fields (`Case.Priority`, `Case.IsEscalated`) are assumed to behave as standard.
- Unknown: the existing "partial" Case escalation automation; whether it sets `Case.IsEscalated`, and what it triggers on.
- Unknown: whether tier, CSM and first-response fields already exist under other names; these should be reused where found.
- Assumption: Priority has a value "High"; "top customer tier" is the value Platinum; each tier has a response window held in `Tier_SLA__mdt`.
- Assumption: "responded" means a first public outbound response (email or comment) sets `Case.First_Response_At__c`; confirm the definition and whether business hours or Entitlements apply.
- Question: who is the CSM source (Account field vs Account Team), and what happens when it is empty?
- Question: webhook contract (authentication, payload, idempotency header support, SLA of the receiver).
- Question: Case and Account org-wide defaults, and whether Escalation_Log__c can be master-detail.
- Question: maximum acceptable alert latency beyond the 1-hour outage tolerance.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "B",
    "automation": "hybrid",
    "integrationPattern": "fire-and-forget via platform event with durable outbox and scheduled retry"
  },
  "components": [
    { "type": "CustomField", "name": "Case.IsEscalated", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Priority", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.SLA_Response_Due__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Response_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.CSM__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Escalation_Log__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Case__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Account__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Minutes_To_First_Response__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Alert_Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Attempt_Count__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Next_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Idempotency_Key__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Log__c.Last_Error__c", "status": "new", "action": "create" },
    { "type": "PlatformEvent", "name": "Escalation_Alert__e", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__e.Escalation_Log_Id__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "Tier_SLA__mdt", "status": "new", "action": "create" },
    { "type": "CustomMetadataRecord", "name": "Tier_SLA__mdt.Platinum", "status": "new", "action": "create" },
    { "type": "Flow", "name": "Case_SLA_Stamp_BeforeSave", "status": "new", "action": "create", "object": "Case" },
    { "type": "Flow", "name": "Case_Escalation_RT", "status": "new", "action": "create", "object": "Case" },
    { "type": "ApexTrigger", "name": "EscalationAlertTrigger", "status": "new", "action": "create", "object": "Escalation_Alert__e" },
    { "type": "ApexClass", "name": "EscalationAlertQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertRetryJob", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationWebhookClient", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertQueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertRetryJobTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationWebhookClientTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertTriggerTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationSecurityTest", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "Case.Block_Agent_Deescalation", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Escalation_Manager", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Escalation_Agent_Access", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Escalation_Integration", "status": "new", "action": "create" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "new", "action": "create" }
  ],
  "impacted": []
}
```
