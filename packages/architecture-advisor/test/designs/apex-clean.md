# Design: Platinum SLA escalation

## Requirement Summary
Escalate unanswered high-priority Platinum cases.

## Discovery Findings
`CaseSlaMonitorBatch` already sets `Case.Escalated__c` using `CaseSelector.queryOverdueWithoutResponse`.
`CaseService.applySlaDates` reads `SLA_Policy__mdt`. Callouts go through `Ops_Webhook` via `OpsNotificationService`.
Account owner field `Account.Success_Manager__c` and the relationship `Success_Manager__r` exist. `Case.Priority` is standard.

## Architecture Options
A: extend the batch. B: new record-triggered flow.

## Recommendation
Option A.

## Architecture Decision Record
Extend `CaseSlaMonitorBatch`; add `CaseEscalationService`.

## Data Model (ERD)
```mermaid
erDiagram
    Account ||--o{ Case : has
    Case ||--o{ Escalation_Event__c : logs
    Case {
        datetime SLA_Due_At__c
        boolean Escalated__c
    }
    Escalation_Event__c {
        lookup Case__c
    }
```

## Security Model
Remove edit on `Case.Escalated__c` from `Support_Agent`.

## Flow vs Apex Decision
Apex, because `CaseTrigger` and `TriggerHandler` already own Case.

## Impact Analysis
`CaseTriggerHandler`, `CaseSlaMonitorBatchTest`, `Escalation_Reason_Required`.

## Integration Pattern
Fire-and-forget via `OutboundNotificationQueueable`.

## Testing Strategy
Bulk test with 200 cases.

## Deployment Plan
Deploy with CI.

## Assumptions and Open Questions
None.

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": { "option": "A", "automation": "apex" },
  "components": [
    { "type": "ApexClass", "name": "CaseSlaMonitorBatch", "status": "existing", "action": "modify" },
    { "type": "ApexMethod", "name": "CaseSelector.queryOverdueWithoutResponse", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Case.Priority", "status": "existing", "action": "reuse" },
    { "type": "CustomField", "name": "Account.Success_Manager__c", "status": "existing", "action": "reuse" },
    { "type": "CustomMetadataType", "name": "SLA_Policy__mdt", "status": "existing", "action": "reuse" },
    { "type": "NamedCredential", "name": "Ops_Webhook", "status": "existing", "action": "reuse" },
    { "type": "PermissionSet", "name": "Support_Agent", "status": "existing", "action": "modify" },
    { "type": "ApexClass", "name": "CaseEscalationService", "status": "new" },
    { "type": "CustomObject", "name": "Escalation_Event__c", "status": "new" },
    { "type": "CustomField", "name": "Escalation_Event__c.Case__c", "status": "new" }
  ],
  "impacted": [ { "type": "ApexClass", "name": "CaseSlaMonitorBatchTest" } ]
}
```
