## Requirement Summary

- When `Account.Tier__c` changes in Salesforce, the ERP must have the new tier within 5 minutes. Salesforce owns the tier and the success manager. The ERP owns the billing relationship.
- If the ERP rejects the call or does not answer, retry with backoff for up to 24 hours. After that, flag the Account for a human.
- Keep an audit trail of every sync attempt: who changed the tier, when, and what the ERP answered.
- Once a quarter, Finance re-tiers about 20,000 Accounts in one data load. This must not hit governor limits and must not flood the ERP.
- Open Cases on a re-tiered Account must pick up the new response window (`Case.SLA_Due_At__c`, driven by `SLA_Policy__mdt`).
- Constraint: stay inside the org's existing style. Account and Case automation lives in the trigger framework (`TriggerHandler`), and outbound calls use Named Credentials with async Apex.

## Discovery Findings

**Account automation (order-of-execution relevant)**
- Trigger `AccountTrigger` (after update) calls `AccountTriggerHandler`, which extends `TriggerHandler`. There are no flows and no validation rules on Account.
- `AccountTriggerHandler.afterUpdate` already detects `Account.Tier__c` changes and calls `CaseService.recalculateSlaForAccounts(Set<Id>)`. **Requirement 5 is already implemented for small volumes.**
- `TriggerHandler.isActive` reads `Trigger_Setting__mdt` (record `Trigger_Setting.Account`). This switch disables the whole Account trigger, including the SLA recalculation, so it is too coarse to serve as an ERP kill switch.

**Case automation**
- Trigger `CaseTrigger` (before and after, insert and update) calls `CaseTriggerHandler`. The only flow is `Case_Quick_Close`, which touches `Case.Status`.
- `CaseService.recalculateSlaForAccounts` runs `CaseSelector.selectOpenByAccountIds` (`WITH USER_MODE`, no LIMIT), sets `Case.SLA_Due_At__c = null`, calls `CaseService.applySlaDates`, then runs `update openCases`. That DML fires `CaseTrigger` again.

**Gaps found in the existing Case SLA path (these matter for requirements 4 and 5)**
1. **Unbounded volume.** The handler passes every changed Account in the trigger batch to one synchronous call. A 200-Account chunk with many open Cases each can exceed the 10,000 DML-row limit or the 50,000 SOQL-row limit. At 20,000 Accounts, the quarterly load will hit this.
2. **SLA is blanked when no policy matches.** `Case.SLA_Due_At__c` is nulled first. `SlaPolicyService.getResponseMinutes` then returns null when no `SLA_Policy__mdt` row matches, because only `SLA_Policy.Gold_High`, `SLA_Policy.Platinum_High` and `SLA_Policy.Platinum_Medium` exist. Examples are Standard tier or Low priority. Those Cases end with no due date, and `CaseSlaMonitorBatch` (which filters on `SLA_Due_At__c < now`) then never escalates them.
3. **User-mode query.** The query runs as the user who changed the tier. The data-load user needs Case read access and FLS on `Case.SLA_Due_At__c`, otherwise the recalculation fails or returns nothing.

**Integration and audit assets that can be reused**
- `Integration_Log__c` (OWD Private) has `Direction__c`, `Endpoint__c`, `Payload__c`, `Status_Code__c` and `Related_Record_Id__c`. `IntegrationLogger.logOutbound` and `IntegrationLogger.flush` write it. `IntegrationLogger` is `without sharing`, and the callers flush once at the end.
- `OutboundNotificationQueueable` (`Queueable, Database.AllowsCallouts`) and `OpsNotificationService` (callout via Named Credential `Ops_Webhook`) are the existing outbound pattern. Neither retries.
- `CaseSlaMonitorBatch` is `Schedulable` and `Database.Batchable`, so there is precedent for scheduled sweepers.
- `Support_Manager` already has edit access on `Account.Tier__c` and read access on `Integration_Log__c`.

**Not present**
- No ERP Named Credential, no outbox or retry object, no "needs review" flag on Account, no per-Account sync status, and no ERP configuration. `Integration_Log__c` has no "changed by" field and does not hold the ERP response separately from the request.

## Architecture Options

### Option A: Outbox object + Queueable drain + scheduled retry sweeper (Apex, trigger framework)
- **Summary:** `AccountTriggerHandler.afterUpdate` writes one `ERP_Tier_Sync__c` outbox row per changed Account. The row records the tier, the old tier and the changing user. A chained `ErpTierSyncQueueable` drains Pending rows through a new Named Credential. A scheduled `ErpTierSyncSweeper` picks up retries. Each attempt is written to `Integration_Log__c`.
- **Components:** `ERP_Tier_Sync__c`, `ERP_Sync_Config__mdt`, `ErpTierSyncOutbox`, `ErpTierSyncService`, `ErpTierSyncQueueable`, `ErpTierSyncSweeper`, `AccountSlaRecalcQueueable`, Named Credential `ERP_Billing`, `Account.ERP_Sync_Review_Required__c`.
- **Pros:**
  - Durable: the outbox survives outages.
  - Retry window is 24 hours and fully controlled.
  - Throttle is configurable.
  - Audit is queryable.
  - Matches the existing trigger-framework style.
  - Reuses `IntegrationLogger`.
- **Cons:** New custom object. Chained Queueables need care to avoid duplicate drainers. The retry cadence is bounded by the sweeper schedule.
- **Risk:** Medium. Concurrent drainers during the bulk load, and the ERP's rate limits, which are unknown.

### Option B: Platform event `Account_Tier_Changed__e` + subscriber trigger with `EventBus.RetryableException`
- **Summary:** Publish an event on a tier change. A subscriber trigger makes the callout.
- **Components:** a new platform event, an event trigger, a subscriber class, Named Credential `ERP_Billing`.
- **Pros:** Decouples the callout from the user transaction. Less custom data model.
- **Cons:** Platform event retry is limited to 9 retries over a short window, and cannot cover 24 hours with backoff. There is no human-visible stuck record. Audit needs a separate store anyway. Throttling 20,000 events is awkward. Added a second async mechanism to a trigger-framework object.
- **Risk:** High. It fails requirement 2 as written.

### Option C: Flow-only (record-triggered flow on Account + scheduled path)
- **Summary:** A record-triggered flow with an HTTP callout action.
- **Pros:** Admin-maintainable.
- **Cons:** Account is fully Apex-automated, so this would add a second automation tool to the object with no clean order control against `AccountTrigger`. It has weak retry and backoff, weak bulk throttling, and cannot guarantee idempotency or 24-hour retry semantics.
- **Risk:** High.

## Recommendation

Choose **Option A**. Account is already automated by `AccountTrigger` and the `TriggerHandler` framework, so the new logic belongs in `AccountTriggerHandler` rather than in a Flow (flow-vs-apex R1, R3, R4 all lean to Apex). An outbox row (`ERP_Tier_Sync__c`) gives durable queueing, a 24-hour retry clock, a human-retryable stuck record and an audit key. A config-driven chained Queueable meets the 5-minute target for interactive changes and throttles the quarterly 20,000-row load. Case response-window recalculation stays in `CaseService.recalculateSlaForAccounts`. It gets two fixes: it is moved off the synchronous path for large batches, and it no longer blanks `SLA_Due_At__c` when no policy matches. Platform events cannot retry for 24 hours.

## Architecture Decision Record

- **Title:** Outbox-driven tier sync to the ERP with bounded, throttled async delivery.
- **Status:** Proposed
- **Context:** Tier changes must reach the ERP within 5 minutes. Failures must be retried for 24 hours and then escalated to a human. Every attempt must be auditable. A quarterly 20,000-Account load must respect governor limits and the ERP's capacity. Open Cases must pick up the new response window, which already happens via `AccountTriggerHandler.afterUpdate`, but the existing path is unbounded.
- **Decision:**
  1. Add the outbox object `ERP_Tier_Sync__c`. `AccountTriggerHandler.afterUpdate` creates rows through `ErpTierSyncOutbox`. Older Pending rows for the same Account are marked Superseded.
  2. `ErpTierSyncQueueable` claims up to `ERP_Sync_Config__mdt.Rows_Per_Job__c` rows, calls the ERP through Named Credential `ERP_Billing`, and re-chains itself while due rows remain. It does DML only after all callouts.
  3. `ErpTierSyncSweeper` (Schedulable) restarts the drain for retry rows whose `Next_Attempt_At__c` is due. It handles the exponential backoff.
  4. Every attempt is logged in `Integration_Log__c` through the existing `IntegrationLogger`, with `Related_Record_Id__c` set to the outbox row Id. The changing user is stored on the outbox row.
  5. After 24 hours from the first attempt, the row becomes Failed. `Account.ERP_Sync_Review_Required__c` is set and a standard Task is created for `Account.Success_Manager__c`.
  6. `CaseService.recalculateSlaForAccounts` is kept. It is modified to keep the previous SLA when no policy matches, and large batches are handed to `AccountSlaRecalcQueueable`.
- **Alternatives considered:** Option B (platform events), rejected because the retry window is too short and the audit is separate. Option C (Flow), rejected because it would add a second automation tool to an Apex-automated object.
- **Consequences:** One new custom object and a small amount of config. Integration data volume grows (one `Integration_Log__c` row per attempt). Users who change tiers, and the data-load user, need external credential principal access (see Security Model). The ERP must support idempotent upserts and, ideally, a rate or batch contract (see Open Questions).

## Data Model (ERD)

```mermaid
erDiagram
    Account ||--o{ ERP_Tier_Sync__c : "has sync rows"
    Account ||--o{ Case : "has cases"
    User ||--o{ ERP_Tier_Sync__c : "changed by"
    ERP_Tier_Sync__c ||--o{ Integration_Log__c : "attempt logs via Related_Record_Id__c"
    Account {
        Picklist Tier__c
        Lookup Success_Manager__c
        Picklist Support_Region__c
        Checkbox ERP_Sync_Review_Required__c "new"
    }
    Case {
        DateTime SLA_Due_At__c
        DateTime First_Response_At__c
        Checkbox Escalated__c
    }
    ERP_Tier_Sync__c {
        Lookup Account__c "new"
        Text Tier_Value__c "new"
        Text Previous_Tier__c "new"
        Lookup Changed_By__c "new"
        Picklist Status__c "new"
        Number Attempt_Count__c "new"
        DateTime Next_Attempt_At__c "new"
        DateTime First_Attempt_At__c "new"
        Number Last_Response_Code__c "new"
        LongTextArea Last_Response_Body__c "new"
    }
    Integration_Log__c {
        Picklist Direction__c
        Text Endpoint__c
        LongTextArea Payload__c
        Number Status_Code__c
        Text Related_Record_Id__c
    }
```

## Security Model

- **Permission sets, not profiles.**
  - New `ERP_Sync_Operator`: read on `ERP_Tier_Sync__c` (all fields); edit on `ERP_Tier_Sync__c.Status__c` and `ERP_Tier_Sync__c.Next_Attempt_At__c` so a human can re-queue a Failed row; edit on `Account.ERP_Sync_Review_Required__c`. Intended for Finance Ops and Support Managers.
  - `Support_Manager` is unchanged. It already edits `Account.Tier__c` and reads `Integration_Log__c`. `Support_Agent` keeps read-only `Account.Tier__c`.
  - New `ERP_Billing_Access`: grants principal access on the ERP external credential and execute access on `ErpTierSyncQueueable` and `ErpTierSyncService`. See the integration note below.
- **Who may change the tier.** Unchanged: only `Support_Manager` has edit FLS on `Account.Tier__c`. The Finance data-load user needs the same field access through a permission set. This is enforced by FLS, not by UI.
- **Record access.** `ERP_Tier_Sync__c` is Private (OWD). Operators get `viewAllRecords` through `ERP_Sync_Operator`. `Integration_Log__c` stays Private with `viewAll` for Support_Manager. Reports on sync health need read access to `ERP_Tier_Sync__c`.
- **Apex sharing and user mode.**
  - `ErpTierSyncService`, `ErpTierSyncQueueable`, `ErpTierSyncSweeper` and `AccountSlaRecalcQueueable` are `with sharing`.
  - `ErpTierSyncOutbox` is `without sharing`, deliberately narrow and justified by the `IntegrationLogger` precedent. It only inserts or supersedes outbox rows, so that users who change tiers do not need create access on the outbox. Document this in the class header.
  - User-facing queries use `WITH USER_MODE`. The drain and sweep SOQL runs as the integration user (see below) with `WITH USER_MODE` and the permission sets above.
- **Automation context.** The trigger handler runs in the context of the user who changed the tier. The outbox write is system-mode through the narrow class above. This is acceptable because the payload is just the tier.
- **Integration.**
  - New Named Credential `ERP_Billing` with an External Credential, with no secrets in code or custom metadata.
  - A Queueable runs as the user who enqueued it, so principal access must be granted to users who can change tiers and to the data-load user through `ERP_Billing_Access`. The sweeper is scheduled by a dedicated integration user with minimum permissions (read Account tier fields, create `Integration_Log__c`, edit `ERP_Tier_Sync__c`).
  - Endpoint is a placeholder. No credentials are in this design.
- **Audit.** `ERP_Tier_Sync__c` stores `Changed_By__c`, tier and previous tier, timestamps, attempt count and the last ERP response. Every attempt additionally logs a `Integration_Log__c` row (status code, request and response JSON in `Payload__c`). Field history tracking on `Account.Tier__c` is recommended as the independent record of the change.

## Flow vs Apex Decision

| Piece | Decision | Rule | Order-of-execution impact |
|---|---|---|---|
| Detect tier change and write outbox rows | Apex, in `AccountTriggerHandler.afterUpdate` | R1: Account is trigger-framework only (+3). R3: multi-object state | After-update on Account, after `before` logic. It runs before the SLA recalculation call in the same method. No Account flows exist, so there is no ordering conflict. |
| ERP callout | Apex Queueable (`Database.AllowsCallouts`) | R5: callouts neutral, must be async. R4: bulk volume (+1) | Runs after commit in its own transaction. |
| Retry, backoff, 24h cutoff | Apex Schedulable sweeper + Queueable | R3: state and retries (+2) | Independent of user transactions. |
| Case response-window recalculation | Apex, existing `CaseService.recalculateSlaForAccounts` | R1, R4 | The Case update fires `CaseTrigger` again. `CaseTriggerHandler.beforeUpdate` also touches SLA logic, so confirm no recursion and no double-set (see Impact Analysis). |
| Human re-queue of a Failed row | Declarative (edit `ERP_Tier_Sync__c.Status__c` via a list view or page layout) | R6: admins maintain it | No automation added. The sweeper picks the row up. |

The one deliberate score override is that we use no Flow at all on Account, even though R6 favours Flow for admin-maintained rules. A second automation tool on Account would need explicit order control, and the retry and throttle behaviour is not expressible in Flow.

## Impact Analysis

- **`AccountTriggerHandler.afterUpdate` (modified).** Adds outbox creation next to the existing SLA recalculation. The tier comparison loop is shared. The recalculation call goes through a size guard that hands large batches to `AccountSlaRecalcQueueable`.
- **`CaseService.recalculateSlaForAccounts` (modified).** Does not clear `SLA_Due_At__c` for a Case when `SlaPolicyService.getResponseMinutes` returns null. Processes at most a bounded number of Cases per transaction.
- **`AccountSelector.selectByIds`, `CaseSelector.selectOpenByAccountIds`, `SlaPolicyService.getResponseMinutes` (reused).** Confirm `AccountSelector.selectByIds` returns `Tier__c` (the dependency list says it references it). Confirm that `CaseSelector.selectOpenByAccountIds` is still adequate for bounded chunks.
- **`IntegrationLogger` (reused).** It is `without sharing` and flushes via one insert. It must be called after the last callout in a transaction (DML before a callout in the same transaction is an error). Volume rises by one row per sync attempt, so a retention or purge job is needed.
- **`TriggerHandler`, `Trigger_Setting.Account`.** Still switches the whole Account trigger, including SLA recalculation. The new `ERP_Sync_Config__mdt.Is_Active__c` is the dedicated ERP kill switch.
- **`CaseTrigger` / `CaseTriggerHandler` / `CaseSlaMonitorBatch`.** The recalculation DML fires `CaseTrigger`. `CaseSlaMonitorBatch` depends on `SLA_Due_At__c`, so fixing the blanking behaviour improves its escalation coverage. `Case_Quick_Close` (flow on `Case.Status`) is unaffected.
- **Policy data.** `SLA_Policy__mdt` has only three records. Decide with the business whether Standard tier and other priorities need policy rows. Otherwise they keep their old `SLA_Due_At__c`.
- **Tests.** `CaseServiceTest` (`setsSlaDueOnInsertForPlatinumHigh`, `stampsFirstResponse`) and `CaseSlaMonitorBatchTest` must keep passing. `TestDataFactory` (`platinumAccount`, `highPriorityCases`) is reused. There is no existing `AccountTriggerHandler` test class, so one is created.
- **Permission sets.** `Support_Manager` and `Support_Agent` are not changed. New sets are added and assigned.
- **Data and migration.** Existing Accounts have no outbox rows. An initial baseline load, if the ERP needs one, would be a separate one-off (see Open Questions). Add `Account.ERP_Sync_Review_Required__c` with default false.

## Integration Pattern

- **Pattern:** Fire and Forget (outbox + Queueable + retry), delivered through a Named Credential.
- **Sync or async:** Asynchronous. The user transaction only writes the outbox row. The first attempt starts right after commit through `ErpTierSyncQueueable`, which meets the 5-minute target in normal operation.
- **Request:** `PUT`/`POST` to the ERP with the Account Id, new tier, outbox row Id as an idempotency key, and the changing user's Id. The latest `Account.Tier__c` is read at send time, so the newest value always wins. Older Pending rows for the Account are marked Superseded.
- **Throttling and bulk.**
  - `ERP_Sync_Config__mdt` (record `ERP_Sync_Config.Default`) sets `Rows_Per_Job__c` (default 25, to stay under the 100-callout and 120-second callout limits), `Delay_Minutes__c` (0 to 10, applied through the Queueable delay when chaining) and `Is_Active__c`.
  - Before enqueuing, the trigger path checks `AsyncApexJob` for a queued or running `ErpTierSyncQueueable` and skips if one exists. Each drainer claims rows with `FOR UPDATE` and sets Status Sending, so overlapping drainers cannot send a row twice.
  - A 20,000-row load produces 20,000 outbox rows (inserted in the 200-record trigger chunks) drained at roughly Rows_Per_Job per job, so the ERP sees a controlled rate that can be tuned.
  - The 5-minute target applies to normal interactive changes. During the quarterly load, the drain time depends on the configured rate (see Open Questions).
- **Retry and backoff.** On a non-2xx response, timeout or exception: Attempt_Count__c is incremented, `Next_Attempt_At__c` is set to now plus min(base times 2 to the power of attempts, cap), with a 15-minute base and a 240-minute cap. `ErpTierSyncSweeper` runs every 15 minutes and re-starts the drain for due rows. 4xx responses that are clearly permanent (for example 400 or 422) go straight to Failed after the first attempt and flag the Account.
- **Maximum outage tolerated:** 24 hours counted from `First_Attempt_At__c`, then the row is Failed.
- **Idempotency:** the outbox row Id travels as the idempotency key, and the ERP upserts on Account Id plus that key. A resend after a lost response is safe.
- **Failure logging:** each attempt writes one `Integration_Log__c` row (Direction Outbound, status code, request and response in `Payload__c`, `Related_Record_Id__c` = outbox row Id). The outbox row keeps the last code and body.
- **Alerting and human retry:** on Failed, `Account.ERP_Sync_Review_Required__c` = true and a standard Task is created for `Account.Success_Manager__c`. A manager corrects the cause and resets `ERP_Tier_Sync__c.Status__c` to Pending. The sweeper re-sends, and a success clears the Account flag.

```mermaid
sequenceDiagram
    participant U as User or data load
    participant T as AccountTrigger
    participant O as ERP_Tier_Sync__c
    participant Q as ErpTierSyncQueueable
    participant E as ERP (ERP_Billing)
    participant L as Integration_Log__c
    U->>T: update Account.Tier__c
    T->>O: insert Pending row(s)
    T->>Q: enqueue if none running
    Q->>E: callout with idempotency key
    E-->>Q: response
    Q->>L: log attempt
    Q->>O: Succeeded or Retrying with Next_Attempt_At__c
```

## Testing Strategy

- **`AccountTriggerHandlerTest` (new):** tier change creates one outbox row; no change creates none; bulk of 200 Accounts creates 200 rows and does not exceed limits; Superseded handling for repeat changes; kill switch off creates no rows.
- **`ErpTierSyncServiceTest` (new):** uses `ErpTierSyncMock` (`HttpCalloutMock`) for 200 (Succeeded), 500 (Retrying with backoff), timeout, and 400 (Failed immediately). Verifies idempotency key, attempt logging in `Integration_Log__c`, the 24-hour cutoff (set `First_Attempt_At__c` in the past), the Task for `Account.Success_Manager__c`, and `ERP_Sync_Review_Required__c`.
- **Bulk:** 200+ outbox rows drained in `Rows_Per_Job__c` chunks, with no duplicate sends under two concurrent drainers (claim logic). Queueable chaining is tested with `Test.startTest` / `Test.stopTest`.
- **`ErpTierSyncSweeperTest` (new):** due rows are picked up and not-yet-due rows are not.
- **`AccountSlaRecalcQueueableTest` (new) and `CaseServiceTest` (extended):** a Case with no matching policy keeps its `SLA_Due_At__c`; a matching policy updates it; a large Account batch is routed to the Queueable and stays under DML limits.
- **Permission:** `System.runAs` with `Support_Manager` plus `ERP_Billing_Access` (tier change succeeds and the outbox row is written); with `Support_Agent` (cannot edit the tier); with `ERP_Sync_Operator` (can reset `Status__c`).
- **Regression:** `CaseServiceTest`, `CaseSlaMonitorBatchTest` and any tests using `TestDataFactory.platinumAccount` must keep passing.
- **Static analysis:** `sf code-analyzer run` on all changed and new Apex.

## Deployment Plan

1. Deploy `ERP_Tier_Sync__c` and its fields, `Account.ERP_Sync_Review_Required__c`, `ERP_Sync_Config__mdt` and the record `ERP_Sync_Config.Default` with `Is_Active__c` = false.
2. Deploy External Credential and Named Credential `ERP_Billing` (endpoint and auth configured per environment outside source control), then permission sets `ERP_Sync_Operator` and `ERP_Billing_Access`.
3. Deploy Apex: `ErpTierSyncOutbox`, `ErpTierSyncService`, `ErpTierSyncQueueable`, `ErpTierSyncSweeper`, `AccountSlaRecalcQueueable`, the modified `AccountTriggerHandler` and `CaseService`, and the tests. Test level: `RunSpecifiedTests` with the new tests plus `CaseServiceTest` and `CaseSlaMonitorBatchTest` (or `RunLocalTests` for production).
4. Post-deployment: assign `ERP_Billing_Access` to the integration user and to users and the data-load user who change tiers; assign `ERP_Sync_Operator` to Finance Ops and managers; register `ErpTierSyncSweeper` on a 15-minute cron under the integration user; enable field history on `Account.Tier__c`; add a list view of Failed rows.
5. Turn `ERP_Sync_Config.Default.Is_Active__c` on in a sandbox first, run a smoke test against an ERP test endpoint, then production. Dry-run the quarterly load volume in a full sandbox before the next re-tier.
6. Data backfill: none for existing rows. An initial tier baseline to the ERP, if wanted, is a separate controlled job.
7. Rollback: set `Is_Active__c` to false (stops new rows and sending), abort the sweeper job, deactivate or revert the `AccountTriggerHandler` change and redeploy the previous `CaseService` and `AccountTriggerHandler` versions. Outbox rows stay as a record.

## Assumptions and Open Questions

- The ERP identifies the customer by Salesforce Account Id and supports idempotent upserts using a client-supplied key. If it keys on another identifier, a new Account field is needed (not verified in the org).
- ERP rate limits, latency and whether it has a batch endpoint are unknown. `Rows_Per_Job__c` and `Delay_Minutes__c` defaults must be agreed with the ERP team. If a batch endpoint exists, it is the better answer to requirement 4.
- Whether the 5-minute target must also hold during the quarterly bulk load. The design assumes it applies to normal changes only.
- Contents of `CaseTriggerHandler.beforeUpdate` and the SOQL fields returned by `AccountSelector.selectByIds` were taken from the inventory, not fully verified. Check for recursion when the recalculation updates Cases.
- Business decision needed on SLA policy rows for Standard tier and other priorities (only three `SLA_Policy__mdt` records exist), and whether recalculated SLA should be measured from now (current behaviour) or from Case creation.
- Which user changes tiers in the Finance data load, and that this user has Case read access and FLS on `Case.SLA_Due_At__c` for the user-mode Case query.
- Retention period for `Integration_Log__c` and `ERP_Tier_Sync__c` rows.
- Exact new field API names, picklist values and the sweeper cadence are proposals.

```json advisor-manifest
{
  "requirementId": "REQ-002",
  "recommendation": {
    "option": "A",
    "automation": "apex",
    "integrationPattern": "fire-and-forget via outbox object, chained Queueable and scheduled retry sweeper"
  },
  "components": [
    { "type": "CustomObject", "name": "Account", "status": "existing", "action": "modify" },
    { "type": "CustomField", "name": "Account.Tier__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Success_Manager__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.ERP_Sync_Review_Required__c", "status": "new", "action": "create" },
    { "type": "CustomObject", "name": "Case", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.SLA_Due_At__c", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "Integration_Log__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Direction__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Endpoint__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Payload__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Status_Code__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Integration_Log__c.Related_Record_Id__c", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "ERP_Tier_Sync__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Account__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Tier_Value__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Previous_Tier__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Changed_By__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Attempt_Count__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Next_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.First_Attempt_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Last_Response_Code__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Tier_Sync__c.Last_Response_Body__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "ERP_Sync_Config__mdt", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Sync_Config__mdt.Is_Active__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Sync_Config__mdt.Rows_Per_Job__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "ERP_Sync_Config__mdt.Delay_Minutes__c", "status": "new", "action": "create" },
    { "type": "CustomMetadataRecord", "name": "ERP_Sync_Config.Default", "status": "new", "action": "create" },
    { "type": "CustomMetadataType", "name": "Trigger_Setting__mdt", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataRecord", "name": "Trigger_Setting.Account", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataType", "name": "SLA_Policy__mdt", "status": "existing", "action": "reuse" },
    { "type": "NamedCredential", "name": "ERP_Billing", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "ERP_Sync_Operator", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "ERP_Billing_Access", "status": "new", "action": "create" },
    { "type": "ApexTrigger", "name": "AccountTrigger", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "AccountTriggerHandler", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "AccountTriggerHandler.afterUpdate", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseService", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseService.recalculateSlaForAccounts", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseService.applySlaDates", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "AccountSelector", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "AccountSelector.selectByIds", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseSelector", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "CaseSelector.selectOpenByAccountIds", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "SlaPolicyService", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "SlaPolicyService.getResponseMinutes", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "IntegrationLogger", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "IntegrationLogger.logOutbound", "status": "existing", "action": "reuse" },
    { "type": "ApexMethod", "name": "IntegrationLogger.flush", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "TriggerHandler", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "TestDataFactory", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseServiceTest", "status": "existing", "action": "extend" },
    { "type": "ApexClass", "name": "ErpTierSyncOutbox", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncService", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncSweeper", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "AccountSlaRecalcQueueable", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "AccountTriggerHandlerTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncServiceTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncSweeperTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "AccountSlaRecalcQueueableTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "ErpTierSyncMock", "status": "new", "action": "create" }
  ],
  "impacted": [
    { "type": "ApexTrigger", "name": "CaseTrigger", "reason": "SLA recalculation DML on Case re-fires the trigger" },
    { "type": "ApexClass", "name": "CaseTriggerHandler", "reason": "runs on Case updates caused by SLA recalculation; check recursion" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatch", "reason": "relies on Case.SLA_Due_At__c, which no longer gets blanked when no policy matches" },
    { "type": "ApexClass", "name": "CaseSlaMonitorBatchTest", "reason": "regression for SLA date behaviour" },
    { "type": "ApexClass", "name": "OutboundNotificationQueueable", "reason": "existing async outbound pattern, shares Queueable and callout limits" },
    { "type": "ApexClass", "name": "OpsNotificationService", "reason": "shares IntegrationLogger and callout limits in the same org" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "reason": "existing outbound integration, independent of ERP_Billing" },
    { "type": "PermissionSet", "name": "Support_Manager", "reason": "holds Account.Tier__c edit; users also need ERP_Billing_Access assigned" },
    { "type": "PermissionSet", "name": "Support_Agent", "reason": "read-only on Account.Tier__c, must stay unable to change the tier" },
    { "type": "Flow", "name": "Case_Quick_Close", "reason": "Case automation unaffected but part of Case regression" }
  ]
}
```
