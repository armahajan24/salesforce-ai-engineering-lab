## Requirement Summary

- When a Case with High priority belongs to an Account whose `Account.Customer_Tier__c` is Platinum and nobody has responded by the tier's response window (`Support_Settings__c.Platinum_Response_Hours__c`), escalate the Case automatically.
- Escalation = (1) mark the Case escalated with a reason, (2) create a follow-up Task for the Account's CSM (`Account.CSM__c`), (3) alert the external ops webhook.
- Managers must be able to report on escalations: count, accounts, time until first response.
- Agents must not be able to clear an escalation; only managers de-escalate. This must be enforced, not just hidden in the UI.
- Volume: about 5,000 Cases/day, up to 50,000/day in incidents, often in bursts of 200 records per transaction. Only the Platinum + High subset escalates, but the design must stay bulk-safe.
- Alerts must survive a webhook outage of up to 1 hour. Everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

Most of the plumbing already exists. The org is flow-based (no Apex triggers, no validation rules).

**Case automation today** (all Flows, no triggers):
- `Case_Before_Save_Set_Response_Due` (RecordBeforeSave, Create, order 10): sets `Case.Response_Due__c` from `Account.Customer_Tier__c` and `Support_Settings__c.Platinum_Response_Hours__c` / `Gold_Response_Hours__c` / `Default_Response_Hours__c`. Uses `$Flow.CurrentDateTime`, so calendar hours, not `BusinessHours`.
- `Case_Before_Save_Mark_Responded` (RecordBeforeSave, Update, order 20): sets `Case.Responded__c` = true when `Case.Status` is not New. It stores no timestamp.
- `Case_Scheduled_Response_Check` (Scheduled, Daily 06:00Z): for open, not responded Cases with `Case.Escalation_Status__c` = None and past `Case.Response_Due__c`, it sets `Escalation_Status__c` = Pending. It does not filter on tier or priority. It runs once a day, so it cannot honour a response window measured in hours. Nothing ever moves a Case from Pending to Escalated.
- `Case_After_Save_Escalation_Actions` (RecordAfterSave, Update, order 10, entry criterion `Escalation_Status__c` = Escalated, changed to meet criteria): calls subflow `Sub_Create_Followup_Task` with owner `$Record.Account.CSM__c`, then creates an `Ops_Alert__e` (Case_Id__c, Message__c = Subject, Severity__c = High). Steps 2 and 3 of the requirement are therefore already built.
- `Sub_Create_Followup_Task` creates a `Task` (OwnerId, WhatId, Subject, Priority).
- `Ops_Alert_Event_Handler` (PlatformEvent flow on `Ops_Alert__e`) calls invocable `OpsAlertCalloutAction.send`, which POSTs to `callout:Ops_Alerts_API/v1/alerts` for each request. It ignores the HTTP status code, has no retry and no failure record. Tests in `OpsAlertCalloutActionTest` cover only the 202 happy path.
- `Ops_Alert__e` is a HighVolume event with `PublishAfterCommit`. Named Credential `Ops_Alerts_API` uses external credential `Ops_Alerts_Auth`.

**Security today:** `Service_Agent` has **edit** on `Case.Escalation_Status__c`, so an agent can clear (or set) an escalation. `Service_Lead` has edit on it, plus `Account.CSM__c`, `Account.Customer_Tier__c` and viewAll on Case. Case OWD is ReadWrite and Account OWD is Read.

**Gaps:**
1. Nothing sets `Escalation_Status__c` to Escalated, and there is no time-accurate trigger. The daily scheduled flow is too coarse.
2. No escalation reason, escalation timestamp or first-response timestamp field exists, so reporting on "time to first response" and "which reason" is impossible.
3. Agents can change `Escalation_Status__c`. Without a fix, an agent could also trigger the actions flow by setting Escalated by hand.
4. The webhook path has no durability. Flow event subscribers do not retry, and a non-2xx or failed callout is silently lost.
5. No Platinum or High filter exists anywhere in the escalation path.

## Architecture Options

### Option A: Flow-only, minimal
- **Summary:** Add a record-triggered Flow with a scheduled path off `Response_Due__c`, and reuse everything else unchanged.
- **Components:** new `Case_After_Save_Platinum_SLA_Timer`; new fields `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Response_At__c`; change `Case_Before_Save_Mark_Responded` and `Service_Agent`.
- **Pros:** Smallest change. Admin-maintainable. Matches org style.
- **Cons:** Does not meet "no lost alerts for 1 hour". The Flow event subscriber has no retry and `OpsAlertCalloutAction.send` ignores failures.
- **Risk:** High on the durability constraint, which makes it a fail on the requirements.

### Option B: Flow for decisions, small Apex outbox for delivery (hybrid)
- **Summary:** Everything in A, plus replace the flow subscriber on `Ops_Alert__e` with an Apex event trigger that writes a durable outbox record (`Ops_Alert_Log__c`) and sends from a Queueable with retry. A Schedulable sweeps stuck records.
- **Components:** all of A, plus `Ops_Alert_Log__c`, `OpsAlertEventTrigger`, `OpsAlertDispatcher`, `OpsAlertSender`, `OpsAlertRetryScheduler`, a changed `OpsAlertCalloutAction`, and `Ops_Alert_Event_Handler` deactivated.
- **Pros:** Meets durability and idempotency. The Case-side logic stays in Flow, and Apex is used only where Flow cannot do retries. The outbox also gives ops an audit trail.
- **Cons:** Adds Apex to an org that has none on this path. Needs retry sweep jobs and a runbook.
- **Risk:** Medium (the subscriber's run-as user and credential access, see Open Questions).

### Option C: All-Apex (Case trigger framework, Batch Apex for SLA check)
- **Summary:** New Case trigger and handler plus scheduled batch.
- **Pros:** Full control over retries and bulk.
- **Cons:** Contradicts the org's flow-based style, creates a second automation tool on Case next to four Flows, and discards working components. Needs a Case trigger-vs-flow order-of-execution story. Admins can no longer maintain it.
- **Risk:** High (regression on existing Case Flows) with no benefit over B.

## Recommendation

Choose **Option B**. Keep the decision logic in Flow, in line with the org's Case automation. Add a time-based scheduled path on a new after-save Case flow so escalation fires at `Response_Due__c`, not once a day. Reuse the existing actions flow, subflow and platform event for the Task and the alert. Close the real gaps: three reporting fields, `Service_Agent` made read-only on `Case.Escalation_Status__c`, and an Apex outbox with retry replacing the lossy flow subscriber. Apex appears only where Flow cannot retry callouts or guarantee delivery (rule R3 and R5). Rule R1 (Flow) governs the Case object.

## Architecture Decision Record

**Title:** ADR-001 Platinum SLA escalation with durable ops alerting

**Status:** Proposed

**Context:** Case is automated by record-triggered and scheduled Flows only. `Case_Scheduled_Response_Check` runs daily and only sets Pending. The escalation Task and alert flow exists but is never reached. Alerts can be lost because the platform-event Flow subscriber does not retry. Agents currently hold edit access on `Case.Escalation_Status__c`.

**Decision:**
1. Add `Case_After_Save_Platinum_SLA_Timer` (Case, create and update, scheduled path at `Response_Due__c`). It escalates by setting `Escalation_Status__c` = Escalated, `Escalation_Reason__c` and `Escalated_At__c`.
2. Reuse `Case_After_Save_Escalation_Actions` (modified to carry the reason into the alert and to tolerate a missing CSM) for the Task and event.
3. Set `Case.First_Response_At__c` in `Case_Before_Save_Mark_Responded`.
4. Make `Service_Agent` read-only on `Case.Escalation_Status__c`; `Service_Lead` keeps edit (de-escalation).
5. Replace `Ops_Alert_Event_Handler` with Apex trigger `OpsAlertEventTrigger` -> outbox `Ops_Alert_Log__c` -> Queueable `OpsAlertSender`, with `OpsAlertRetryScheduler` as sweeper.

**Alternatives considered:** Option A (no durability), Option C (parallel automation tool on Case).

**Consequences:** Escalation is accurate to the minute and reportable. Alerts survive at least 1 hour of webhook downtime. Two Apex entry points are added to an org that had none on this path. `Case_Scheduled_Response_Check` becomes redundant for Platinum (it still sets Pending for other tiers; see Impact Analysis).

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : "has"
    Account }o--|| User : "CSM__c"
    Case ||--o{ Task : "WhatId"
    Case ||--o{ Ops_Alert_Log__c : "Case__c"
    Ops_Alert__e ||--o| Ops_Alert_Log__c : "dispatched to"
    Support_Settings__c ||--o{ Case : "hours config"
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
        datetime First_Response_At__c "new"
    }
    Ops_Alert__e {
        text Case_Id__c
        text Message__c
        text Severity__c
    }
    Ops_Alert_Log__c {
        lookup Case__c "new"
        picklist Status__c "new"
        number Attempts__c "new"
        datetime Next_Attempt_At__c "new"
        text Last_Error__c "new"
        text Message__c "new"
        text Severity__c "new"
    }
    Support_Settings__c {
        number Platinum_Response_Hours__c
        number Gold_Response_Hours__c
        number Default_Response_Hours__c
    }
```

`Ops_Alert_Log__c.Status__c` values: Queued, Sent, Failed. The record Id doubles as the idempotency key sent to the webhook.

## Security Model

- **Object and field access (permission sets, not profiles):**
  - `Service_Agent`: change `Case.Escalation_Status__c` from editable to **read-only** (readable true, editable false). Add read-only on `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Response_At__c`. Agents get no access to `Ops_Alert_Log__c`.
  - `Service_Lead`: keeps edit on `Case.Escalation_Status__c` (this is the de-escalation right). Read-only on the three new Case fields. Read on `Ops_Alert_Log__c` and its fields so managers can see delivery state.
- **Who may clear an escalation:** enforced by field-level security (agents have no edit FLS, so UI, API and import are all blocked). Flows run in system context so the automation can still set it. The same FLS change also stops agents from setting Escalated by hand. No profile is relied on, and no `$Permission` validation rule is needed.
- **Record access:** Case OWD ReadWrite, Account OWD Read. Managers report via `Service_Lead` viewAll on Case. No sharing change.
- **Apex:** `OpsAlertDispatcher`, `OpsAlertSender` and `OpsAlertRetryScheduler` are `with sharing`, because they work only on `Ops_Alert_Log__c`. They are system-driven, not user-facing, so DML uses default system mode on the outbox only and queries on Case are not needed. `OpsAlertCalloutAction` stays `with sharing`.
- **Automation context:** record-triggered and scheduled-path flows run in system context. That is acceptable because the flows only apply a deterministic business rule.
- **Integration:** Named Credential `Ops_Alerts_API` with external credential `Ops_Alerts_Auth`; no secrets in code. The event trigger runs as the Automated Process user by default, so a dedicated, minimum-privilege integration user must be configured as the event subscriber's run-as user and given the external credential principal permission set.
- **Audit:** `Escalated_At__c`, `Escalation_Reason__c` and `Ops_Alert_Log__c` records form the audit trail. Enabling field history on `Case.Escalation_Status__c` is recommended to record who de-escalated (see Open Questions).

## Flow vs Apex Decision

| Piece | Decision | Rule | Order-of-execution impact |
|---|---|---|---|
| Detect overdue Platinum+High Case and escalate | Flow (scheduled path, new `Case_After_Save_Platinum_SLA_Timer`) | R1 (Case is flow-automated), R2 (time-based), R6 (admins maintain) | Path update fires existing after-save flows on Case. Its own start criteria ignore Escalated, so it does not re-fire. Set `triggerOrder` 20 after `Case_After_Save_Escalation_Actions` (10). |
| First-response timestamp | Flow (modify `Case_Before_Save_Mark_Responded`) | R1; before-save is cheapest for same-record fields | Still runs at order 20. No change in sequence. |
| CSM Task | Flow (reuse `Sub_Create_Followup_Task` through `Case_After_Save_Escalation_Actions`) | R1, reuse first | Unchanged. |
| Publish alert | Flow (existing `Publish_Ops_Alert` element) | R1 | Event is published after commit, so a rolled-back escalation sends no alert. |
| Deliver alert with retry | Apex (event trigger + Queueable + Schedulable) | R3 (retries, state), R5 (callouts must be async) | Replaces the `Ops_Alert_Event_Handler` subscriber. Deactivate that flow in the same deployment so alerts are not sent twice. |

Overrides: none. The baseline gives Flow for Case (R1 +3, R2 +1, R6 +2) and Apex for the delivery piece (R3 +2), hence hybrid.

Governor notes: scheduled-path interviews are created only for Cases that meet the entry criteria (Platinum, High, open, not responded), which is a small fraction of 50,000/day, far under the daily scheduled-path limit. The Queueable processes at most 100 outbox rows per execution (callout limit) and chains itself; a 200-record burst yields a few events per batch and a single enqueue per trigger invocation (50 enqueue limit respected).

## Impact Analysis

- `Case_Before_Save_Mark_Responded`: modified (also sets `First_Response_At__c`).
- `Case_After_Save_Escalation_Actions`: modified (reason in alert message, CSM-null guard that skips the Task and flags the alert, keeps order 10).
- `Case_Scheduled_Response_Check`: not changed, but it still sets Pending for any tier/priority after Response_Due__c. The new flow's entry criteria therefore accept Escalation_Status__c of None or Pending. Recommend a follow-up to retire it or filter it to non-Platinum.
- `Case_Before_Save_Set_Response_Due`: not changed; it is the source of the timer value. Platinum Cases whose Priority changes to High after creation keep the original due time; the new flow's create-and-update trigger starts the path then.
- `Sub_Create_Followup_Task`: not changed; reused.
- `Ops_Alert_Event_Handler`: deprecate (deactivate).
- `OpsAlertCalloutAction`: modified; add `post` returning the response and sending an idempotency header; `send` throws on a non-2xx status. `OpsAlertCalloutActionTest`: extend with failure-status case.
- `Ops_Alert__e` and its three fields: reused unchanged.
- `Service_Agent`, `Service_Lead`: modified (see Security Model). Anyone currently relying on agents editing `Escalation_Status__c` loses that right; check processes before release.
- No validation rules or triggers exist on Case, so there are no conflicts there.
- **Data and migration:** existing Cases have no `First_Response_At__c` or `Escalated_At__c`. Optional backfill for open Cases only; historical reporting of first-response time starts at go-live. Existing Cases already at Pending or Escalated are unaffected.

## Integration Pattern

**Fire and Forget** via platform event, made reliable by an outbox. Asynchronous.

- Flow publishes `Ops_Alert__e` after commit. `OpsAlertEventTrigger` calls `OpsAlertDispatcher`, which inserts `Ops_Alert_Log__c` (Status Queued) and enqueues `OpsAlertSender`.
- `OpsAlertSender` (Queueable, `Database.AllowsCallouts`) posts via `OpsAlertCalloutAction.post` to `Ops_Alerts_API`. 2xx -> Sent. Otherwise Attempts++ and `Next_Attempt_At__c` is set with backoff (1, 2, 5, 10, 15 minutes, then every 15 minutes).
- `OpsAlertRetryScheduler` (Schedulable, registered four times at :00, :15, :30, :45) re-enqueues rows that are Queued with `Next_Attempt_At__c` due. Retries continue for at least 6 hours, which covers the 1 hour requirement with margin; after that, Status Failed.
- **Idempotency:** the `Ops_Alert_Log__c` Id is sent as an `Idempotency-Key` header so a resend is safe (the webhook must dedupe on it; see Open Questions).
- **Monitoring:** a report and a dashboard on `Ops_Alert_Log__c` by Status; failed rows alert `Service_Lead` by email through a scheduled flow or report subscription. A manager retries a stuck row by setting Status back to Queued.
- **Maximum outage tolerated:** hours, not minutes; design target is 1 hour.

```mermaid
sequenceDiagram
    participant C as Case
    participant F as Case_After_Save_Platinum_SLA_Timer
    participant A as Case_After_Save_Escalation_Actions
    participant E as Ops_Alert__e
    participant T as OpsAlertEventTrigger
    participant L as Ops_Alert_Log__c
    participant Q as OpsAlertSender
    participant W as Ops_Alerts_API
    F->>C: set Escalated, reason, time
    C->>A: after-save update
    A->>C: Task for CSM
    A->>E: publish
    E->>T: deliver
    T->>L: insert Queued
    T->>Q: enqueue
    Q->>W: POST
    alt 2xx
        Q->>L: Sent
    else failure
        Q->>L: Queued with Next_Attempt_At__c
    end
```

## Testing Strategy

- **Flow tests** for `Case_After_Save_Platinum_SLA_Timer` (Platinum+High overdue escalates; Gold, Medium priority, responded and closed Cases do not), `Case_After_Save_Escalation_Actions` (Task owner is CSM; null CSM handled; event published) and `Case_Before_Save_Mark_Responded` (timestamp set once).
- **New Apex tests:** `OpsAlertDispatcherTest` (positive, bulk 200 events, negative: malformed event), `OpsAlertSenderTest` (200 OK mock, 500 mock -> stays Queued with Attempts incremented, `HttpCalloutMock` for timeout, idempotency header present), `OpsAlertRetrySchedulerTest` (due rows re-enqueued, retry beyond 6 hours -> Failed).
- **Changed:** `OpsAlertCalloutActionTest` (add non-2xx case).
- **Bulk:** insert 200 Platinum/High Cases in one transaction, advance time with `Test.stopTest` and an overdue `Response_Due__c`; assert 200 Tasks and 200 outbox rows with no limit error.
- **Permission:** `System.runAs` a user with `Service_Agent` must fail updating `Case.Escalation_Status__c` (FLS); a `Service_Lead` user can set it to None.
- **Regression:** `OpsAlertCalloutActionTest` and all existing Case flow tests keep passing; confirm `Case_Scheduled_Response_Check` behaviour is unchanged.
- **Static analysis:** `sf code-analyzer run` on the new Apex and the changed Flows.

## Deployment Plan

1. Deploy objects and fields: `Case.Escalation_Reason__c`, `Case.Escalated_At__c`, `Case.First_Response_At__c`, `Ops_Alert_Log__c` and its fields.
2. Deploy permission sets `Service_Agent` and `Service_Lead` (FLS and object access).
3. Deploy Apex: `OpsAlertCalloutAction` (modified), `OpsAlertDispatcher`, `OpsAlertSender`, `OpsAlertRetryScheduler`, `OpsAlertEventTrigger`, and all test classes. Test level `RunSpecifiedTests` with the new and existing classes (or `RunLocalTests`).
4. Deploy Flows: modified `Case_Before_Save_Mark_Responded`, `Case_After_Save_Escalation_Actions`; new `Case_After_Save_Platinum_SLA_Timer` deployed **inactive**.
5. **Cut-over step:** deactivate `Ops_Alert_Event_Handler` and activate `OpsAlertEventTrigger` in the same window; then activate `Case_After_Save_Platinum_SLA_Timer` last.
- **Pre-deployment:** switches to keep new automation off until data is ready: leave the new flow inactive; keep the existing trigger disabled until configuration is done.
- **Post-deployment:** assign the integration user and external credential principal access; register `OpsAlertRetryScheduler` four times; optionally backfill `First_Response_At__c` for open Cases; build the escalation report and the outbox dashboard.
- **Rollback:** deactivate `Case_After_Save_Platinum_SLA_Timer`, reactivate `Ops_Alert_Event_Handler`, disable `OpsAlertEventTrigger` (set to inactive) and abort the scheduled jobs; redeploy previous versions of the changed flows and permission sets.

## Assumptions and Open Questions

- Assumed `Case.Priority` is the standard picklist with the value High (not confirmed in the inventory).
- `Response_Due__c` is calendar-hour based; confirm whether SLA should use `BusinessHours`.
- `Responded__c` means `Status` is not New; confirm that this is a valid proxy for "someone responded". A true first response might be an outbound email.
- Does the ops webhook honour an `Idempotency-Key` header? If not, a duplicate alert is possible after an ambiguous failure.
- Which user should the platform-event trigger run as, and does it have access to external credential `Ops_Alerts_Auth`? The current flow subscriber's behaviour suggests this works today, but it was not verified.
- Which fallback owner should receive the Task when `Account.CSM__c` is empty (for example a Service_Lead queue)?
- Is field history tracking acceptable for `Case.Escalation_Status__c` to audit de-escalation? It is not yet enabled in the source.
- Required retry horizon beyond 1 hour is assumed to be 6 hours.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "B",
    "automation": "hybrid",
    "integrationPattern": "fire-and-forget via platform event with durable outbox and retrying Queueable"
  },
  "components": [
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.CSM__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Status__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Responded__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Response_Due__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Case.First_Response_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Support_Settings__c.Platinum_Response_Hours__c", "status": "existing", "action": "reuse" },
    { "type": "PlatformEvent", "name": "Ops_Alert__e", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Ops_Alert__e.Case_Id__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Ops_Alert__e.Message__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Ops_Alert__e.Severity__c", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "Ops_Alert_Log__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Case__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Attempts__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Next_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Last_Error__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Message__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Ops_Alert_Log__c.Severity__c", "status": "new", "action": "create" },
    { "type": "Flow", "name": "Case_After_Save_Platinum_SLA_Timer", "status": "new", "action": "create", "object": "Case" },
    { "type": "Flow", "name": "Case_After_Save_Escalation_Actions", "status": "existing", "action": "modify" },
    { "type": "Flow", "name": "Case_Before_Save_Mark_Responded", "status": "existing", "action": "modify" },
    { "type": "Flow", "name": "Sub_Create_Followup_Task", "status": "existing", "action": "reuse" },
    { "type": "Flow", "name": "Ops_Alert_Event_Handler", "status": "existing", "action": "deprecate" },
    { "type": "ApexClass", "name": "OpsAlertCalloutAction", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "OpsAlertCalloutAction.send", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "OpsAlertCalloutAction.post", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertCalloutActionTest", "status": "existing", "action": "modify" },
    { "type": "ApexTrigger", "name": "OpsAlertEventTrigger", "status": "new", "action": "create", "object": "Ops_Alert__e" },
    { "type": "ApexClass", "name": "OpsAlertDispatcher", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertSender", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertRetryScheduler", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertDispatcherTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertSenderTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "OpsAlertRetrySchedulerTest", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Service_Agent", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Service_Lead", "status": "existing", "action": "modify" },
    { "type": "NamedCredential", "name": "Ops_Alerts_API", "status": "existing", "action": "reuse" }
  ],
  "impacted": [
    { "type": "Flow", "name": "Case_Scheduled_Response_Check", "reason": "still sets Escalation_Status__c to Pending after Response_Due__c; new flow entry criteria must accept None or Pending" },
    { "type": "Flow", "name": "Case_Before_Save_Set_Response_Due", "reason": "source of Response_Due__c used as the scheduled path time" },
    { "type": "CustomField", "name": "Support_Settings__c.Gold_Response_Hours__c", "reason": "read by the same response-due flow; unaffected" },
    { "type": "CustomField", "name": "Support_Settings__c.Default_Response_Hours__c", "reason": "read by the same response-due flow; unaffected" }
  ]
}
```
