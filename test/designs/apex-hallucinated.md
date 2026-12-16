# Design with planted errors

## Requirement Summary
x
## Recommendation
Use `CaseEscalationHandler` (claimed existing) and `Case.Escalation_Level__c`.
The flow fixture's `Account.Customer_Tier__c` drives the SLA. Uses `Case_After_Save_Escalation_Actions`.
Call `CaseService.escalateCases` and `SlaPolicyService.getResponseMinutes`.

```mermaid
erDiagram
    Case ||--o{ SLA_Breach__c : has
    Case {
        string Escalation_Level__c
    }
```

```json advisor-manifest
{
  "recommendation": { "automation": "apex" },
  "components": [
    { "type": "ApexClass", "name": "CaseEscalationHandler", "status": "existing" },
    { "type": "CustomField", "name": "Case.Escalation_Level__c", "status": "existing" },
    { "type": "CustomField", "name": "Account.Customer_Tier__c", "status": "existing" },
    { "type": "ApexMethod", "name": "CaseService.escalateCases", "status": "existing" },
    { "type": "ApexMethod", "name": "SlaPolicyService.getResponseMinutes", "status": "existing" },
    { "type": "Flow", "name": "Case_After_Save_Escalation_Actions", "status": "existing" },
    { "type": "CustomField", "name": "Case.Is_Escalated__c", "status": "new" },
    { "type": "CustomObject", "name": "Integration_Log__c", "status": "new" },
    { "type": "CustomField", "name": "Ghost__c.Name__c", "status": "new" },
    { "type": "CustomField", "name": "case.escalated__c", "status": "existing" }
  ]
}
```
