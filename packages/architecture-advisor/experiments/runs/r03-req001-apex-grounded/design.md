## Requirement Summary

- Escalate a Case automatically when Priority is High, its Account has `Account.Tier__c` = Platinum, and no first response exists within the tier's response window (window comes from `SLA_Policy__mdt`, already materialised as `Case.SLA_Due_At__c`).
- On escalation: (1) set `Case.Escalated__c` with `Case.Escalation_Reason__c`; (2) create a follow-up Task for the Account's customer success manager (`Account.Success_Manager__c`); (3) alert the ops webhook (named credential `Ops_Webhook`).
- Managers must report on escalations: how many, which accounts, time to first response.
- Support agents must NOT be able to clear an escalation; only managers may de-escalate (must be enforced, not UI-only).
- Volume: about 5,000 Cases/day, up to 50,000/day during incidents, in bursts of 200 records per transaction.
- Alerts must survive a webhook outage of up to 1 hour; everything must be testable and deployable through the existing CI pipeline.

## Discovery Findings

Already in the org (read from source):

- Case fields: `Case.Escalated__c`, `Case.Escalation_Reason__c`, `Case.First_Response_At__c`, `Case.SLA_Due_At__c`; validation rule `Case.Escalation_Reason_Required` (blocks Escalated without a reason).
- Account fields: `Account.Tier__c` (Platinum/Gold/Standard), `Account.Success_Manager__c` (Lookup to User), `Account.Support_Region__c`.
- SLA config: `SLA_Policy__mdt` with records `SLA_Policy.Platinum_High`, `SLA_Policy.Platinum_Medium`, `SLA_Policy.Gold_High`; read by `SlaPolicyService.getResponseMinutes`; `CaseService.applySlaDates` stamps `Case.SLA_Due_At__c` on insert/update, and `CaseService.recalculateSlaForAccounts` re-stamps on tier change.
- Case automation: `CaseTrigger` (before/after insert/update) -> `CaseTriggerHandler` -> `CaseService`, on the `TriggerHandler` framework (kill switch via `Trigger_Setting__mdt`, `Trigger_Setting.Case`). No record-triggered Flow on Case (`Case_Quick_Close` is an active Flow touching `Case.Status` only, not record-triggered on Case in the inventory's automation table).
- Escalation already half-built: `CaseSlaMonitorBatch` (Batchable + Schedulable, every 15 min) uses `CaseSelector.queryOverdueWithoutResponse` and sets `Case.Escalated__c`/`Case.Escalation_Reason__c` with `TriggerHandler.bypass('CaseTriggerHandler')`. Its header says it "does not notify anyone yet".
- Outbound: `OpsNotificationService.send` (callout to `callout:Ops_Webhook/events`, logs via `IntegrationLogger` to `Integration_Log__c`), wrapped by `OutboundNotificationQueueable` (Queueable, `Database.AllowsCallouts`), used today for case-closed events from `CaseService.notifyStatusChanges`.
- Permission sets: `Support_Agent` currently has EDIT on `Case.Escalated__c` and `Case.Escalation_Reason__c`; `Support_Manager` has edit on both, Case viewAll, and class access to `CaseSlaMonitorBatch`.
- Tests: `CaseServiceTest`, `CaseSlaMonitorBatchTest`, `TestDataFactory` (`platinumAccount`, `highPriorityCases`).

Gaps and defects found:

1. `CaseSelector.queryOverdueWithoutResponse` selects ANY overdue case with an SLA date, so it would also escalate `SLA_Policy.Gold_High` and `SLA_Policy.Platinum_Medium` cases. It must be restricted to Platinum + High.
2. `Support_Agent` can edit `Case.Escalated__c`: requirement 4 is violated today.
3. A manager who de-escalates (`Escalated__c` = false) would be re-escalated by the next batch run, because the batch criterion is `Escalated__c = false`. We need a "has been escalated once" marker (`Case.Escalated_At__c`, new). It also gives reporting the escalation timestamp.
4. No retry or durable queue: `OutboundNotificationQueueable` does a bare callout; a failed or thrown callout loses the alert, and `OpsNotificationService.send` does not check the status code.
5. No Task creation exists.

Current automation per affected object:

- Case: triggers [CaseTrigger]; record-triggered flows []; validation rules [Escalation_Reason_Required]; scheduled Apex [CaseSlaMonitorBatch].
- Account: triggers [AccountTrigger]; flows []; validation rules [].

## Architecture Options

### Option A: Extend the existing Apex batch plus a durable outbox (new object) and queueable dispatcher
- Summary: keep `CaseSlaMonitorBatch` as the single escalation engine. In each 200-record scope it flags the Case, creates the Task, and inserts one `Escalation_Alert__c` outbox row per case. `finish()` enqueues a callout Queueable that drains due outbox rows (max 100 per job, chains itself), with exponential backoff and status tracking.
- Components: modify `CaseSlaMonitorBatch`, `CaseSelector`, `OpsNotificationService`, `Support_Agent`, `Support_Manager`; new `Case.Escalated_At__c`, `Escalation_Alert__c` (+ fields), `EscalationService`, `EscalationAlertSelector`, `EscalationAlertQueueable`, tests.
- Pros: reuses the org's Apex/handler style, the batch, the named credential and the logger; bulk-safe; alerts are durable (database outbox) so a 1h outage is survived; one place for the idempotent logic.
- Cons: a new object; up to 15 min detection latency (the batch cadence); more Apex to maintain.
- Risk: low to medium. Main risks are the batch schedule dependency and the outbox growing; mitigated by monitoring and archival.

### Option B: Record-triggered / scheduled-path Flow on Case plus platform event
- Summary: a record-triggered Flow with a scheduled path at `SLA_Due_At__c` creates the Task, sets the flag and publishes a platform event; an Apex subscriber makes the callout.
- Components: new Flow on Case, new platform event, Apex subscriber trigger.
- Pros: admin-maintainable, time-based natively.
- Cons: adds a second automation tool to Case (which is a trigger-framework object) with order-of-execution questions; scheduled-path interviews at 50,000 Cases/day approach daily limits; cancelling a scheduled path on first response/de-escalation is subtle; the existing batch already does escalation and would have to be retired.
- Risk: medium to high (limits, duplication with the batch).

### Option C: Keep the batch, notify only via the existing Queueable (no outbox)
- Summary: batch enqueues the existing `OutboundNotificationQueueable`.
- Pros: smallest change.
- Cons: no durability or retry: fails the 1-hour outage requirement; Queueable chain limits at 200-record bursts.
- Risk: high (lost alerts).

## Recommendation

Option A. The org's Case automation is a trigger framework plus an existing scheduled batch that already performs the escalation flag, so extending it follows the org's style and avoids a second automation tool (Flow rule R1 and R3 favour Apex). A small outbox object, `Escalation_Alert__c`, makes alerts durable: the Queueable drains it with backoff, so a webhook outage of an hour or more only delays delivery. Fix the selector to Platinum + High, add `Case.Escalated_At__c` so manager de-escalation is permanent, and remove agent edit rights on the escalation fields through the permission sets. Reporting uses `Case.Escalated_At__c`, `Case.First_Response_At__c` and standard Case/Account report types.

## Architecture Decision Record

- **Title:** ADR-001 Platinum SLA escalation via extended SLA monitor batch with durable alert outbox
- **Status:** Proposed
- **Context:** Case logic lives in `CaseTrigger` -> `CaseTriggerHandler` -> `CaseService`; escalation already exists in `CaseSlaMonitorBatch` but is unfiltered, cannot notify, and agents can edit the flag. Webhook alerts must survive a 1 hour outage; peaks are 50,000 Cases/day in 200-record bursts.
- **Decision:** Extend `CaseSlaMonitorBatch` (calling a new `EscalationService`) to flag, create the Task, and write `Escalation_Alert__c` rows. Drain the outbox with `EscalationAlertQueueable` (callouts allowed, 100 alerts per job, chained), retry with backoff, give up after 6 hours and mark Failed. Restrict `CaseSelector.queryOverdueWithoutResponse` to Platinum + High and to cases never escalated (`Case.Escalated_At__c` null). Remove agent edit of `Case.Escalated__c` and `Case.Escalation_Reason__c`.
- **Alternatives considered:** Option B (Flow + platform event); Option C (batch + existing Queueable only).
- **Consequences:** Positive: durable, idempotent, bulk-safe, consistent with org style. Negative: up to 15 min detection latency; new object and classes to maintain; Support_Agent loses an ability they have today (requires communication). Order of execution is unaffected because the batch bypasses `CaseTriggerHandler` for its own update.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Case : has
    Case ||--o{ Escalation_Alert__c : triggers
    Case ||--o{ Integration_Log__c : "logged via Related_Record_Id__c"
    Account {
        string Tier__c
        string Success_Manager__c
        string Support_Region__c
    }
    Case {
        boolean Escalated__c
        string Escalation_Reason__c
        datetime First_Response_At__c
        datetime SLA_Due_At__c
        datetime Escalated_At__c
    }
    Escalation_Alert__c {
        string Case__c
        string Status__c
        number Attempts__c
        datetime Next_Attempt_At__c
        number Last_Status_Code__c
        string Idempotency_Key__c
    }
    Integration_Log__c {
        string Direction__c
        string Endpoint__c
        string Payload__c
        string Related_Record_Id__c
        number Status_Code__c
    }
```

New: `Case.Escalated_At__c` (DateTime, system-set, never cleared), `Escalation_Alert__c` (OWD Private; `Case__c` Lookup(Case); `Status__c` Picklist Pending/Sent/Failed; `Attempts__c` Number; `Next_Attempt_At__c` DateTime; `Last_Status_Code__c` Number; `Idempotency_Key__c` Text, unique external ID = CaseId + ":" + Escalated_At timestamp).

## Security Model

- **Permission sets, not profiles.**
  - `Support_Agent`: change `Case.Escalated__c` and `Case.Escalation_Reason__c` from editable to read-only; add read-only `Case.Escalated_At__c`. This is real enforcement via field-level security in UI, API and reports-based edits; agents cannot uncheck the flag.
  - `Support_Manager`: keeps edit on `Case.Escalated__c` and `Case.Escalation_Reason__c` (so managers de-escalate); read-only `Case.Escalated_At__c`; read and viewAll on `Escalation_Alert__c` with read of its fields; add access to classes `EscalationAlertQueueable` and `EscalationService` is not needed for UI users (they only run via the scheduler/Queueable), but `CaseSlaMonitorBatch` class access already exists.
  - Existing validation rule `Case.Escalation_Reason_Required` continues to require a reason while escalated; a manager de-escalating clears nothing else.
- **Record access:** Case OWD is ReadWrite, so agents can see all cases; `Escalation_Alert__c` OWD Private with manager viewAll so reporting needs no sharing rules. Reports on escalations use `Case` + `Account` and need only the Case read plus `Account.Tier__c` read.
- **Apex sharing:** `EscalationService` and `EscalationAlertQueueable` are `with sharing`; `EscalationAlertSelector` is `inherited sharing` (consistent with `CaseSelector`). Batch work runs as the scheduling user in system context so it can write fields agents cannot; that is intended and is why enforcement is FLS, not code. Reads in user-facing paths use `WITH USER_MODE`; the batch query locator is deliberately system-mode (as the existing selector is). `IntegrationLogger` is already `without sharing` (existing, justified as audit logging).
- **Automation context:** all new logic runs in system context from the batch/queueable; no record-triggered Flow added.
- **Integration:** reuse Named Credential `Ops_Webhook` (external credential `Ops_Webhook_Auth`); no secrets in code or metadata. Scheduling user should be a dedicated integration/automation user with minimum permissions (Case edit, Task create, `Escalation_Alert__c` create/edit, Account read, class access).
- **Audit:** `Case.Escalated_At__c` plus `Escalation_Alert__c` rows and `Integration_Log__c` outbound rows record what was sent and when. Enable field history tracking on `Case.Escalated__c` so de-escalation by a manager is attributable.

## Flow vs Apex Decision

- Escalation engine: Apex (extend `CaseSlaMonitorBatch`). Rules: R1 (Case is owned by a trigger framework, no record-triggered flows: Apex +3), R3 (multi-object logic: Case, Account, Task, outbox, retries: Apex +2), R4 (peak 50,000/day: Apex +1), R5 neutral (callouts async either way). R6 (admins maintain it) leans Flow (+2) but is outweighed; thresholds and window stay admin-editable in `SLA_Policy__mdt`. R2 (time-based) leans Flow (+1); overridden because scheduled-path interviews at incident volume and cancel-on-response handling are worse than one set-based batch.
- Alert delivery: Apex Queueable with `Database.AllowsCallouts` (callouts are not allowed in the batch's DML transaction before the work is committed and cannot be in trigger/before-save context).
- Order of execution impact: none on user transactions. The batch updates cases with `TriggerHandler.bypass('CaseTriggerHandler')` (existing pattern), so `applySlaDates`/`markFirstResponse` do not re-run; the validation rule `Escalation_Reason_Required` still runs and is satisfied because the reason is set in the same update. No new trigger or Flow is added to Case.
- Governor notes: batch scope 200 -> 200 Case updates, 200 Task inserts, 200 outbox inserts, one Account query via `AccountSelector.selectByIds`; queueable processes at most 100 callouts per execution and chains one successor (1 enqueue from a queued job); `finish()` enqueues one job.

## Impact Analysis

- `CaseSlaMonitorBatch`: `execute` now delegates to `EscalationService`, `finish` enqueues the dispatcher. Public contract (Schedulable every 15 min) unchanged.
- `CaseSelector.queryOverdueWithoutResponse`: adds Platinum tier, High priority and `Escalated_At__c = null` filters; also selects `Account.Tier__c` is not needed because filter is in SOQL. Callers: `CaseSlaMonitorBatch` only.
- `OpsNotificationService`: new method `sendAlert` returning the HTTP status code and carrying an idempotency header; existing `send` (case-closed events) unchanged. `OutboundNotificationQueueable` and `CaseService.notifyStatusChanges` untouched.
- `Support_Agent`, `Support_Manager`: field permission changes (agents lose edit on two fields). Check no agent process relies on setting these fields manually.
- `CaseSlaMonitorBatchTest.flagsOverdueCases`: asserts `Escalated__c = true` for 5 Platinum High cases; must still pass (`TestDataFactory.platinumAccount`, `highPriorityCases`) and be extended to assert Task and outbox rows. Its first query will also now require `Account.Tier__c` Platinum which `TestDataFactory.platinumAccount` provides.
- `CaseServiceTest`, `TestDataFactory`: unaffected; `TestDataFactory` should gain a success-manager user helper (modify, optional).
- `Case.Escalation_Reason_Required`: unchanged; relied on.
- `AccountTriggerHandler` / `CaseService.recalculateSlaForAccounts`: a tier change recomputes `SLA_Due_At__c`; the batch will see the new dates. No change.
- Data/migration: backfill `Case.Escalated_At__c` = now for existing Cases with `Escalated__c` = true (so they are not re-processed and no alerts fire for history); no historical Tasks or alerts are created. Add `Case.Escalated_At__c` and `Escalation_Alert__c` to report types/page layouts.

## Integration Pattern

Fire and Forget, asynchronous, via a database outbox (`Escalation_Alert__c`) drained by a Queueable (an outbox variant, chosen over a platform event because the retry state, attempts and outcome are queryable and reportable).

- Flow: batch `execute` commits Case flag + Task + outbox row (Status Pending, `Next_Attempt_At__c` = now) -> `finish` enqueues `EscalationAlertQueueable` -> it selects due Pending rows (limit 100), calls `OpsNotificationService.sendAlert` per row, marks Sent on 2xx, otherwise increments `Attempts__c` and sets `Next_Attempt_At__c` with backoff (5, 10, 20, 40 min, then 60 min), chains itself if more rows are due. The next 15 min batch run's `finish` re-enqueues the drain, so a stuck chain self-heals.
- Retry/outage tolerance: retries continue for 6 hours, so a 1 hour outage loses nothing. After that the row is Failed, visible to managers on a report.
- Idempotency: `Idempotency_Key__c` (CaseId + `Escalated_At__c`) sent as a header and as the payload id; the receiver can drop duplicates; a resend after a timeout is safe.
- Logging: every attempt is logged with `IntegrationLogger.logOutbound` to `Integration_Log__c`.
- Alerting and human retry: a manager report/dashboard of Failed or aged Pending alerts; a manager resets `Status__c` to Pending to retry.

```mermaid
sequenceDiagram
    participant S as Scheduler (15 min)
    participant B as CaseSlaMonitorBatch
    participant E as EscalationService
    participant Q as EscalationAlertQueueable
    participant W as Ops_Webhook
    S->>B: execute
    B->>E: escalate(scope)
    E-->>B: Case flagged, Task, Escalation_Alert__c
    B->>Q: finish enqueues
    Q->>W: POST callout:Ops_Webhook/events
    W-->>Q: 2xx or failure
    Q->>Q: mark Sent or backoff
```

## Testing Strategy

- `CaseSlaMonitorBatchTest` (modify): positive (Platinum + High overdue -> flagged, `Escalated_At__c` set); negative (Gold/High, Platinum/Medium, responded, already escalated, manager-de-escalated cases are NOT picked up); bulk 200+ cases in one scope (and 401 across scopes) asserting query/DML counts.
- `EscalationServiceTest` (new): Task owner is `Account.Success_Manager__c`, fallback to case owner when null; outbox row created exactly once per case; reason text set; re-run is idempotent.
- `EscalationAlertQueueableTest` (new): `HttpCalloutMock` for 200, 500, and thrown exception; verifies Sent, backoff, Failed after 6 hours; 150 alerts chain into a second job; duplicate idempotency key.
- Permission test: `System.runAs` a user with `Support_Agent` cannot save a change to `Case.Escalated__c` (field not editable); a user with `Support_Manager` can; both can read `Case.Escalated_At__c`.
- Regression: `CaseServiceTest`, `CaseSlaMonitorBatchTest` (existing assertion), and the closed-case notification path through `OutboundNotificationQueueable`.
- Static analysis: `sf code-analyzer run` on changed Apex. No new Flows, so no Flow tests.

## Deployment Plan

1. Deploy `Case.Escalated_At__c`, `Escalation_Alert__c` and its fields.
2. Deploy permission set changes (`Support_Agent`, `Support_Manager`).
3. Deploy Apex: `EscalationAlertSelector`, `EscalationService`, `EscalationAlertQueueable`, modified `OpsNotificationService`, `CaseSelector`, `CaseSlaMonitorBatch`, and tests, using `RunSpecifiedTests` (or `RunLocalTests` for the release pipeline).
4. Pre-deployment: backfill script (run by the team, not this design) sets `Case.Escalated_At__c` on already-escalated cases; communicate the agent permission change. To keep new behavior off until ready, abort the scheduled `CaseSlaMonitorBatch` job until the backfill completes.
5. Post-deployment: re-schedule the batch job; assign permission sets; build the manager report (Cases with Account, filtered `Escalated_At__c` not null, showing `First_Response_At__c`) and a Failed-alert report; verify against the named credential in a sandbox first.
6. Rollback: unschedule the batch, redeploy previous versions of the modified classes and permission sets; outbox data can stay. Existing `Escalation_Reason_Required` and `TriggerHandler` kill switch (`Trigger_Setting.Case`) remain available.

## Assumptions and Open Questions

- Assumed `Task` creation is allowed for the scheduling user and Task fields (owner, subject, due date, related Case) are standard; the Task subject and due date are not specified.
- "Top customer tier" is interpreted as `Account.Tier__c` = Platinum; the response window is from `SLA_Policy.Platinum_High` via `Case.SLA_Due_At__c`.
- Detection latency of up to 15 minutes is acceptable; if not, schedule the batch more frequently (Apex scheduling supports a cron expression every 5 minutes with multiple jobs).
- "Response" is `Case.First_Response_At__c`, as currently stamped when Status leaves New.
- If the webhook is expected to dedupe, confirm that it honours an idempotency header.
- Confirm that agents losing edit on `Case.Escalated__c` and `Case.Escalation_Reason__c` is acceptable (it is required by the constraint) and whether managers should also be limited via a custom permission.
- Confirm who is alerted when an alert reaches Failed after 6 hours.
- The scheduling user's identity and whether `Case_Quick_Close` closes cases that were escalated were not verified.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex",
    "integrationPattern": "fire-and-forget via database outbox and retrying queueable"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalation_Reason__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.First_Response_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.SLA_Due_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalated_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Account.Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Success_Manager__c", "status": "existing", "action": "reuse" },
    { "type": "ValidationRule", "name": "Case.Escalation_Reason_Required", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "Escalation_Alert__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__c.Case__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__c.Attempts__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__c.Next_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__c.Last_Status_Code__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Escalation_Alert__c.Idempotency_Key__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Integration_Log__c", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataRecord", "name": "SLA_Policy.Platinum_High", "status": "existing", "action": "reuse" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "existing", "action": "reuse" },
    { "type": "PermissionSet", "name": "Support_Agent", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Support_Manager", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatch", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSlaMonitorBatch.execute", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSlaMonitorBatch.finish", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseSelector", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSelector.queryOverdueWithoutResponse", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "OpsNotificationService", "status": "existing", "action": "extend" },
    { "type": "ApexMethod", "name": "OpsNotificationService.sendAlert", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "AccountSelector", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "AccountSelector.selectByIds", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "IntegrationLogger", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "TriggerHandler", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "EscalationService", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertSelector", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationServiceTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "EscalationAlertQueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatchTest", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "TestDataFactory", "status": "existing", "action": "modify" }
  ],
  "impacted": [
    { "type": "ApexClass", "name": "CaseServiceTest", "reason": "regression: SLA stamping must keep working" },
    { "type": "ApexClass", "name": "CaseService", "reason": "supplies SLA_Due_At__c and First_Response_At__c the batch relies on; recalculateSlaForAccounts changes dates seen by the batch" },
    { "type": "ApexClass", "name": "CaseTriggerHandler", "reason": "bypassed by the batch update; no change" },
    { "type": "ApexClass", "name": "OutboundNotificationQueueable", "reason": "case-closed notifications share OpsNotificationService; must keep working" },
    { "type": "ApexClass", "name": "SlaPolicyService", "reason": "source of the Platinum_High response window" },
    { "type": "ApexTrigger", "name": "CaseTrigger", "reason": "Case order of execution; unchanged but bypassed by the batch" },
    { "type": "CustomMetadataRecord", "name": "Trigger_Setting.Case", "reason": "kill switch for CaseTriggerHandler" },
    { "type": "Flow", "name": "Case_Quick_Close", "reason": "can close escalated cases; confirm no conflict" }
  ]
}
```
