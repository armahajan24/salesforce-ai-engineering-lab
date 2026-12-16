# Fixture: apex-heavy-org (synthetic)

A synthetic support org built the "code-first" way: one trigger per object, a
`TriggerHandler` base class with a custom-metadata bypass, selector and service
classes, a Queueable for callouts and a scheduled Batch for SLA monitoring.
Only one Flow (a screen flow) exists.

What already exists for the SLA-escalation requirement (REQ-001):
- `Case.SLA_Due_At__c` is set by `CaseService.applySlaDates` from `SLA_Policy__mdt`.
- `CaseSlaMonitorBatch` flags overdue Cases with `Escalated__c = true`, but nothing
  notifies anyone and nothing stops an agent from clearing the flag.
- `OpsNotificationService` + `OutboundNotificationQueueable` already call the
  `Ops_Webhook` Named Credential and log to `Integration_Log__c`.

Everything here was written for this project. No real org, company or person.
