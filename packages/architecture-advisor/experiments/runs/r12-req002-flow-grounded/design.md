## Requirement Summary

- REQ-002: when `Account.Customer_Tier__c` changes in Salesforce, the ERP must have the new tier within 5 minutes. Salesforce owns the tier and `Account.CSM__c`; the ERP owns billing.
- Failed or unanswered ERP calls are retried with backoff for up to 24 hours. After that the Account is flagged for a human.
- Every sync attempt is audited: who changed the tier, when, and what the ERP answered.
- Volume: about 20,000 Accounts are re-tiered in one quarterly data load. This must stay inside governor limits and must not flood the ERP.
- Open Cases on a re-tiered Account must pick up the new response window (`Case.Response_Due__c`).

## Discovery Findings

Existing and reusable (all seen in source):
- `Account.Customer_Tier__c` (picklist Platinum, Gold, Silver) and `Account.CSM__c` (Lookup to User). Account OWD is Read. There are no triggers, flows or validation rules on Account.
- `Case.Response_Due__c`, `Case.Responded__c` and `Case.Escalation_Status__c`. `Support_Settings__c` holds `Platinum_Response_Hours__c`, `Gold_Response_Hours__c` and `Default_Response_Hours__c`.
- Case automation is all flows, with no Apex triggers:
  - `Case_Before_Save_Set_Response_Due`: RecordBeforeSave, **Create only**, order 10. It computes the due date from `Account.Customer_Tier__c` and the `Support_Settings__c` hours. It does not run on a tier change, so existing open Cases keep a stale `Response_Due__c`. This is the gap behind item 5.
  - `Case_Before_Save_Mark_Responded`: RecordBeforeSave, Update, order 20.
  - `Case_After_Save_Escalation_Actions`: RecordAfterSave, Update, order 10.
  - `Case_Scheduled_Response_Check`: scheduled daily. It reads `Case.Response_Due__c` to set `Case.Escalation_Status__c` to Pending.
- Callout precedent: `Ops_Alert__e`, then `Ops_Alert_Event_Handler` (platform-event flow), then the invocable `OpsAlertCalloutAction.send` (`with sharing`, `callout=true`), then Named Credential `Ops_Alerts_API`. This is the org's async-callout pattern, and I reuse its shape.
- Permission sets: `Service_Agent` has `Account.Customer_Tier__c` read-only. `Service_Lead` can edit `Account.Customer_Tier__c`.
- `Ops_Alerts_API` points at the ops alert endpoint, not the ERP, so I do not reuse it for ERP traffic.

Gaps:
- There is no ERP Named Credential, no sync or audit object, no outbound tier-change automation, no retry mechanism, and no "needs human" flag.
- Existing Cases are not re-windowed on a tier change.

Current automation per affected object:
- Account: none.
- Case: four flows (above) and no triggers.
- `Ops_Alert__e`: one platform-event flow.

## Architecture Options

**Option A: Flow outbox plus platform event, with a bulk Apex callout action (hybrid).**
- Summary: a new Account record-triggered flow writes one audit row per tier change and publishes a platform event. A platform-event flow calls a bulk invocable Apex action that makes the ERP callout. A small Schedulable republishes events for rows that are due a retry.
- Components: `Account_After_Save_Tier_Change`, `Tier_Sync_Log__c`, `ERP_Tier_Sync__e`, `ERP_Tier_Sync_Event_Handler`, `ErpTierSyncAction`, `ErpTierSyncRetryJob`, `ERP_API`, `ERP_Sync_Config__mdt`.
- Pros: matches the org's Flow plus invocable plus Named Credential style. Admins keep the detection and Case logic. The log row is a durable outbox, so nothing is lost if the ERP is down. Callouts are bulked, one request per chunk of Accounts. The event subscriber is decoupled from the user's transaction.
- Cons: more moving parts (object, event, flow, two classes, a schedule). Retry timing needs a scheduler.
- Risk: medium. The 5-minute target depends on event delivery latency, and the subscriber batch size must be tuned for the quarterly load.

**Option B: Apex trigger on Account with Queueable callouts.**
- Summary: an Account trigger plus a handler enqueue a Queueable chain.
- Pros: full control over batching and retry.
- Cons: it adds the first trigger framework to an org that is purely Flow-driven. Account has no automation today, and this would put a second automation style on the org. Queueable chains are capped, so 20,000 records need Batch Apex anyway.
- Risk: high.

**Option C: Scheduled Batch Apex sweep every 5 minutes (poll for changed tiers).**
- Summary: a Batchable finds Accounts with a changed tier and calls the ERP.
- Pros: simple, naturally throttled.
- Cons: polling latency eats most of the 5-minute budget. It needs a "dirty" marker field and misses who made the change unless tracked. Twelve scheduled entries are needed, and they are fragile.
- Risk: medium-high, because the SLA is hard to guarantee.

## Recommendation

Option A. The org already automates in Flow and already has a working platform-event to invocable-Apex to Named Credential callout path, so the design extends it. `Tier_Sync_Log__c` is both the audit trail and the retry outbox. The Account flow only detects the change, writes the log and publishes the event, so it is cheap in the 20,000-record load. The callout runs in a separate async transaction in chunks of `ERP_Sync_Config__mdt` size, which throttles the ERP. Retries use exponential backoff capped by a 24-hour `Deadline_At__c`, after which the Account is flagged with `Account.ERP_Sync_Needs_Review__c`. Case re-windowing is done in the async handler so it does not inflate the Account transaction. Apex is used only for the bulk callout and the retry scheduler, where Flow is weak (R3 and R4).

## Architecture Decision Record

- **Title:** Outbox-backed asynchronous Customer Tier sync to ERP.
- **Status:** Proposed.
- **Context:** Tier changes must reach the ERP within 5 minutes with retry for 24 hours and a full audit trail. Quarterly loads of about 20,000 Accounts must not breach limits or flood the ERP. The org automates in Flow and already has the `Ops_Alert__e` async callout pattern. Account has no automation.
- **Decision:** Use a record-triggered after-save Flow on Account (`Account_After_Save_Tier_Change`). It inserts `Tier_Sync_Log__c` and publishes `ERP_Tier_Sync__e`. A platform-event flow (`ERP_Tier_Sync_Event_Handler`) calls the invocable `ErpTierSyncAction`, which sends chunked callouts through Named Credential `ERP_API`, updates the log, and recomputes `Case.Response_Due__c` for open Cases. `ErpTierSyncRetryJob` republishes events for rows whose retry is due.
- **Alternatives considered:** Apex trigger plus Queueable (rejected: a new automation style and chain limits); scheduled Batch poll (rejected: it cannot guarantee 5 minutes).
- **Consequences:** Two new automation components on Account/event, with explicit ordering (none on Account today). A new custom object has data-retention needs. Operations must monitor `Tier_Sync_Log__c` and the review flag. The ERP must be idempotent on `Correlation_Id__c`.

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ Tier_Sync_Log__c : "Account__c"
    Account ||--o{ Case : "AccountId"
    User ||--o{ Tier_Sync_Log__c : "Changed_By__c"
    Account {
        string Customer_Tier__c
        string CSM__c
        boolean ERP_Sync_Needs_Review__c
    }
    Case {
        datetime Response_Due__c
        boolean Responded__c
        string Escalation_Status__c
    }
    Tier_Sync_Log__c {
        string Account__c
        string Old_Tier__c
        string New_Tier__c
        string Changed_By__c
        datetime Changed_At__c
        string Status__c
        number Attempt_Count__c
        datetime Next_Attempt_At__c
        datetime Deadline_At__c
        number Last_HTTP_Status__c
        string Last_Response__c
        string Correlation_Id__c
    }
    ERP_Tier_Sync__e {
        string Log_Id__c
        string Account_Id__c
    }
    Support_Settings__c {
        number Platinum_Response_Hours__c
        number Gold_Response_Hours__c
        number Default_Response_Hours__c
    }
```

New fields on existing objects: `Account.ERP_Sync_Needs_Review__c` (Checkbox).

## Security Model

- **Permission sets, not profiles.**
  - `Service_Lead` (existing, modify): keeps edit on `Account.Customer_Tier__c`, and gets read on `Tier_Sync_Log__c` and `Account.ERP_Sync_Needs_Review__c`.
  - `Service_Agent` (existing, modify): read-only on `Account.Customer_Tier__c` stays; add read-only `Account.ERP_Sync_Needs_Review__c`. No access to `Tier_Sync_Log__c`.
  - `ERP_Sync_Admin` (new): read/edit on `Tier_Sync_Log__c` (including `Status__c`, `Next_Attempt_At__c`, for a manual retry) and edit on `Account.ERP_Sync_Needs_Review__c`; class access to `ErpTierSyncAction` and `ErpTierSyncRetryJob`.
- **Who may change the tier.** Enforced by field-level security as today (`Service_Lead` edit, `Service_Agent` read-only). The Flow does not widen this.
- **Record access.** Account OWD is Read, and `Tier_Sync_Log__c` is Private (OWD) with sharing to the `ERP_Sync_Admin` holders. Reporting users need read on the log.
- **Apex.** `ErpTierSyncAction` is `with sharing`, matching `OpsAlertCalloutAction`. `ErpTierSyncRetryJob` is `inherited sharing`, since it is a system scheduler. A system-context write to the log is acceptable because the log is a system audit record, and this is justified in the class header. Any user-facing query uses `WITH USER_MODE`.
- **Automation context.** The record-triggered flow and the platform-event flow run in system context. This is acceptable: they only copy a tier, write the audit row and recompute Case due dates from `Support_Settings__c`.
- **Integration.** Named Credential `ERP_API` with an External Credential and a dedicated integration identity with minimum permissions. No secrets in code or in `ERP_Sync_Config__mdt`.
- **Audit.** `Tier_Sync_Log__c` records the changer (`Changed_By__c`), time (`Changed_At__c`), and each attempt's HTTP status and response. Field history is also enabled on `Account.Customer_Tier__c`.

## Flow vs Apex Decision

- **Detect the tier change, write the log, publish the event: Flow** (`Account_After_Save_Tier_Change`). Rule R1: Account has no automation, and the org's style is Flow. R6: admins maintain it. Entry condition is `Customer_Tier__c` changed (`$Record__Prior`). It uses collection-based DML, so a 200-record chunk is bulk-safe.
- **ERP callout: Apex invocable** (`ErpTierSyncAction`), called from the platform-event flow. R3 and R4: it builds one JSON payload per chunk of Accounts, handles retry and backoff state, and works around the callout-per-transaction limit. R5: it must be async, and it is, via the platform event.
- **Case re-windowing: Flow**, in `ERP_Tier_Sync_Event_Handler`. R1 and R6. It reads `Support_Settings__c` hours the same way `Case_Before_Save_Set_Response_Due` does. Open Cases are those with `IsClosed` false and `Responded__c` false.
- **Retry: Apex Schedulable** (`ErpTierSyncRetryJob`). R2 prefers Flow for time conditions, but a scheduled flow runs at most daily, which is too coarse for 5-minute and backoff retries. So this is Apex.
- **Order of execution.** The new Account flow is the only automation on Account, so it sets `triggerOrder` 10. The tier change is made in the Account save. `Case_Before_Save_Set_Response_Due` is create-only and is unaffected. Updating `Case.Response_Due__c` from the handler fires the existing Case update flows. `Case_Before_Save_Mark_Responded` (order 20) and `Case_After_Save_Escalation_Actions` (order 10, after-save) run as normal. Each handler chunk is a separate transaction, so Case DML stays bounded.

## Impact Analysis

- `Case_Before_Save_Set_Response_Due` is not changed. It stays the create-time rule, and the new Case re-window must use the same tier-to-hours mapping. If the mapping changes, both must change (documented duplication). Open question below.
- `Case_Scheduled_Response_Check` reads `Case.Response_Due__c`. A new, later due date can move a Case from overdue back to not overdue. Cases already at Pending or Escalated are not reset.
- `Case_Before_Save_Mark_Responded` and `Case_After_Save_Escalation_Actions` will run on the Case updates made by the re-window. They are bulk-safe; volume impact is covered in testing.
- `Service_Lead` and `Service_Agent` permission sets change (new field and object read access).
- `Support_Settings__c` is read-only here. Silver has no dedicated hours field, so it falls to `Default_Response_Hours__c`, as today.
- `Ops_Alert__e`, `Ops_Alert_Event_Handler`, `OpsAlertCalloutAction`, `OpsAlertCalloutActionTest` and `Ops_Alerts_API` are untouched and kept as the pattern reference. They are not reused for ERP traffic, because the endpoint and payload differ.
- Data impact: new log rows, one per tier change, so about 20,000 per quarterly load. A retention job or archive is needed. There is no backfill of old tier changes.
- Quarterly load: Finance should load in batches of 200 (Data Loader) and may pause sync with `ERP_Sync_Config__mdt` if needed.

## Integration Pattern

- **Pattern:** Fire and Forget (durable outbox plus platform event), with retry.
- **Sync or async:** async. The user's transaction only inserts the log and publishes the event after commit. The ERP callout runs in the subscriber transaction.
- **Chunking and throttling:** `ErpTierSyncAction` sends at most `ERP_Sync_Config__mdt.Batch_Size__c` Accounts per request, with a cap on callouts per transaction (`Max_Callouts_Per_Run__c`, well below the 100 limit). The subscriber batch size is tuned to match. For 20,000 Accounts at 100 per request that is about 200 ERP calls, spread across subscriber batches.
- **Retry and backoff:** on a non-2xx response or timeout, `Status__c` becomes Retry, `Attempt_Count__c` increases, and `Next_Attempt_At__c` is set to now plus an exponential delay (1, 2, 4, 8, 16, 32 minutes, then every 60 minutes) up to `Deadline_At__c` (`Changed_At__c` plus 24 hours). `ErpTierSyncRetryJob`, scheduled every 5 minutes, republishes `ERP_Tier_Sync__e` for due rows. Platform event retry (`EventBus.RetryableException`) is used only for short transient failures.
- **Maximum outage tolerated:** 24 hours. After the deadline, `Status__c` is Failed and `Account.ERP_Sync_Needs_Review__c` is set to true.
- **Idempotency:** `Correlation_Id__c` (unique external ID, equal to the log record's key) is sent with each request, together with `Changed_At__c`. The ERP must treat a repeat of the same Correlation Id as a no-op and apply the latest `Changed_At__c`, so an older tier cannot overwrite a newer one. A newer change on the same Account supersedes pending older rows (older rows set to Superseded).
- **Failure logging:** HTTP status, response body (truncated) and attempt count on `Tier_Sync_Log__c`.
- **Alerting and human retry:** the Failed status and review flag drive a list view and report for the CSM and Finance Ops. A human retries by editing `Status__c` back to Retry and setting `Next_Attempt_At__c` to now. The retry job picks it up.

```mermaid
sequenceDiagram
    participant U as User or Data load
    participant F as Account_After_Save_Tier_Change
    participant E as ERP_Tier_Sync__e
    participant H as ERP_Tier_Sync_Event_Handler
    participant A as ErpTierSyncAction
    participant X as ERP via ERP_API
    U->>F: Account tier changed
    F->>F: insert Tier_Sync_Log__c (Pending)
    F->>E: publish after commit
    E->>H: deliver in batches
    H->>A: log ids
    A->>X: chunked POST (Correlation_Id__c)
    X-->>A: 2xx or error
    A->>A: update log (Success or Retry or Failed)
    H->>H: re-window open Cases
```

## Testing Strategy

- **Apex tests (new):** `ErpTierSyncActionTest` and `ErpTierSyncRetryJobTest`.
  - Positive: a 2xx response sets the log to Success, with a callout mock (`HttpCalloutMock`).
  - Negative: 500, timeout and 4xx responses. They set Retry with the correct backoff, and Failed plus `Account.ERP_Sync_Needs_Review__c` after the deadline (use a past `Deadline_At__c`).
  - Bulk: 200+ logs in one call produce the expected number of callouts (below the cap), and 20,000 logs are processed over many batches.
  - Idempotency and supersede: two changes on one Account.
  - Permission: `System.runAs` with `ERP_Sync_Admin`, `Service_Lead` and `Service_Agent`, checking log access.
  - Callout-mock: verify payload, headers and the `Correlation_Id__c` value.
- **Flow tests:** flow test definitions for `Account_After_Save_Tier_Change` (changed vs unchanged tier, bulk of 200) and `ERP_Tier_Sync_Event_Handler` (open vs closed Cases, Responded Cases skipped, tiers Platinum, Gold and Silver).
- **Regression:** `OpsAlertCalloutActionTest` must still pass. Run Case flow tests and any existing Case tests, because Case update flows now fire from the re-window.
- **Load test:** a sandbox run with 20,000 Accounts re-tiered, checking limits and ERP call rate.
- **Static analysis:** `sf code-analyzer run` on `ErpTierSyncAction`, `ErpTierSyncRetryJob` and the new flows.

## Deployment Plan

1. Objects and fields: `Tier_Sync_Log__c` (with fields), `ERP_Tier_Sync__e`, `Account.ERP_Sync_Needs_Review__c`, `ERP_Sync_Config__mdt` and its record.
2. Security and integration: External Credential and Named Credential `ERP_API`; permission sets `ERP_Sync_Admin` (new), `Service_Lead` and `Service_Agent` (modified).
3. Apex: `ErpTierSyncAction`, `ErpTierSyncRetryJob` and their tests.
4. Flows: `ERP_Tier_Sync_Event_Handler`, then `Account_After_Save_Tier_Change`, activated last.
5. Test level: `RunSpecifiedTests` with `ErpTierSyncActionTest`, `ErpTierSyncRetryJobTest` and `OpsAlertCalloutActionTest`. Use `RunLocalTests` for production.
6. Pre-deployment: deploy with the sync switch in `ERP_Sync_Config__mdt` set off, and confirm the ERP endpoint and idempotency contract with Finance Ops.
7. Post-deployment: assign `ERP_Sync_Admin`; schedule `ErpTierSyncRetryJob` (12 entries offset by 5 minutes); switch sync on; run a smoke test on one Account. Backfill is not needed. If the ERP does not hold the current tiers, run a one-off initial sync as a separate approved task.
8. Rollback: turn the switch off and deactivate `Account_After_Save_Tier_Change`, then abort the scheduled jobs, then redeploy the previous versions. Pending log rows are retained for replay.

## Assumptions and Open Questions

- The ERP exposes an authenticated HTTPS endpoint that accepts a bulk tier update and is idempotent on a correlation id. Endpoint and auth type are not known.
- Re-windowing computes the new due date as now plus hours, as `Case_Before_Save_Set_Response_Due` does at creation. Confirm with Support whether it should instead be Case created date plus hours, and whether Cases that are already Pending or Escalated should be left alone.
- Silver maps to the default hours, as in the existing formula. Confirm that is intended.
- Platform event flow subscriber batch size and delivery latency need verifying in a sandbox to confirm the 5-minute target under load. Subscriber batch size configuration may need `PlatformEventSubscriberConfig` metadata (not listed in the manifest types).
- Flow `$Record__Prior` is used to detect a tier change. Standard Account fields are not assumed beyond `Id`.
- The volume of open Cases per Account is unknown. If it is very high, the re-window may need Batch Apex.
- Retention period for `Tier_Sync_Log__c` is not defined.

```json advisor-manifest
{
  "requirementId": "REQ-002",
  "recommendation": {
    "option": "A",
    "automation": "hybrid",
    "integrationPattern": "fire-and-forget via platform event with durable outbox and retry"
  },
  "components": [
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.CSM__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Response_Due__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Responded__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Support_Settings__c.Platinum_Response_Hours__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Support_Settings__c.Gold_Response_Hours__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Support_Settings__c.Default_Response_Hours__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.ERP_Sync_Needs_Review__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Tier_Sync_Log__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Account__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Old_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.New_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Changed_By__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Changed_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Attempt_Count__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Next_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Deadline_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Last_HTTP_Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Last_Response__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "Tier_Sync_Log__c.Correlation_Id__c", "status": "new", "action": "create" },
    { "type": "PlatformEvent", "name": "ERP_Tier_Sync__e", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__e.Log_Id__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__e.Account_Id__c", "status": "new", "action": "create" },
    { "type": "Flow", "name": "Account_After_Save_Tier_Change", "status": "new", "action": "create", "object": "Account" },
    { "type": "Flow", "name": "ERP_Tier_Sync_Event_Handler", "status": "new", "action": "create", "object": "ERP_Tier_Sync__e" },
    { "type": "ApexClass", "name": "ErpTierSyncAction", "status": "new", "action": "create" },
    { "type": "ApexMethod", "name": "ErpTierSyncAction.send", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncRetryJob", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncActionTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncRetryJobTest", "status": "new", "action": "create" },
    { "type": "NamedCredential", "name": "ERP_API", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "ERP_Sync_Config__mdt", "status": "new", "action": "create" },
    { "type": "CustomMetadataRecord", "name": "ERP_Sync_Config__mdt.Default", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "ERP_Sync_Admin", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "Service_Lead", "status": "existing", "action": "modify" },
    { "type": "PermissionSet", "name": "Service_Agent", "status": "existing", "action": "modify" }
  ],
  "impacted": [
    { "type": "Flow", "name": "Case_Before_Save_Set_Response_Due", "reason": "create-time rule that shares the tier-to-hours mapping with the new re-window" },
    { "type": "Flow", "name": "Case_Scheduled_Response_Check", "reason": "reads Case.Response_Due__c, which the re-window now changes" },
    { "type": "Flow", "name": "Case_Before_Save_Mark_Responded", "reason": "fires on Case updates made by the re-window" },
    { "type": "Flow", "name": "Case_After_Save_Escalation_Actions", "reason": "fires on Case updates made by the re-window" },
    { "type": "CustomField", "name": "Case.Escalation_Status__c", "reason": "read by the scheduled check after due dates move" },
    { "type": "PlatformEvent", "name": "Ops_Alert__e", "reason": "existing async callout pattern followed, not changed" },
    { "type": "Flow", "name": "Ops_Alert_Event_Handler", "reason": "pattern reference, not changed" },
    { "type": "ApexClass", "name": "OpsAlertCalloutAction", "reason": "pattern reference, not changed" },
    { "type": "ApexClass", "name": "OpsAlertCalloutActionTest", "reason": "regression test that must keep passing" },
    { "type": "NamedCredential", "name": "Ops_Alerts_API", "reason": "not reused; separate ERP credential created" }
  ]
}
```
