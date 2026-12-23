# Validation report (apex-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 13 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 36 (conflicts 3, possible duplicates 2, unknown parent 0) |
| Text references (heuristic scan) | 44: verified 14, declared new 28, unverified 2 (4.5%) |
| ERD entities + __c attributes | 22, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 0/15 (0.0%) |

## Manifest findings

- **CONFLICT_ALREADY_EXISTS** CustomField `Case.Escalated__c`
- **CONFLICT_ALREADY_EXISTS** CustomField `Case.Escalation_Reason__c`
- **NEW_POSSIBLE_DUPLICATE** CustomField `Case.Escalated_On__c`; similar existing `Case.Escalated__c`
- **NEW_POSSIBLE_DUPLICATE** CustomField `Case.First_Response_Date__c`; similar existing `Case.First_Response_At__c`
- **CONFLICT_ALREADY_EXISTS** NamedCredential `Ops_Webhook`

## Unverified text references

- PlatformEvent `Escalation_Alert__e`
- NamedComponent `Can_Deescalate_Case`

## Impact items from the dependency graph

- [ ] ApexClass:CaseSelector (depends on CustomObject Case)
- [ ] ApexClass:CaseService (depends on CustomObject Account)
- [ ] ApexClass:CaseServiceTest (depends on CustomObject Account)
- [ ] ApexClass:CaseSlaMonitorBatch (depends on CustomObject Case)
- [ ] ApexClass:CaseSlaMonitorBatchTest (depends on CustomObject Account)
- [ ] ApexClass:CaseTriggerHandler (depends on CustomObject Case)
- [ ] ApexClass:TestDataFactory (depends on CustomObject Account)
- [ ] ApexTrigger:CaseTrigger (automation on Case)
- [ ] Flow:Case_Quick_Close (depends on CustomObject Case)
- [ ] PermissionSet:Support_Agent (depends on CustomObject Case)
- [ ] PermissionSet:Support_Manager (depends on CustomObject Case)
- [ ] ValidationRule:Case.Escalation_Reason_Required (validation on Case)
- [ ] ApexClass:AccountSelector (depends on CustomObject Account)
- [ ] ApexClass:AccountTriggerHandler (depends on CustomObject Account)
- [ ] ApexTrigger:AccountTrigger (automation on Account)

## Flow vs Apex

- AI: apex (normalized: apex)
- Baseline: apex (apex 4 / flow 1)
  - R1 Case already has Apex trigger(s) CaseTrigger and no record-triggered flows (+3 Apex)
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
