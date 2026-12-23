# REQ-101 design: Intelligent service request management

Written with the architecture advisor's method: discover first, claim only what discovery found, then
decide. `npm run design:check` verifies this document against the metadata: every "existing"
component must be in the baseline (`packages/headless-ai/force-app`), and every "new" component must
exist in `salesforce/force-app`.

## Requirement Summary

See `salesforce/requirements/REQ-101-service-requests.md`. Ten acceptance criteria; about 500 requests a day,
5,000 at peak; a person approves every AI-prepared change.

## Discovery Findings

The baseline already has what an approved AI write needs: the audit object `Hal_Action_Audit__c` with a
unique `Hal_Action_Audit__c.Idempotency_Key__c`, the permission set `Hal_Integration_Access`, and a
working pattern in `HalCaseResolutionService` and `HalCloseCaseAction`. It has no request object:
`Case` is used for customer support, with its own sharing rule and field permissions.

## Architecture Options

| Option | For | Against |
|---|---|---|
| A. New object, reuse the audit object and the approval path | Clean sharing, no effect on support cases, no second audit trail | One more object to secure |
| B. `Case` with a record type | No new object, standard features | Internal Personnel matters in the customer support object; changes the Case sharing the existing security tests rely on |
| C. New object with its own audit object | Fully separate | Two audit trails to report on and protect |

## Recommendation

Option A. The security boundary (who can see Personnel requests) is then one sharing rule on one object.

## Architecture Decision Record

**ADR-101: a separate request object with the shared audit trail.**
Status: accepted. Context: internal requests need stricter visibility than support cases, and AI writes
need the audit guarantees the lab already has. Decision: create `SRM_Service_Request__c`; write audit rows to
`Hal_Action_Audit__c`. Consequence: the flagship app depends on the headless package's audit object, so that
package is deployed first. Validation: AC-5 and AC-7.

## Data Model

```mermaid
erDiagram
  SRM_Service_Request__c {
    string Subject__c
    string Category__c
    string Priority__c
    string Status__c
    datetime Due_At__c
    string Resolution__c
  }
  Hal_Action_Audit__c {
    string Target_Record_Id__c
    string Idempotency_Key__c
    string Outcome__c
  }
  SRM_Service_Request__c ||..o{ Hal_Action_Audit__c : "audited by record id"
```

The audit row stores the record id as text, not as a lookup, so the trail survives a deleted request.

## Security Model

- Object sharing is private. `SRM_Integration` has no create, no delete and no View All.
- One criteria rule shares non-Personnel requests with the existing AI group. Personnel requests are
  filtered by the platform, not by a prompt.
- Apex reads and writes requests in user mode. Audit rows are written in system mode so that rejected
  attempts are recorded too.
- Requester text is untrusted: it is delimited before a model sees it, and the model has no write tool.

## Flow vs Apex

| Need | Choice | Why |
|---|---|---|
| Due date from priority | Before-save Flow `SRM_Request_Intake` | Same-record update, no DML, admins can change the hours |
| Resolve with rules, idempotency and audit | Apex `SrmResolutionService` | Two objects, partial success and precise tests in bulk |

## Impact Analysis

No existing component changes. `Hal_Action_Audit__c` gains a second writer. Its readers must expect a new
`Action__c` value, `RESOLVE_SERVICE_REQUEST`; the field is free text, so nothing breaks.

## Integration Pattern

Synchronous request and reply through the Salesforce REST API: Composite (`allOrNone`) for field updates,
the custom invocable action for resolving. No outbound callouts.

## Testing Strategy

Apex tests run as a user with exactly one shipped permission set. Jest covers the component's data, empty and
error states. Ten seeded defects (`packages/testing-framework/defects/service-requests.json`) check that the
analyzers and tests fail when they should. Acceptance criteria map to tests in the requirement.

## Deployment Plan

1. Deploy `packages/headless-ai/force-app` (audit object and AI group) if the org does not have it.
2. Validate: `npm run test:org`. Nothing is saved.
3. Deploy: `node scripts/org-validate.mjs --deploy`.
4. Assign `SRM_Integration` to the AI user and `SRM_Agent` to agents.
5. Roll back: remove the assignments first (stops all access at once), then delete the `Srm`/`SRM_` metadata with
   a destructive change. Audit rows stay.

Production is out of scope. The scripts accept only orgs listed in `.sfai.json`.

## Assumptions

- The hours per priority are calendar hours. Business hours are not modelled.
- One person approves. Two-person approval is not modelled.

```json advisor-manifest
{
  "requirementId": "REQ-101",
  "recommendation": { "option": "A", "automation": "mixed", "integrationPattern": "request-reply" },
  "components": [
    { "type": "CustomObject", "name": "Hal_Action_Audit__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Hal_Action_Audit__c.Idempotency_Key__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Hal_Action_Audit__c.Action__c", "status": "existing", "action": "reuse" },
    { "type": "PermissionSet", "name": "Hal_Integration_Access", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "HalCaseResolutionService", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "HalCloseCaseAction", "status": "existing", "action": "reuse" },
    { "type": "CustomObject", "name": "SRM_Service_Request__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Subject__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Description__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Category__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Priority__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Status__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Due_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Resolution__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Resolved_At__c", "status": "new", "action": "create" },
    { "type": "CustomField", "name": "SRM_Service_Request__c.Synthetic_Key__c", "status": "new", "action": "create" },
    { "type": "ValidationRule", "name": "SRM_Service_Request__c.Resolution_Required", "status": "new", "action": "create" },
    { "type": "Flow", "name": "SRM_Request_Intake", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmResolutionService", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmResolveRequestAction", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmRequestController", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmResolutionServiceTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmRequestControllerTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmRequestIntakeFlowTest", "status": "new", "action": "create" },
    { "type": "ApexClass", "name": "SrmTestUsers", "status": "new", "action": "create" },
    { "type": "LightningComponentBundle", "name": "srmRequestQueue", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "SRM_Agent", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "SRM_Integration", "status": "new", "action": "create" },
    { "type": "PermissionSet", "name": "SRM_Demo_Data", "status": "new", "action": "create" }
  ],
  "impacted": []
}
```
