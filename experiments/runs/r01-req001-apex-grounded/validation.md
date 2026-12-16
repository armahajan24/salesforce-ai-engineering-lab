# Validation report (apex-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 26 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 9 (conflicts 0, possible duplicates 1, unknown parent 0) |
| Text references (heuristic scan) | 64: verified 49, declared new 13, unverified 2 (3.1%) |
| ERD entities + __c attributes | 22, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 7/7 (100.0%) |

## Manifest findings

- **NEW_POSSIBLE_DUPLICATE** CustomField `Case.Escalated_At__c`; similar existing `Case.Escalated__c`

## Unverified text references

- PlatformEvent `Case_Escalated__e`
- NamedComponent `Can_Deescalate_Case`

## Impact items from the dependency graph

- [x] ApexClass:CaseSlaMonitorBatchTest (depends on ApexClass CaseSlaMonitorBatch)
- [x] PermissionSet:Support_Manager (depends on ApexClass CaseSlaMonitorBatch)
- [x] ApexClass:CaseService (depends on ApexMethod CaseSelector.queryOverdueWithoutResponse)
- [x] ApexClass:CaseSlaMonitorBatch (depends on ApexMethod CaseSelector.queryOverdueWithoutResponse)
- [x] ApexClass:OutboundNotificationQueueable (depends on ApexClass OpsNotificationService)
- [x] ApexTrigger:CaseTrigger (automation on Case)
- [x] ValidationRule:Case.Escalation_Reason_Required (validation on Case)

## Flow vs Apex

- AI: apex (normalized: apex)
- Baseline: apex (apex 4 / flow 1)
  - R1 Case already has Apex trigger(s) CaseTrigger and no record-triggered flows (+3 Apex)
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
