# Fixture: flow-heavy-org (synthetic)

The same support business as `apex-heavy-org`, built the "declarative-first" way:
record-triggered Flows (before-save and after-save, with trigger order), a
scheduled Flow, a platform-event-triggered Flow, a subflow and a single
invocable Apex action for the callout. No Apex triggers.

Field and component names deliberately differ from the other fixture
(`Customer_Tier__c` vs `Tier__c`, `CSM__c` vs `Success_Manager__c`,
`Response_Due__c` vs `SLA_Due_At__c`), so a design that borrows names from the
wrong org is caught by the validator.

What already exists for REQ-001:
- `Case_Before_Save_Set_Response_Due` sets `Response_Due__c` from the hierarchy
  custom setting `Support_Settings__c`.
- `Case_Scheduled_Response_Check` moves unanswered overdue Cases to
  `Escalation_Status__c = Pending` once a day, but never to `Escalated`.
- `Case_After_Save_Escalation_Actions` creates a CSM task through
  `Sub_Create_Followup_Task` and publishes `Ops_Alert__e` when a Case becomes
  `Escalated`; `Ops_Alert_Event_Handler` calls `OpsAlertCalloutAction`.

Everything here was written for this project. No real org, company or person.
