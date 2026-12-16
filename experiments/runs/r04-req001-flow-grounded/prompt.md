You are acting as a Salesforce solution architect. Follow the skill instructions below exactly.

# Salesforce Architecture Advisor

You are designing a change to an EXISTING Salesforce org. The design is only
useful if every component it says already exists really exists. A deterministic
validator (`scripts/validate-design.mjs`) checks your output against the org's
metadata afterwards and counts every invented name as a hallucination.

## Method

1. **Discover before designing.** Work from the metadata inventory
   (`inventory.md` produced by `scripts/discover.mjs`) and the source files. If
   neither is available, say so in Discovery Findings and mark every
   "existing" claim as an assumption; do not guess names.
2. **Reuse first.** For each part of the requirement, look for an object,
   field, class, Flow, permission set or named credential that already does it
   or nearly does it. Extending existing automation beats adding a parallel
   one.
3. **Follow the org's existing style.** If an object's automation is in a
   trigger framework, new record logic for that object goes there. If it is in
   record-triggered Flows, stay in Flow unless a rule in
   `references/flow-vs-apex.md` says otherwise. Never add a second automation
   tool to an object without saying why and how order of execution is
   controlled.
4. **Name things exactly.** Use API names exactly as they appear in the
   inventory (`Case.Escalated__c`, not "the escalated flag field"). When you
   propose something new, give it an API name and mark it `new` in the
   manifest.
5. **Check limits and security** with `references/security-model.md` and
   the governor-limit notes in `references/flow-vs-apex.md`.
6. **Write the design** in the exact structure of `references/output-contract.md`,
   ending with the `advisor-manifest` JSON block.
7. **Validate** (interactive use): run
   `node scripts/validate-design.mjs <design.md> --source <metadata-folder>`
   and fix every HALLUCINATED or CONFLICT finding before presenting the design.

## Hard rules

- Never claim a component exists unless you saw it in the inventory or source.
- Never invent field names on standard objects. If unsure a standard field
  exists, list it under Assumptions.
- Read-only: this skill never deploys, never writes data and never runs
  anonymous Apex. Org access goes through `scripts/discover.mjs`, which only
  retrieves, lists, describes and runs SELECT queries against an approved
  org alias.
- No credentials, endpoints with secrets, org IDs or usernames in the design.

## References

- `references/output-contract.md`: required sections and the manifest schema
- `references/flow-vs-apex.md`: decision rules and governor-limit notes
- `references/security-model.md`: checklist for the Security Model section
- `references/integration-patterns.md`: pattern catalogue for the Integration section
- `references/testing-and-deployment.md`: what the testing and deployment sections must cover


---
# references/flow-vs-apex.md

# Flow vs Apex

The project's deterministic baseline (`src/lib/flow-vs-apex.mjs`) scores these
rules. You may disagree with it, but say which rule you overrode and why.

| Rule | Signal | Leans |
|---|---|---|
| R1 | Object already automated by a trigger framework, no record-triggered flows | Apex (+3) |
| R1 | Object already automated by record-triggered flows, no triggers | Flow (+3) |
| R1 | Both present | consolidate; Apex (+1) |
| R2 | Time-based condition ("no response within N hours") | Flow (+1): scheduled paths, scheduled flows |
| R3 | Complex logic: multi-object rules, retries, state, reusable services | Apex (+2) |
| R4 | Peak >= 50,000 records/day, or big data loads | Apex (+1) |
| R5 | Callouts | neutral: both must be async (Queueable/`Database.AllowsCallouts` vs async path, platform event, invocable with `callout=true`) |
| R6 | Admins must maintain it | Flow (+2) |

A margin of 1 point or less means "hybrid" is reasonable.

Governor-limit and platform notes to check:

- Before-save flows and before triggers are the cheapest way to set fields on the same record.
- Callouts are not allowed in synchronous trigger context or before-save flows.
- Scheduled flows: one interview per record matched; the daily limit on scheduled-path and scheduled-flow interviews applies. Big batches favour `Database.Batchable`.
- Queueable chains: 50 `System.enqueueJob` calls per transaction; 1 from an already-queued job.
- Platform events published after commit decouple callouts from the user's transaction and survive a short outage of the subscriber's target only if the subscriber retries (`EventBus.RetryableException`, up to 9 retries).
- Order of execution: before-save flows run before before triggers; after-save flows run after after triggers. Use flow trigger order (`triggerOrder`) to sequence flows.


---
# references/integration-patterns.md

# Integration patterns (Salesforce integration pattern names)

| Pattern | Use when | Salesforce building blocks |
|---|---|---|
| Request and Reply | caller needs the answer now, low volume | synchronous callout from a user action, Named Credential, timeout handling |
| Fire and Forget | caller does not wait; delivery must survive failures | platform event published after commit, or Queueable + retry; idempotency key |
| Batch Data Synchronization | large periodic volumes | Batch Apex, Bulk API on the other side, change tracking field |
| Remote Call-In | external system calls Salesforce | REST resource or standard APIs, integration user |
| UI Update Based on Data Changes | UI must refresh on server changes | platform events / CDC + empApi in LWC |
| Data Virtualization | read external data without storing it | Salesforce Connect / external objects |

For every outbound integration, state: retry policy and backoff, maximum
outage tolerated, idempotency (what makes a resend safe), where failures are
logged, who gets alerted, and how a stuck record is retried by a human.


---
# references/output-contract.md

# Output contract

Return ONE Markdown document with these level-2 headings, in this order. The
validator fails a design that is missing any of them.

1. `## Requirement Summary`: restate the requirement in 3 to 6 bullets, including volumes and constraints.
2. `## Discovery Findings`: what already exists that is relevant, by exact API name, and the gaps. Include current automation per affected object.
3. `## Architecture Options`: 2 or 3 options (A, B, C). For each: summary, components, pros, cons, risk.
4. `## Recommendation`: the chosen option and why, in under 150 words.
5. `## Architecture Decision Record`: Title, Status (Proposed), Context, Decision, Alternatives considered, Consequences.
6. `## Data Model (ERD)`: a Mermaid `erDiagram` with existing and new objects. Use API names as entity names (e.g. `Case`, `Escalation_Log__c`) and API names as attribute names.
7. `## Security Model`: object/field access by permission set, sharing, Apex sharing keywords and `WITH USER_MODE`/`AccessLevel`, integration user, how the "who may do what" rules are enforced.
8. `## Flow vs Apex Decision`: the decision per piece of automation, the rule that drove it, and order-of-execution impact.
9. `## Impact Analysis`: every existing component the change touches or that depends on a changed component (tests, permission sets, validation rules, flows, triggers), plus data/migration impact.
10. `## Integration Pattern`: pattern name, sync/async, retry and error handling, idempotency, monitoring. Optional Mermaid `sequenceDiagram`.
11. `## Testing Strategy`: unit, bulk (200+ records), negative, permission, callout-mock and regression tests, with test class names.
12. `## Deployment Plan`: ordered steps, metadata list, pre/post-deployment steps, data backfill, rollback.
13. `## Assumptions and Open Questions`: anything you could not verify.

End with this fenced block (the info string must be exactly `json advisor-manifest`):

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex | flow | hybrid",
    "integrationPattern": "short name, e.g. fire-and-forget via platform event"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseEscalationService", "status": "new", "action": "create" }
  ],
  "impacted": [
    { "type": "ApexClass", "name": "CaseServiceTest", "reason": "covers changed method" }
  ]
}
```

Manifest rules:

- List EVERY metadata component the design names, existing or new.
- `type` is one of: CustomObject, CustomField, ApexClass, ApexMethod,
  ApexTrigger, Flow, PermissionSet, NamedCredential, CustomMetadataType,
  CustomMetadataRecord, PlatformEvent, CustomSetting, ValidationRule,
  RecordType, LightningComponentBundle.
- `name` formats: fields `Object.Field`, methods `Class.method`, metadata
  records `Type.Record`, validation rules and record types `Object.Name`.
- `status` is `existing` only if you saw it in the inventory or source.
  Otherwise `new`.
- `action` is one of: reuse, modify, extend, create, deprecate.
- For new automation (trigger, flow) add `"object": "<ObjectApiName>"`.
- `impacted` lists existing components affected but not changed.


---
# references/security-model.md

# Security model checklist

Cover each line or say why it does not apply.

- **Object and field access** through permission sets (not profiles). Name the permission set and the exact fields made read-only or editable.
- **Who may change sensitive fields.** If a business rule says a role must not change a field, enforce it with field-level security plus, if needed, a validation rule using `$Permission.<CustomPermission>`. A UI-only restriction is not enforcement.
- **Record access**: org-wide defaults, sharing rules, manager visibility. Reporting needs read access to the records reported on.
- **Apex**: `with sharing` by default; `inherited sharing` for selectors; justify every `without sharing`. Use `WITH USER_MODE` or `AccessLevel.USER_MODE` for user-facing queries and DML.
- **Automation context**: record-triggered flows run in system context; say whether that is acceptable.
- **Integration**: Named Credential + External Credential, a dedicated integration user with minimum permissions, no secrets in code or custom metadata.
- **Audit**: field history tracking or an audit object for decisions that must be explained later.


---
# references/testing-and-deployment.md

# Testing and deployment

Testing strategy must name:

- Apex test classes (new and changed) with: positive, negative, bulk (200+ records), permission (`System.runAs` with the permission set), and callout-mock (`HttpCalloutMock`) cases.
- Flow tests (Flow test definitions or Apex tests that fire the flow) for every new or changed record-triggered flow.
- Regression: which existing tests must keep passing.
- Static analysis: `sf code-analyzer run` on changed Apex and Flows.

Deployment plan must give:

- Ordered metadata deployment (objects and fields, then permission sets, then Apex, then Flows activated last).
- Test level (`RunLocalTests` or `RunSpecifiedTests` with the class list).
- Pre-deployment: switches (custom metadata, custom permission) to keep new automation off until data is ready.
- Post-deployment: permission set assignments, scheduled job registration, data backfill.
- Rollback: deactivate flows / bypass handler via switch, then redeploy previous version.


---
## Requirement

# REQ-001: Platinum SLA escalation

**Business owner:** Head of Support (synthetic)

When a High-priority Case belongs to an Account in the top customer tier and
nobody has responded within that tier's response window, the Case must be
escalated automatically:

1. Mark the Case as escalated, with a reason.
2. Create a follow-up Task for the Account's customer success manager.
3. Send an alert to the external operations webhook (the ops team's on-call tool).

Constraints:

- Support managers must be able to report on escalations (how many, which
  accounts, how long until first response).
- Support agents must **not** be able to clear an escalation themselves.
  Only managers can de-escalate.
- Volume: about 5,000 Cases a day; during incidents, email-to-case can create
  50,000 in a day, often in bursts of 200 records per transaction.
- Alerts must not be lost if the webhook is down for up to 1 hour.
- Everything must be testable and deployable through the existing CI pipeline.

## Discovery context (deterministic, from scripts/discover.mjs)

The metadata source of the org is in the current working directory (SFDX source format under force-app/). You may Read, Grep and Glob it. You cannot run commands or reach the org.

# Metadata inventory: flow-heavy-org

Counts: customObjects=2, standardObjects=30, customFields=11, apexClasses=2, apexTriggers=0, flows=6, permissionSets=2, namedCredentials=1, customMetadataRecords=0

## Objects with custom fields or org-specific configuration

### Account (standard, OWD Read)
- Account.CSM__c: Lookup (-> User)
- Account.Customer_Tier__c: Picklist (values: Platinum, Gold, Silver)

### Case (standard, OWD ReadWrite)
- Case.Escalation_Status__c: Picklist (values: None, Pending, Escalated)
- Case.Responded__c: Checkbox
- Case.Response_Due__c: DateTime

### Ops_Alert__e (platformEvent)
- Ops_Alert__e.Case_Id__c: Text
- Ops_Alert__e.Message__c: Text
- Ops_Alert__e.Severity__c: Text

### Support_Settings__c (customSetting)
- Support_Settings__c.Default_Response_Hours__c: Number
- Support_Settings__c.Gold_Response_Hours__c: Number
- Support_Settings__c.Platinum_Response_Hours__c: Number

Standard objects known to this snapshot (standard fields available): Account, Asset, AsyncApexJob, BusinessHours, Campaign, Case, CaseComment, CaseMilestone, Contact, ContentDocumentLink, ContentVersion, Contract, CronTrigger, EmailMessage, Entitlement, Event, FeedItem, Group, GroupMember, Lead, Opportunity, OpportunityLineItem, Order, PermissionSetAssignment, Pricebook2, Product2, RecordType, ServiceContract, Task, User

## Apex classes

- OpsAlertCalloutAction (with sharing; invocable; callouts: Ops_Alerts_API) methods: send
- OpsAlertCalloutActionTest (unspecified sharing; test) methods: postsAlert, respond

## Apex triggers

- none

## Flows

- Case_After_Save_Escalation_Actions (AutoLaunchedFlow; Active; RecordAfterSave/Update on Case; order 10; subflows: Sub_Create_Followup_Task) touches: Account.CSM__c, Case.Escalation_Status__c, Case.Id, Case.Subject, Ops_Alert__e.Case_Id__c, Ops_Alert__e.Message__c, Ops_Alert__e.Severity__c
- Case_Before_Save_Mark_Responded (AutoLaunchedFlow; Active; RecordBeforeSave/Update on Case; order 20) touches: Case.Responded__c, Case.Status
- Case_Before_Save_Set_Response_Due (AutoLaunchedFlow; Active; RecordBeforeSave/Create on Case; order 10) touches: Account.Customer_Tier__c, Case.Response_Due__c, Support_Settings__c.Default_Response_Hours__c, Support_Settings__c.Gold_Response_Hours__c, Support_Settings__c.Platinum_Response_Hours__c
- Case_Scheduled_Response_Check (AutoLaunchedFlow; Active; Scheduled on Case) touches: Case.Escalation_Status__c, Case.IsClosed, Case.Responded__c, Case.Response_Due__c
- Ops_Alert_Event_Handler (AutoLaunchedFlow; Active; PlatformEvent on Ops_Alert__e; apex actions: OpsAlertCalloutAction) touches: Ops_Alert__e.Case_Id__c, Ops_Alert__e.Message__c, Ops_Alert__e.Severity__c
- Sub_Create_Followup_Task (AutoLaunchedFlow; Active) touches: Task.OwnerId, Task.Priority, Task.Subject, Task.WhatId

## Permission sets

- Service_Agent: objects Case[read/create/edit]; edit fields Case.Escalation_Status__c; read-only fields Account.Customer_Tier__c, Case.Responded__c, Case.Response_Due__c; classes -
- Service_Lead: objects Case[read/create/edit/viewAll]; edit fields Account.CSM__c, Account.Customer_Tier__c, Case.Escalation_Status__c, Case.Responded__c, Case.Response_Due__c; read-only fields -; classes -

## Integration and configuration

- Named Credential Ops_Alerts_API (SecuredEndpoint, external credential Ops_Alerts_Auth)

## Automation per object (order-of-execution relevant)

- Case: triggers []; flows [Case_After_Save_Escalation_Actions RecordAfterSave #10, Case_Before_Save_Mark_Responded RecordBeforeSave #20, Case_Before_Save_Set_Response_Due RecordBeforeSave #10, Case_Scheduled_Response_Check Scheduled]; validation rules []
- Ops_Alert__e: triggers []; flows [Ops_Alert_Event_Handler PlatformEvent]; validation rules []

## Static dependencies (a depends on b)

- ApexClass:OpsAlertCalloutAction -> NamedCredential:Ops_Alerts_API
- ApexClass:OpsAlertCalloutActionTest -> ApexClass:OpsAlertCalloutAction
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Account.CSM__c
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Case.Escalation_Status__c
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Case.Id
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Case.Subject
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Ops_Alert__e.Case_Id__c
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Ops_Alert__e.Message__c
- Flow:Case_After_Save_Escalation_Actions -> CustomField:Ops_Alert__e.Severity__c
- Flow:Case_After_Save_Escalation_Actions -> CustomObject:Account
- Flow:Case_After_Save_Escalation_Actions -> CustomObject:Case
- Flow:Case_After_Save_Escalation_Actions -> CustomObject:Ops_Alert__e
- Flow:Case_After_Save_Escalation_Actions -> Flow:Sub_Create_Followup_Task
- Flow:Case_Before_Save_Mark_Responded -> CustomField:Case.Responded__c
- Flow:Case_Before_Save_Mark_Responded -> CustomField:Case.Status
- Flow:Case_Before_Save_Mark_Responded -> CustomObject:Case
- Flow:Case_Before_Save_Set_Response_Due -> CustomField:Account.Customer_Tier__c
- Flow:Case_Before_Save_Set_Response_Due -> CustomField:Case.Response_Due__c
- Flow:Case_Before_Save_Set_Response_Due -> CustomField:Support_Settings__c.Default_Response_Hours__c
- Flow:Case_Before_Save_Set_Response_Due -> CustomField:Support_Settings__c.Gold_Response_Hours__c
- Flow:Case_Before_Save_Set_Response_Due -> CustomField:Support_Settings__c.Platinum_Response_Hours__c
- Flow:Case_Before_Save_Set_Response_Due -> CustomObject:Account
- Flow:Case_Before_Save_Set_Response_Due -> CustomObject:Case
- Flow:Case_Before_Save_Set_Response_Due -> CustomObject:Support_Settings__c
- Flow:Case_Scheduled_Response_Check -> CustomField:Case.Escalation_Status__c
- Flow:Case_Scheduled_Response_Check -> CustomField:Case.IsClosed
- Flow:Case_Scheduled_Response_Check -> CustomField:Case.Responded__c
- Flow:Case_Scheduled_Response_Check -> CustomField:Case.Response_Due__c
- Flow:Case_Scheduled_Response_Check -> CustomObject:Case
- Flow:Ops_Alert_Event_Handler -> ApexClass:OpsAlertCalloutAction
- Flow:Ops_Alert_Event_Handler -> CustomField:Ops_Alert__e.Case_Id__c
- Flow:Ops_Alert_Event_Handler -> CustomField:Ops_Alert__e.Message__c
- Flow:Ops_Alert_Event_Handler -> CustomField:Ops_Alert__e.Severity__c
- Flow:Ops_Alert_Event_Handler -> CustomObject:Ops_Alert__e
- Flow:Sub_Create_Followup_Task -> CustomField:Task.OwnerId
- Flow:Sub_Create_Followup_Task -> CustomField:Task.Priority
- Flow:Sub_Create_Followup_Task -> CustomField:Task.Subject
- Flow:Sub_Create_Followup_Task -> CustomField:Task.WhatId
- Flow:Sub_Create_Followup_Task -> CustomObject:Task


---
Write the design for REQ-001 now. Reply with the design document only (no preamble), ending with the advisor-manifest JSON block. Use "requirementId": "REQ-001".