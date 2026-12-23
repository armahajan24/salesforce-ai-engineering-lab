## Requirement Summary

- Escalate a Case automatically when Case.Priority is High, the Account tier is the top tier (`Account.Customer_Tier__c` = Platinum) and nobody has responded by the tier's response window (`Case.Response_Due__c`, already derived from `Support_Settings__c.Platinum_Response_Hours__c`).
- Escalation actions: (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account CSM (`Account.CSM__c`), (3) alert the external ops webhook (named credential `Ops_Alerts_API`).
- Managers must be able to report on escalations: count, accounts, time to first response.
- Agents must not be able to clear an escalation; only managers de-escalate (must be enforced, not UI-only).
- Volume: ~5,000 Cases/day, up to 50,000/day during incidents, in bursts of 200 records per transaction. Only the Platinum + High subset escalates, but all Cases pass through the Case automation.
- Alerts must survive a webhook outage of up to 1 hour. Everything must deploy and test through the existing CI pipeline.

## Discovery Findings

The org is flow-heavy and already contains most of this requirement. Findings come from the source, not only the inventory.

Existing and reusable:
- `Case.Escalation_Status__c` (restricted picklist None/Pending/Escalated), `Case.Responded__c`, `Case.Response_Due__c`, `Account.Customer_Tier__c` (Platinum/Gold/Silver), `Account.CSM__c` (Lookup to User).
- `Support_Settings__c` (custom setting) with `Platinum_Response_Hours__c`, `Gold_Response_Hours__c`, `Default_Response_Hours__c`.
- Case automation (no triggers, no validation rules):
  - `Case_Before_Save_Set_Response_Due` (before-save, Create, order 10): sets `Response_Due__c` from the tier hours. Platinum window is already modelled.
  - `Case_Before_Save_Mark_Responded` (before-save, Update, order 20): sets `Responded__c` = true when Status is not New.
  - `Case_Scheduled_Response_Check` (scheduled, daily 06:00Z): selects Cases with `Responded__c` = false, `Escalation_Status__c` = None and `IsClosed` = false, and sets `Pending` if overdue.
  - `Case_After_Save_Escalation_Actions` (after-save, Update, order 10): when `Escalation_Status__c` changes to Escalated it calls subflow `Sub_Create_Followup_Task` with owner `Account.CSM__c`, then publishes `Ops_Alert__e`.
- `Ops_Alert__e` -> `Ops_Alert_Event_Handler` (platform-event flow) -> `OpsAlertCalloutAction.send` (invocable, `callout=true`, `with sharing`) -> `callout:Ops_Alerts_API/v1/alerts`.
- Permission sets `Service_Agent` and `Service_Lead`. Named credential `Ops_Alerts_API`.

Gaps (this is where the design work is):
1. **Nothing ever sets Escalated.** The daily check only sets Pending, for every tier and priority (no `Priority` or tier filter). Escalated is set only by hand, so the existing task and alert flow never fires automatically.
2. **Latency.** A once-a-day scheduled flow cannot honour a Platinum window measured in hours.
3. **No escalation reason, no escalated timestamp, no first-response timestamp.** Reporting on "how long until first response" is not possible (`Responded__c` is a boolean).
4. **Agents can clear escalations.** `Service_Agent` has edit on `Case.Escalation_Status__c`, and Case OWD is ReadWrite. There is no validation rule.
5. **Alerts can be lost.** `OpsAlertCalloutAction.send` ignores the HTTP status and does not catch exceptions. A non-2xx response or a callout exception ends the platform-event flow interview, and the alert is gone. It also makes one callout per request with no cap, so a batch of more than 100 events exceeds the 100-callout limit.
6. `Mark_Responded` treats any Status change away from New as a response. This is a business-rule caveat for "first response" accuracy.

## Architecture Options

### Option A: Flow-only extension
- Summary: add a record-triggered flow with a scheduled path on `Response_Due__c` that sets Escalated, and reuse the existing actions unchanged.
- Components: new `Case_After_Save_Platinum_Escalation`; new fields `Case.Escalation_Reason__c`, `Case.Escalated_At__c`; validation rule `Case.Escalation_Lock`; permission set edits.
- Pros: smallest change, admin-maintainable, follows org style.
- Cons: does not meet the 1-hour outage requirement. A flow-subscribed platform event has no retry, and a failed callout is lost.
- Risk: medium. Fails a stated constraint.

### Option B: Flow for decisioning, durable outbox with retry in Apex (hybrid)
- Summary: Option A plus hardening of the delivery leg. `OpsAlertCalloutAction` checks the response and, on failure or over-cap, writes `Ops_Alert_Retry__c` records. A scheduled batch class retries them with backoff for up to 24 hours.
- Components: everything in A, plus `Ops_Alert_Retry__c`, `OpsAlertRetryBatch`, `OpsAlertRetrySchedulable`, and `Case.First_Response_At__c`.
- Pros: meets all constraints, reuses every existing component, and keeps the decision logic in Flow where the object already lives.
- Cons: introduces a small Apex retry service and a new object.
- Risk: low to medium.

### Option C: Replace the event flow with an Apex trigger on `Ops_Alert__e`
- Summary: subscribe with an Apex trigger and use `EventBus.RetryableException`.
- Pros: built-in replay.
- Cons: at most 9 retries, spaced in seconds to minutes, so it will not bridge 1 hour. It adds a second automation tool on the event and discards a working flow.
- Risk: high. Misses the constraint and increases churn.

## Recommendation

Choose **Option B**. The org already automates Case in record-triggered flows, so the escalation decision stays in Flow (a new scheduled path on `Response_Due__c`, so it fires at the due time instead of once a day). Task creation and the alert publish are reused through `Case_After_Save_Escalation_Actions`. Apex is added only where Flow cannot meet the constraints: a durable retry queue (`Ops_Alert_Retry__c`) and a bulk-safe callout action that respects the 100-callout limit and records failures. A validation rule plus a custom permission enforces "only managers de-escalate", and `Service_Agent` loses edit on `Case.Escalation_Status__c`.

## Architecture Decision Record

- **Title:** Automatic Platinum SLA escalation with durable ops alerting.
- **Status:** Proposed.
- **Context:** Most of the escalation chain exists, but nothing sets Escalated, the check runs daily, agents can edit the status, and the webhook leg drops alerts on failure. Volume reaches 50,000 Cases/day in bursts of 200.
- **Decision:** Add a record-triggered flow with a scheduled path (fires at `Response_Due__c`) that sets Escalated, reason and timestamp. Reuse `Case_After_Save_Escalation_Actions` for the Task and event. Harden `OpsAlertCalloutAction` and add a retry outbox. Lock de-escalation with a validation rule and the custom permission `Case_Deescalate`.
- **Alternatives considered:** Option A (fails the outage constraint) and Option C (retry window too short, second automation tool on the event).
- **Consequences:** One new object and three small Apex classes to maintain. Reporting becomes possible through three new Case fields. `Service_Agent` loses edit on the status field, so any agent process that relied on it changes. The old daily check still sets Pending as a backstop and is left in place.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : has
    Case ||--o{ Ops_Alert_Retry__c : "alerts pending"
    Account {
        picklist Customer_Tier__c
        lookup CSM__c
    }
    Case {
        picklist Escalation_Status__c
        checkbox Responded__c
        datetime Response_Due__c
        picklist Escalation_Reason__c
        datetime Escalated_At__c
        datetime First_Response_At__c
    }
    Ops_Alert_Retry__c {
        text Case_Id__c
        text Message__c
        text Severity__c
        picklist Status__c
        number Attempts__c
        datetime Next_Attempt__c
        text Last_Error__c
    }
    Ops_Alert__e {
        text Case_Id__c
        text Message__c
        text Severity__c
    }
    Support_Settings__c {
        number Platinum_Response_Hours__c
        number Gold_Response_Hours__c
        number Default_Response_Hours__c
    }
```

`Ops_Alert_Retry__c` is deliberately not a lookup to Case (the event carries a text Case Id), so a deleted Case cannot block retries. Reports on escalations use the Case fields above with the Account relationship (standard report type "Cases with Accounts").

## Security Model

- **Object and field access (permission sets, not profiles):**
  - `Service_Agent`: change `Case.Escalation_Status__c` from editable to read-only. Add read-only on `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Response_At__c`.
  - `Service_Lead`: keep edit on `Case.Escalation_Status__c`; add read on the three new fields; add the custom permission `Case_Deescalate` (new, assigned only to managers). Reporting access: `Service_Lead` already has Case viewAll, so managers' reports cover all Cases.
  - `Ops_Alert_Retry__c`: no access for agents or leads (operational data). Access only for the integration/automation context and admins.
- **Enforcement of "agents cannot de-escalate":** field-level security (agents read-only) plus validation rule `Case.Escalation_Lock`: block a change of `Escalation_Status__c` away from Escalated unless `$Permission.Case_Deescalate` is true. Validation rules run for flow DML too, and automation only moves None/Pending to Escalated, so it is unaffected. This is real enforcement, not UI-only.
- **Record access:** Case OWD is ReadWrite and Account OWD is Read; no change. Reports need no extra sharing.
- **Apex:** the existing `OpsAlertCalloutAction` stays `with sharing`. The new retry classes use `with sharing`; their queries on `Ops_Alert_Retry__c` use `WITH USER_MODE` and the scheduled job runs as an integration/automation user that holds an admin-managed permission set granting access to that object. No `without sharing`.
- **Automation context:** record-triggered flows run in system context. That is acceptable: they only perform the defined escalation, and the validation rule still applies.
- **Integration:** the existing Named Credential `Ops_Alerts_API` with external credential `Ops_Alerts_Auth` is reused; no secrets in code or metadata. The retry job runs as a dedicated automation user with minimum permissions.
- **Audit:** `Escalated_At__c`, `Escalation_Reason__c` and Case field history on `Escalation_Status__c` (enable history tracking) explain each decision later.

## Flow vs Apex Decision

- **Escalation decision: Flow.** Rule R1 (Case is automated by record-triggered flows with no triggers: Flow +3) and R2 (time-based: Flow +1, scheduled path) and R6 (admins maintain: +2). The new flow `Case_After_Save_Platinum_Escalation` is record-triggered (Create/Update) with entry criteria Priority = High, Account tier Platinum, `Responded__c` = false, `Escalation_Status__c` None or Pending, and a scheduled path at `Response_Due__c` + 0 hours. At fire time it re-checks `Responded__c` and `IsClosed`, then sets Escalated, `Escalation_Reason__c` and `Escalated_At__c`. The scheduled path runs per record as its own interview, so 200-record bursts do not hit per-transaction limits; the daily scheduled-path interview allowance comfortably covers the Platinum + High subset even at 50,000 Cases/day.
- **Task and alert publish: reuse Flow.** `Case_After_Save_Escalation_Actions` fires on the status change. It is updated to include the reason in `Message__c`. Rule R5 (callouts neutral) is handled by the existing async platform-event path.
- **Delivery and retry: Apex.** Rule R3 (retries and state) and the callout limits in `references/flow-vs-apex.md`. `OpsAlertCalloutAction.send` is made bulk-safe: it checks the status code, caps callouts per transaction below 100, and for failures or overflow inserts `Ops_Alert_Retry__c` records (DML after callouts). `OpsAlertRetryBatch` (`Database.Batchable`, `Database.AllowsCallouts`) retries due records, scheduled by `OpsAlertRetrySchedulable` every 15 minutes.
- **First response timestamp: Flow.** `Case_Before_Save_Mark_Responded` (order 20) also sets `First_Response_At__c`. This is a before-save field set on the same record, the cheapest option.
- **Order-of-execution impact:** the new flow is after-save. Its scheduled path update to Escalated triggers `Case_After_Save_Escalation_Actions` (order 10). To keep order explicit, give the new flow `triggerOrder` 20 on after-save so it runs after the existing after-save flow on the same event. No triggers exist on Case. The validation rule `Case.Escalation_Lock` runs after before-save flows and before after-save flows. The daily `Case_Scheduled_Response_Check` can set Pending first; the new entry criteria accept Pending, so no conflict.

## Impact Analysis

- `Case_After_Save_Escalation_Actions`: modified (message text includes the reason). Behavioural change: it now fires automatically, so volume of Tasks and events rises to the Platinum + High subset. It depends on `Account.CSM__c`; if CSM is blank the Task has no owner (see Open Questions).
- `Sub_Create_Followup_Task`: reused unchanged.
- `Case_Before_Save_Mark_Responded`: modified to stamp `First_Response_At__c`. Existing behaviour unchanged.
- `Case_Scheduled_Response_Check`: unchanged; still sets Pending for all overdue Cases. Pending is not consumed by anything else.
- `Case_Before_Save_Set_Response_Due`: unchanged; the Platinum window comes from `Support_Settings__c.Platinum_Response_Hours__c`. Note it only fires on Create, so a Case whose Priority becomes High later keeps its original due time.
- `Ops_Alert_Event_Handler`: unchanged; it still calls `OpsAlertCalloutAction`.
- `OpsAlertCalloutAction` and `OpsAlertCalloutActionTest`: modified. The request/response contract of `send` is kept so the flow does not change.
- `Service_Agent`, `Service_Lead`: modified as described.
- Data and migration: new fields are blank on existing Cases. Backfill is optional: `Escalated_At__c` for Cases already Escalated (use `LastModifiedDate` as an approximation), and `First_Response_At__c` is not derivable for historical Cases, so reports start from go-live.
- Bulk and limits: no Case triggers exist, so there is no trigger-framework interaction. Flow interviews are bulkified by the platform for 200-record transactions.

## Integration Pattern

- **Pattern:** Fire and Forget, via platform event with a persistent outbox and retry (a transactional outbox).
- **Sync/async:** asynchronous. `Ops_Alert__e` is published after commit; the handler flow performs the callout outside the user transaction.
- **Retry and backoff:** a failed callout creates `Ops_Alert_Retry__c` (Status Pending, Attempts 0). `OpsAlertRetryBatch` runs every 15 minutes, retries records whose `Next_Attempt__c` is due, and backs off (15, 30, 60 minutes, then hourly). Maximum tolerated outage: 24 hours of retrying (well beyond the 1-hour requirement); after that the record becomes Failed.
- **Idempotency:** the payload includes the Case Id and the retry record Id as an idempotency key (`Case_Id__c` + escalation timestamp). The receiver should deduplicate; this is an open question.
- **Failure logging:** `Last_Error__c`, `Attempts__c` and `Status__c` on `Ops_Alert_Retry__c`.
- **Alerting:** a record reaching Failed (or Attempts above a threshold) sends an email to the support operations distribution list (to be set as a custom label or setting) and shows on a report.
- **Manual retry:** an admin sets Status back to Pending and `Next_Attempt__c` to now; the next batch run picks it up.

```mermaid
sequenceDiagram
    participant S as Case_After_Save_Platinum_Escalation
    participant E as Case_After_Save_Escalation_Actions
    participant P as Ops_Alert__e
    participant H as Ops_Alert_Event_Handler
    participant A as OpsAlertCalloutAction
    participant R as Ops_Alert_Retry__c
    participant W as Ops_Alerts_API
    S->>E: Escalation_Status__c = Escalated
    E->>P: publish alert (and create CSM Task)
    P->>H: deliver
    H->>A: send
    A->>W: POST /v1/alerts
    alt non-2xx or exception
        A->>R: insert Pending retry
        R-->>A: OpsAlertRetryBatch retries every 15 min
    end
```

## Testing Strategy

- **Apex (new and changed):**
  - `OpsAlertCalloutActionTest` (changed): positive (202 mock), negative (500 mock and a callout exception create `Ops_Alert_Retry__c`), bulk (200 requests: assert no more than the cap are called and the rest become retry records), permission (`System.runAs` a user with the `Service_Agent` permission set).
  - `OpsAlertRetryBatchTest` (new): retry success flips Status to Sent; failure increments Attempts and moves `Next_Attempt__c`; exhaustion sets Failed; 200+ record bulk run; uses `HttpCalloutMock`.
  - `OpsAlertRetrySchedulableTest` can be folded into `OpsAlertRetryBatchTest` (schedule registration).
- **Flow tests:** Flow test definitions (or an Apex test class `PlatinumEscalationFlowTest`) for `Case_After_Save_Platinum_Escalation`: Platinum + High overdue escalates; Gold or Medium priority does not; Responded Cases do not; closed Cases do not; 200 Cases inserted in one transaction. Same for the changed `Case_Before_Save_Mark_Responded` (stamps `First_Response_At__c` once) and `Case_After_Save_Escalation_Actions`.
- **Permission tests:** an agent (`Service_Agent`) cannot set Escalation_Status__c from Escalated to None (field read-only and validation rule); a manager with `Service_Lead` plus `Case_Deescalate` can; a manager without the custom permission cannot.
- **Regression:** `OpsAlertCalloutActionTest` existing method `postsAlert`, and all Case DML in other test classes in the org, must keep passing, since the validation rule and new flow apply to them.
- **Static analysis:** `sf code-analyzer run` on `OpsAlertCalloutAction`, `OpsAlertRetryBatch`, `OpsAlertRetrySchedulable` and the changed and new Flows.

## Deployment Plan

1. Deploy fields: `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Response_At__c`; object `Ops_Alert_Retry__c` and its fields; the custom permission `Case_Deescalate`.
2. Deploy permission sets `Service_Agent` and `Service_Lead` (field and custom-permission changes).
3. Deploy Apex: `OpsAlertCalloutAction`, `OpsAlertRetryBatch`, `OpsAlertRetrySchedulable` and tests.
4. Deploy Flows: modified `Case_Before_Save_Mark_Responded`, modified `Case_After_Save_Escalation_Actions`, then new `Case_After_Save_Platinum_Escalation` deployed inactive.
5. Deploy validation rule `Case.Escalation_Lock` (initially inactive).
- **Test level:** `RunSpecifiedTests` with `OpsAlertCalloutActionTest`, `OpsAlertRetryBatchTest` and `PlatinumEscalationFlowTest`, then `RunLocalTests` for the production release.
- **Pre-deployment:** keep the new flow and rule inactive until data and permission assignments are ready (the switch is activation itself).
- **Post-deployment:** assign `Case_Deescalate` to managers (through `Service_Lead` assignments), register the schedule for `OpsAlertRetrySchedulable` (every 15 minutes), activate the validation rule, then activate `Case_After_Save_Platinum_Escalation`. Optional backfill of `Escalated_At__c`.
- **Rollback:** deactivate `Case_After_Save_Platinum_Escalation` and the validation rule, abort the scheduled job, then redeploy the previous versions of the changed Apex, flows and permission sets. New fields and the object can stay (additive).

## Assumptions and Open Questions

- "Top customer tier" is taken to be `Platinum`, and "High priority" the standard `Case.Priority` value High; both are assumed, not verified from the picklist source.
- The custom permission `Case_Deescalate` and the picklist values for `Escalation_Reason__c` are new and need business confirmation.
- Accounts with a blank `CSM__c` produce a Task with no owner. Confirm a fallback owner (for example the Account owner or a support queue).
- `Response_Due__c` is set only on Create. If Priority changes to High later or the tier changes, the due time is not recomputed. Confirm whether it should be.
- `Case_Before_Save_Mark_Responded` counts any Status change away from New as a response, which may not equal a real first reply. Confirm if `First_Response_At__c` should instead be driven by an outbound `EmailMessage`.
- Whether the webhook receiver deduplicates on the idempotency key is unknown.
- Support business hours are not used (no `BusinessHours` logic in the existing flows); confirm the Platinum window is wall-clock hours.
- Daily scheduled-path interview limits depend on the org's license allowance; verify in the org before an incident-volume load.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "B",
    "automation": "hybrid",
    "integrationPattern": "fire-and-forget via platform event with persistent retry outbox"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Escalation_Status__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Responded__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Response_Due__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.CSM__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Support_Settings__c.Platinum_Response_Hours__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Response_At__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Ops_Alert_Retry__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Case_Id__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Message__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Severity__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Attempts__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Next_Attempt__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Retry__c.Last_Error__c", "status": "new", "action": "create" },
    { "type": "PlatformEvent", "name": "Ops_Alert__e", "status": "existing", "action": "reuse" },
    { "type": "CustomSetting", "name": "Support_Settings__c", "status": "existing", "action": "reuse" },
    { "type": "NamedCredential", "name": "Ops_Alerts_API", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Case_After_Save_Platinum_Escalation", "status": "new", "action": "create", "object": "Case" },
    { "type": "Flow", "name": "Case_After_Save_Escalation_Actions", "status": "existing", "action": "modify" },
    { "type": "Flow", "name": "Case_Before_Save_Mark_Responded", "status": "existing", "action": "modify" },
    { "type": "Flow", "name": "Case_Before_Save_Set_Response_Due", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Case_Scheduled_Response_Check", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Sub_Create_Followup_Task", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Ops_Alert_Event_Handler", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "OpsAlertCalloutAction", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "OpsAlertCalloutAction.send", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "OpsAlertCalloutActionTest", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "OpsAlertRetryBatch", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertRetrySchedulable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertRetryBatchTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "PlatinumEscalationFlowTest", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "Case.Escalation_Lock", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Service_Agent", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Service_Lead", "status": "existing", "action": "modify" }
  ],
  "impacted": [
    { "type": "Flow", "name": "Case_Scheduled_Response_Check", "reason": "still sets Pending for overdue Cases; new flow entry criteria accept Pending" },
    { "type": "Flow", "name": "Case_Before_Save_Set_Response_Due", "reason": "supplies Response_Due__c that drives the scheduled path" },
    { "type": "Flow", "name": "Ops_Alert_Event_Handler", "reason": "calls the modified OpsAlertCalloutAction" },
    { "type": "Flow", "name": "Sub_Create_Followup_Task", "reason": "now invoked automatically for Platinum escalations" }
  ]
}
```
