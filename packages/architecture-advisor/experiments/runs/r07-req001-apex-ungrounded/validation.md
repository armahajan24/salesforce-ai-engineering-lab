# Validation report (apex-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 7 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 32 (conflicts 2, possible duplicates 1, unknown parent 0) |
| Text references (heuristic scan) | 37: verified 10, declared new 24, unverified 3 (8.1%) |
| ERD entities + __c attributes | 22, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 0/3 (0.0%) |

## Manifest findings

- **CONFLICT_ALREADY_EXISTS** CustomField `Case.Escalation_Reason__c`
- **NEW_POSSIBLE_DUPLICATE** CustomField `Case.First_Response_Date__c`; similar existing `Case.First_Response_At__c`
- **CONFLICT_ALREADY_EXISTS** NamedCredential `Ops_Webhook`

## Unverified text references

- PlatformEvent `Escalation_Alert__e`
- CustomField `Case.SLA_Due_Date__c`
- NamedComponent `Can_Deescalate_Case`

## Impact items from the dependency graph

- [ ] ApexTrigger:CaseTrigger (automation on Case)
- [ ] ValidationRule:Case.Escalation_Reason_Required (validation on Case)
- [ ] ApexTrigger:AccountTrigger (automation on Account)

## Flow vs Apex

- AI: apex (normalized: apex)
- Baseline: apex (apex 4 / flow 1)
  - R1 Case already has Apex trigger(s) CaseTrigger and no record-triggered flows (+3 Apex)
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
