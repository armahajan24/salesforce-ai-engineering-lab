# Validation report (apex-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 24 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 14 (conflicts 0, possible duplicates 1, unknown parent 0) |
| Text references (heuristic scan) | 63: verified 48, declared new 15, unverified 0 (0.0%) |
| ERD entities + __c attributes | 23, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 8/8 (100.0%) |

## Manifest findings

- **NEW_POSSIBLE_DUPLICATE** CustomField `Case.Escalated_At__c`; similar existing `Case.Escalated__c`

## Impact items from the dependency graph

- [x] ApexClass:CaseSlaMonitorBatchTest (depends on ApexClass TestDataFactory)
- [x] PermissionSet:Support_Manager (depends on ApexMethod CaseSlaMonitorBatch.finish)
- [x] ApexClass:CaseService (depends on ApexMethod CaseSelector.queryOverdueWithoutResponse)
- [x] ApexClass:CaseSlaMonitorBatch (depends on ApexMethod CaseSelector.queryOverdueWithoutResponse)
- [x] ApexClass:OutboundNotificationQueueable (depends on ApexClass OpsNotificationService)
- [x] ApexClass:CaseServiceTest (depends on ApexClass TestDataFactory)
- [x] ApexTrigger:CaseTrigger (automation on Case)
- [x] ValidationRule:Case.Escalation_Reason_Required (validation on Case)

## Flow vs Apex

- AI: apex (normalized: apex)
- Baseline: apex (apex 4 / flow 1)
  - R1 Case already has Apex trigger(s) CaseTrigger and no record-triggered flows (+3 Apex)
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
