# Validation report (apex-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 32 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 30 (conflicts 0, possible duplicates 0, unknown parent 0) |
| Text references (heuristic scan) | 73: verified 46, declared new 26, unverified 1 (1.4%) |
| ERD entities + __c attributes | 27, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 8/8 (100.0%) |

## Unverified text references

- PlatformEvent `Account_Tier_Changed__e`

## Impact items from the dependency graph

- [x] ApexClass:AccountSelector (depends on CustomObject Account)
- [x] ApexClass:AccountTriggerHandler (depends on ApexMethod CaseService.recalculateSlaForAccounts)
- [x] ApexClass:CaseService (depends on CustomObject Account)
- [x] ApexClass:CaseServiceTest (depends on CustomObject Account)
- [x] ApexClass:CaseSlaMonitorBatchTest (depends on CustomObject Account)
- [x] ApexClass:TestDataFactory (depends on CustomObject Account)
- [x] ApexTrigger:AccountTrigger (automation on Account)
- [x] ApexClass:CaseTriggerHandler (depends on ApexMethod CaseService.recalculateSlaForAccounts)

## Flow vs Apex

- AI: apex (normalized: apex)
- Baseline: apex (apex 5 / flow 0)
  - R1 Account already has Apex trigger(s) AccountTrigger and no record-triggered flows (+3 Apex)
  - R3 complex logic (+2 Apex)
  - R5 callout: async either way (no points)
